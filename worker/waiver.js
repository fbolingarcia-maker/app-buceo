// Descargo de responsabilidad del centro, firmado en la app (análisis de usabilidad del 9 dic 2026).
// - El centro escribe su texto en Ajustes (o parte de la plantilla de DivingSlot) y decide si lo pide a sus buceadores.
//   Cada cambio del texto sube la versión: una firma vale para la versión que se firmó.
// - El buceador lo lee y firma con el dedo (nombre + trazo SVG) desde la reserva o desde Reservas. Queda la fecha, la versión
//   y la huella SHA-256 del texto exacto que firmó.
// - Lo ven el propio buceador y el equipo (o los guías asignados) del centro. No es un dato de salud, pero sí un documento
//   legal: se guarda 4 años (plazo general de reclamaciones en Filipinas) y, al eliminar la cuenta, solo se conservan las
//   firmas de centros con los que llegó a bucear (posible prueba en una reclamación). Decisión pendiente de revisar con abogado.
// Las tablas se crean solas (ensureWaiver); no están en schema.js, así que la API REST genérica no las expone.
import { fail, nowIso, uuid, all, first, run } from './lib/util.js'
import { sha256 } from './lib/crypto.js'
import { rateLimit } from './auth.js'
import { notifyCentreStaff } from './push.js'

const mfa = (ctx) => { if (ctx.uid && !ctx.mfaOk) fail('MFA_REQUIRED', 'introduce el código de verificación en dos pasos', 403) }
export const KEEP_YEARS = 4
const MAX_BODY = 12000, MAX_SIG = 40000

let ready = false
export async function ensureWaiver(db) {
  if (ready) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS center_waivers (
      center_id TEXT PRIMARY KEY REFERENCES centers(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, required INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS waiver_signatures (
      id TEXT PRIMARY KEY, center_id TEXT NOT NULL, diver_id TEXT NOT NULL REFERENCES divers(id) ON DELETE CASCADE,
      booking_id TEXT, version INTEGER NOT NULL, text_hash TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
      full_name TEXT NOT NULL, signature TEXT NOT NULL, signed_at TEXT NOT NULL, UNIQUE (center_id, diver_id, version))`),
    db.prepare('CREATE INDEX IF NOT EXISTS waiver_sig_d ON waiver_signatures (diver_id, center_id)'),
  ])
  ready = true
}

const isStaff = (ctx, centerId) => ctx.staff.includes(centerId)
async function isGuideOfCentre(ctx, centerId) {
  return !!(await first(ctx.db, 'SELECT 1 AS x FROM center_guides WHERE center_id = ? AND user_id = ?', centerId, ctx.uid).catch(() => null))
}

// Versión vigente del descargo de un centro, o null si no tiene
export async function currentWaiver(db, centerId) {
  await ensureWaiver(db)
  return first(db, 'SELECT center_id, title, body, version, required, updated_at FROM center_waivers WHERE center_id = ?', centerId)
}

// Buceadores (diver_id) de una lista que ya firmaron la versión vigente del centro
export async function signedDivers(db, centerId, version, diverIds) {
  if (!diverIds.length) return new Set()
  const rows = await all(db, `SELECT diver_id FROM waiver_signatures WHERE center_id = ? AND version = ? AND diver_id IN (${diverIds.map(() => '?').join(',')})`, centerId, version, ...diverIds)
  return new Set(rows.map((r) => r.diver_id))
}

export const WAIVER = {
  // Texto vigente del centro y si yo ya lo he firmado (cualquiera puede leer el texto: es público para quien va a reservar)
  async waiver_get(ctx, { p_center }) {
    const w = await currentWaiver(ctx.db, p_center)
    if (!w) return { waiver: null }
    let mine = null
    if (ctx.diverId) mine = await first(ctx.db, 'SELECT version, signed_at, full_name FROM waiver_signatures WHERE center_id = ? AND diver_id = ? ORDER BY version DESC LIMIT 1', p_center, ctx.diverId)
    return { waiver: { title: w.title, body: w.body, version: w.version, required: !!w.required, updated_at: w.updated_at }, mine, signed: !!(mine && mine.version === w.version) }
  },

  // El centro guarda su texto. Si cambia el texto, sube la versión (las firmas anteriores ya no valen para salidas nuevas).
  async waiver_set(ctx, { p_center, p_title, p_body, p_required = true }) {
    mfa(ctx)
    if (!isStaff(ctx, p_center)) fail('FORBIDDEN', 'solo el equipo del centro puede cambiar su descargo', 403)
    const title = String(p_title || '').trim().slice(0, 140), body = String(p_body || '').trim()
    if (!title || body.length < 80) fail('INVALID', 'escribe un título y el texto completo del descargo')
    if (body.length > MAX_BODY) fail('INVALID', 'el texto es demasiado largo (máximo 12.000 caracteres)')
    await ensureWaiver(ctx.db)
    const cur = await first(ctx.db, 'SELECT title, body, version FROM center_waivers WHERE center_id = ?', p_center)
    const version = !cur ? 1 : (cur.body !== body || cur.title !== title ? cur.version + 1 : cur.version)
    await run(ctx.db, `INSERT INTO center_waivers (center_id, title, body, version, required, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(center_id) DO UPDATE SET title = excluded.title, body = excluded.body, version = excluded.version, required = excluded.required,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by`, p_center, title, body, version, p_required ? 1 : 0, nowIso(), ctx.uid)
    return { version, changed: !cur || version !== cur.version }
  },

  async waiver_remove(ctx, { p_center }) {
    mfa(ctx)
    if (!isStaff(ctx, p_center)) fail('FORBIDDEN', 'solo el equipo del centro puede quitar su descargo', 403)
    await ensureWaiver(ctx.db)
    await run(ctx.db, 'DELETE FROM center_waivers WHERE center_id = ?', p_center)
    return null
  },

  // El buceador firma la versión que ha leído (si el centro la cambió mientras tanto, se le pide leer la nueva)
  async waiver_sign(ctx, { p_center, p_version, p_name, p_signature, p_booking = null }) {
    mfa(ctx)
    if (!ctx.diverId) fail('NO_PROFILE', 'entra con tu cuenta de buceador para firmar')
    await rateLimit(ctx.env, 'waiver:' + ctx.uid, 20, 3600)
    const w = await currentWaiver(ctx.db, p_center)
    if (!w) fail('NOT_FOUND', 'este centro no tiene descargo de responsabilidad', 404)
    if (Number(p_version) !== w.version) fail('OUTDATED', 'el centro ha cambiado el texto: léelo de nuevo antes de firmar')
    const name = String(p_name || '').trim().slice(0, 120)
    const sig = String(p_signature || '')
    if (name.length < 3) fail('INVALID', 'escribe tu nombre completo')
    if (sig.length < 20 || sig.length > MAX_SIG || !/^[ML0-9 .\-]+$/.test(sig)) fail('INVALID', 'firma con el dedo en el recuadro')
    let booking = null
    if (p_booking) {
      booking = await first(ctx.db, 'SELECT b.id FROM bookings b JOIN trips t ON t.id = b.trip_id WHERE b.id = ? AND b.diver_id = ? AND t.center_id = ?', p_booking, ctx.diverId, p_center)
      if (!booking) fail('FORBIDDEN', 'esa reserva no es tuya o no es de este centro', 403)
    }
    const signedAt = nowIso()
    const hash = await sha256(w.title + '\n\n' + w.body)
    const r = await run(ctx.db, `INSERT INTO waiver_signatures (id, center_id, diver_id, booking_id, version, text_hash, title, body, full_name, signature, signed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (center_id, diver_id, version) DO NOTHING`,
    uuid(), p_center, ctx.diverId, booking?.id || null, w.version, hash, w.title, w.body, name, sig, signedAt)
    if (r?.meta?.changes) {
      const d = await first(ctx.db, 'SELECT full_name FROM divers WHERE id = ?', ctx.diverId)
      const p = notifyCentreStaff(ctx.env, p_center, { title: d?.full_name || 'DivingSlot', body: 'Descargo firmado · Waiver signed', url: '/centro/agenda', tag: 'waiver-' + ctx.diverId }).catch(() => {})
      if (ctx.waitUntil) ctx.waitUntil(p)
    }
    return { version: w.version, signed_at: signedAt }
  },

  // Agenda: qué buceadores de una salida tienen firmada la versión vigente (equipo o guía del centro)
  async trip_waivers(ctx, { p_trip }) {
    mfa(ctx)
    const t = await first(ctx.db, 'SELECT center_id FROM trips WHERE id = ?', p_trip)
    if (!t) fail('NOT_FOUND', 'no encontramos esta salida', 404)
    if (!isStaff(ctx, t.center_id) && !(await isGuideOfCentre(ctx, t.center_id))) fail('FORBIDDEN', 'solo el equipo del centro', 403)
    const w = await currentWaiver(ctx.db, t.center_id)
    if (!w) return { required: false, signed: [] }
    const divers = (await all(ctx.db, 'SELECT DISTINCT diver_id FROM bookings WHERE trip_id = ? AND diver_id IS NOT NULL', p_trip)).map((r) => r.diver_id)
    const s = await signedDivers(ctx.db, t.center_id, w.version, divers)
    return { required: !!w.required, version: w.version, signed: [...s] }
  },

  // Firma completa para verla o imprimirla: el propio buceador o el equipo / guías del centro de la reserva
  async waiver_signature(ctx, { p_booking }) {
    mfa(ctx)
    const b = await first(ctx.db, 'SELECT b.id, b.diver_id, t.center_id FROM bookings b JOIN trips t ON t.id = b.trip_id WHERE b.id = ?', p_booking)
    if (!b) fail('NOT_FOUND', 'no encontramos esta reserva', 404)
    const own = b.diver_id && b.diver_id === ctx.diverId
    if (!own && !isStaff(ctx, b.center_id) && !(await isGuideOfCentre(ctx, b.center_id))) fail('FORBIDDEN', 'no puedes ver esta firma', 403)
    await ensureWaiver(ctx.db)
    const s = await first(ctx.db, `SELECT version, text_hash, title, body, full_name, signature, signed_at FROM waiver_signatures
      WHERE center_id = ? AND diver_id = ? ORDER BY version DESC LIMIT 1`, b.center_id, b.diver_id)
    return s || null
  },
}

// Cron diario: borra las firmas de más de 4 años
export async function purgeWaivers(env) {
  await ensureWaiver(env.DB)
  const before = new Date(Date.now() - KEEP_YEARS * 365.25 * 864e5).toISOString()
  await run(env.DB, 'DELETE FROM waiver_signatures WHERE signed_at < ?', before)
}

// Al eliminar la cuenta: se borran las firmas de centros con los que nunca llegó a bucear; las demás se conservan
// (prueba en una posible reclamación) hasta que caducan a los 4 años.
export async function deleteDiverWaivers(db, diverId) {
  await ensureWaiver(db)
  return [db.prepare(`DELETE FROM waiver_signatures WHERE diver_id = ? AND center_id NOT IN (
    SELECT t.center_id FROM bookings b JOIN trips t ON t.id = b.trip_id WHERE b.diver_id = ? AND b.status = 'confirmed' AND t.departs_at < ?)`).bind(diverId, diverId, nowIso())]
}
