// Grupos por guía (worker/groups.js): en la Agenda, con dos o más guías en la salida, cada buceador lleva un selector
// de guía y un botón reparte a los que faltan según el máximo por guía. El manifiesto y «Mi día» del guía lo muestran.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { t } from './i18n'
import Icon from './Icon'
import { Users } from 'lucide-react'

export function useTripGroups(tripId, enabled) {
  const [map, setMap] = useState({})
  const load = useCallback(() => {
    if (!enabled) return
    supabase.rpc('trip_groups', { p_trip: tripId }).then(({ data }) => setMap(data?.map || {}))
  }, [tripId, enabled])
  useEffect(load, [load])
  return [map, setMap, load]
}

// Reparte a quien no tiene guía: siempre al guía con menos buceadores (por plazas) que aún tenga sitio; si todos están
// llenos, al que menos lleva. Las parejas/familias (una reserva con varias plazas) no se separan.
export function autoAssign(active, guides, map, perGuide) {
  const load = Object.fromEntries(guides.map((g) => [g.user_id, 0]))
  for (const b of active) if (map[b.id] && map[b.id] in load) load[map[b.id]] += b.seats
  const out = {}
  const pending = active.filter((b) => !map[b.id] || !(map[b.id] in load)).sort((a, b) => b.seats - a.seats)
  for (const b of pending) {
    const ids = Object.keys(load)
    const fits = ids.filter((g) => load[g] + b.seats <= perGuide)
    const pool = fits.length ? fits : ids
    const g = pool.reduce((m, x) => (load[x] < load[m] ? x : m), pool[0])
    load[g] += b.seats; out[b.id] = g
  }
  return out
}

// Línea de resumen y botón «Repartir» encima de la lista de buceadores
export function GroupBar({ trip, active, guides, map, onChange, readOnly, run }) {
  const per = trip.divers_per_guide || 4
  const load = Object.fromEntries(guides.map((g) => [g.user_id, 0]))
  let none = 0
  for (const b of active) { if (map[b.id] in load) load[map[b.id]] += b.seats; else none += b.seats }
  async function auto() {
    const add = autoAssign(active, guides, map, per)
    if (!Object.keys(add).length) return
    const { error } = await supabase.rpc('set_trip_groups', { p_trip: trip.id, p_map: add })
    if (error) return run(Promise.resolve({ error }), '')
    onChange({ ...map, ...add })
    run(Promise.resolve({}), t('Grupos repartidos'))
  }
  return (
    <div className="group-bar small">
      <span className="row wrap" style={{ gap: 6 }}>
        <Icon icon={Users} size={14} />
        {guides.map((g) => <span key={g.user_id} className={'pill' + (load[g.user_id] > per ? ' warn' : '')}>{(g.name || '').split(' ')[0]} {load[g.user_id]}/{per}</span>)}
        {none > 0 && <span className="pill warn">{t('Sin guía: {n}', { n: none })}</span>}
      </span>
      {!readOnly && none > 0 && <button type="button" className="btn small ghost" onClick={auto}>{t('Repartir automáticamente')}</button>}
    </div>
  )
}

// Selector de guía de un buceador
export function GuidePick({ trip, booking, guides, map, onChange, readOnly, run }) {
  const cur = map[booking.id] || ''
  const name = (id) => guides.find((g) => g.user_id === id)?.name || ''
  if (readOnly) return cur ? <div className="small muted">{t('Guía')}: {name(cur)}</div> : null
  const who = booking.divers?.full_name || booking.guest_name || ''
  return (
    <label className="small row guide-pick" style={{ gap: 6 }}>
      <span className="muted">{t('Guía')}</span>
      <select aria-label={t('Guía de {name}', { name: who })} value={cur} onChange={async (e) => {
        const g = e.target.value || null
        const { error } = await supabase.rpc('set_trip_groups', { p_trip: trip.id, p_map: { [booking.id]: g } })
        if (error) return run(Promise.resolve({ error }), '')
        const next = { ...map }; if (g) next[booking.id] = g; else delete next[booking.id]
        onChange(next)
      }}>
        <option value="">{t('Sin guía')}</option>
        {guides.map((g) => <option key={g.user_id} value={g.user_id}>{g.name}</option>)}
      </select>
    </label>
  )
}
