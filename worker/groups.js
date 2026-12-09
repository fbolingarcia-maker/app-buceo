// Grupos por guía (análisis de usabilidad del 9 dic 2026, mejora 25): en una salida con varios guías, el centro reparte
// a los buceadores entre ellos (cada uno con su grupo de hasta divers_per_guide). Sale en la Agenda, en el manifiesto y
// en «Mi día» del guía. Solo cuentan los guías asignados a la salida (trip_guides): si se quita a un guía, sus
// buceadores vuelven a «sin guía». La tabla se crea sola (ensureGroups).
import { fail, nowIso, all, first } from './lib/util.js'

let ready = false
export async function ensureGroups(db) {
  if (ready) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS booking_guides (
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE, trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      guide_user_id TEXT NOT NULL, assigned_at TEXT NOT NULL, assigned_by TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS booking_guides_trip ON booking_guides (trip_id)'),
  ])
  ready = true
}

// { booking_id: guide_user_id } de unas salidas (solo guías que siguen asignados a la salida)
export async function groupsFor(db, tripIds) {
  if (!tripIds.length) return {}
  await ensureGroups(db)
  const rows = await all(db, `SELECT bg.booking_id, bg.guide_user_id FROM booking_guides bg
    JOIN trip_guides tg ON tg.trip_id = bg.trip_id AND tg.user_id = bg.guide_user_id
    WHERE bg.trip_id IN (${tripIds.map(() => '?').join(',')})`, ...tripIds)
  return Object.fromEntries(rows.map((r) => [r.booking_id, r.guide_user_id]))
}

async function tripFor(ctx, tripId) {
  if (!ctx.uid) fail('NO_SESSION', 'entra con tu cuenta', 401)
  const t = await first(ctx.db, 'SELECT id, center_id, divers_per_guide FROM trips WHERE id = ?', tripId)
  if (!t) fail('NOT_FOUND', 'no encontramos esta salida', 404)
  return t
}

export const GROUPS = {
  // Reparto actual de una salida: equipo del centro o un guía del centro
  async trip_groups(ctx, { p_trip }) {
    const t = await tripFor(ctx, p_trip)
    const guide = await first(ctx.db, 'SELECT 1 AS x FROM center_guides WHERE center_id = ? AND user_id = ?', t.center_id, ctx.uid)
    if (!ctx.staff.includes(t.center_id) && !guide && !ctx.isAdmin) fail('FORBIDDEN', 'solo el equipo del centro', 403)
    return { map: await groupsFor(ctx.db, [t.id]), per_guide: t.divers_per_guide }
  },

  // Guarda el reparto: { booking_id: guide_user_id | null }. Solo el equipo del centro; el guía tiene que estar en la salida.
  async set_trip_groups(ctx, { p_trip, p_map = {} }) {
    const t = await tripFor(ctx, p_trip)
    if (!ctx.staff.includes(t.center_id)) fail('FORBIDDEN', 'solo el equipo del centro puede repartir los grupos', 403)
    const entries = Object.entries(p_map && typeof p_map === 'object' ? p_map : {}).slice(0, 200)
    if (!entries.length) return { saved: 0 }
    const bookings = new Set((await all(ctx.db, 'SELECT id FROM bookings WHERE trip_id = ?', t.id)).map((r) => r.id))
    const guides = new Set((await all(ctx.db, 'SELECT user_id FROM trip_guides WHERE trip_id = ?', t.id)).map((r) => r.user_id))
    for (const [b, g] of entries) {
      if (!bookings.has(b)) fail('INVALID', 'esa reserva no es de esta salida')
      if (g != null && !guides.has(String(g))) fail('NOT_GUIDE', 'asigna primero a ese guía a la salida')
    }
    await ensureGroups(ctx.db)
    const now = nowIso()
    await ctx.db.batch(entries.map(([b, g]) => (g == null
      ? ctx.db.prepare('DELETE FROM booking_guides WHERE booking_id = ?').bind(b)
      : ctx.db.prepare(`INSERT INTO booking_guides (booking_id, trip_id, guide_user_id, assigned_at, assigned_by) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(booking_id) DO UPDATE SET guide_user_id = excluded.guide_user_id, assigned_at = excluded.assigned_at, assigned_by = excluded.assigned_by`)
        .bind(b, t.id, String(g), now, ctx.uid))))
    return { saved: entries.length }
  },
}
