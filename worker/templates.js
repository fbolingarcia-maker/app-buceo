// Plantillas de salida (análisis de usabilidad del 9 dic 2026, mejora 18): el centro guarda «Mañana 3 inmersiones Balicasag»
// con barco, hora, precio, guías y puntos, y al crear una salida solo elige plantilla y día. Solo el equipo del centro.
// La tabla se crea sola (ensureTemplates) y también está en schema.js para las pruebas.
import { fail, nowIso, uuid, all, first, run } from './lib/util.js'

const MAX_PER_CENTRE = 30
// Campos que guarda una plantilla (nada de fechas ni estado: eso se elige al crear la salida)
const NUM = { num_dives: [1, 5], price_php: [1, 500000], gear_rental_php: [0, 100000], guides: [1, 15], divers_per_guide: [1, 10],
  seat_override: [0, 200], early_pct: [0, 30], early_days: [2, 90], course_days: [1, 14], fees_per_diver: [0, 20000] }
const STR = { boat_id: 64, hour: 5, min_level: 32, kind: 16, activity: 16, course_name: 80, course_prereq: 32 }

export function cleanTemplate(d) {
  const o = {}
  if (!d || typeof d !== 'object') return o
  for (const [k, [lo, hi]] of Object.entries(NUM)) {
    if (d[k] === '' || d[k] == null) continue
    const n = Math.round(+d[k]); if (Number.isFinite(n)) o[k] = Math.min(hi, Math.max(lo, n))
  }
  for (const [k, max] of Object.entries(STR)) if (typeof d[k] === 'string' && d[k]) o[k] = d[k].slice(0, max)
  if (o.hour && !/^\d{2}:\d{2}$/.test(o.hour)) delete o.hour
  if (!['fun', 'course'].includes(o.kind)) delete o.kind
  if (!['scuba', 'snorkel', 'freedive', 'try_dive'].includes(o.activity)) delete o.activity
  o.include_fees = !!d.include_fees
  if (Array.isArray(d.sites)) o.sites = d.sites.slice(0, 5).map((s) => (typeof s === 'string' ? s.slice(0, 64) : ''))
  return o
}

let ready = false
export async function ensureTemplates(db) {
  if (ready) return
  await db.prepare(`CREATE TABLE IF NOT EXISTS trip_templates (
    id TEXT PRIMARY KEY, center_id TEXT NOT NULL REFERENCES centers(id) ON DELETE CASCADE, name TEXT NOT NULL, data TEXT NOT NULL,
    created_at TEXT NOT NULL, created_by TEXT, UNIQUE (center_id, name))`).run()
  ready = true
}

const staffOnly = (ctx, c) => { if (!ctx.staff.includes(c)) fail('FORBIDDEN', 'solo el equipo del centro puede usar plantillas', 403) }

export const TRIP_TEMPLATES = {
  async trip_templates(ctx, { p_center }) {
    staffOnly(ctx, p_center)
    await ensureTemplates(ctx.db)
    const rows = await all(ctx.db, 'SELECT id, name, data, created_at FROM trip_templates WHERE center_id = ? ORDER BY name', p_center)
    return rows.map((r) => ({ id: r.id, name: r.name, created_at: r.created_at, data: JSON.parse(r.data) }))
  },

  // Guarda (o sustituye, si ya hay una con el mismo nombre) una plantilla
  async trip_template_save(ctx, { p_center, p_name, p_data }) {
    staffOnly(ctx, p_center)
    const name = String(p_name || '').trim().replace(/\s+/g, ' ').slice(0, 60)
    if (!name) fail('INVALID', 'ponle un nombre a la plantilla')
    const data = cleanTemplate(p_data)
    if (data.boat_id && !(await first(ctx.db, 'SELECT 1 AS x FROM boats WHERE id = ? AND center_id = ?', data.boat_id, p_center))) delete data.boat_id
    await ensureTemplates(ctx.db)
    const same = await first(ctx.db, 'SELECT id FROM trip_templates WHERE center_id = ? AND name = ?', p_center, name)
    if (same) {
      await run(ctx.db, 'UPDATE trip_templates SET data = ?, created_at = ?, created_by = ? WHERE id = ?', JSON.stringify(data), nowIso(), ctx.uid, same.id)
      return { id: same.id, replaced: true }
    }
    const n = (await first(ctx.db, 'SELECT COUNT(*) AS n FROM trip_templates WHERE center_id = ?', p_center)).n
    if (n >= MAX_PER_CENTRE) fail('LIMIT', 'máximo 30 plantillas por centro: borra alguna que ya no uses')
    const id = uuid()
    await run(ctx.db, 'INSERT INTO trip_templates (id, center_id, name, data, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)', id, p_center, name, JSON.stringify(data), nowIso(), ctx.uid)
    return { id, replaced: false }
  },

  async trip_template_delete(ctx, { p_id }) {
    await ensureTemplates(ctx.db)
    const r = await first(ctx.db, 'SELECT center_id FROM trip_templates WHERE id = ?', p_id)
    if (!r) fail('NOT_FOUND', 'plantilla no encontrada', 404)
    staffOnly(ctx, r.center_id)
    await run(ctx.db, 'DELETE FROM trip_templates WHERE id = ?', p_id)
    return { ok: true }
  },
}
