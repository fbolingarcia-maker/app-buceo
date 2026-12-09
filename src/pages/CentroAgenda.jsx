import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Link } from '../lib/router'
import { SOURCES, sourceName, levelName, TRIP_STATUS, BOOKING_STATUS, manilaDate, addDays, dayRange, dateTime, dayLabel, time, php } from '../lib/format'
import { seatsSummary, hashParam, TRIP_SELECT } from '../lib/centro'
import { t, tIn, localeOf } from '../lib/i18n'
import { medicalValid, medicalLabel, daysSinceDive } from '../lib/medical'
import { MedicalButton } from '../lib/medicalForm'
import { WaiverDocButton } from '../lib/waiver'
import { useTripGroups, GroupBar, GuidePick } from '../lib/groups'
import { ManifestSheet, manifestCsv } from '../lib/manifest'
import { SeaChip, extraName, hasInsurance } from '../lib/extras'
import { TripChat } from '../lib/plus'
import { CancelTrip } from '../lib/rebook'

// Sin cobertura en el barco: la agenda de cada día se guarda en el móvil y los check-in se encolan hasta que vuelva la red
const cacheKey = (center, day) => 'ds_agenda:' + center + ':' + day
const QUEUE = 'ds_checkin_queue'
const store = {
  get: (k, d = null) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d } catch (e) { return d } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { /* lleno o sin almacenamiento */ } },
}
const isNetErr = (error) => !navigator.onLine || /fetch|network|conexi|Load failed/i.test(error?.message || '')

import { GuideAssign, QrCheckin, activityName, noMedical } from '../lib/comunidad'

export default function CentroAgenda() {
  const { center, verified, readOnly } = useAuth()
  const today = manilaDate()
  // Equipo y guías asignados (11 nov)
  const [team, setTeam] = useState([])
  const [tg, setTg] = useState([])
  const [day, setDay] = useState(() => hashParam('dia') || today)
  // Vista Día (detalle y manifiesto) o Semana (los 7 días de un vistazo); se recuerda en este navegador
  const [view, setView] = useState(() => { try { return localStorage.getItem('agendaView') || 'day' } catch (e) { return 'day' } })
  const pickView = (v) => { setView(v); try { localStorage.setItem('agendaView', v) } catch (e) { /* sin almacenamiento */ } }
  const [trips, setTrips] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(null) // id de la acción en curso (evita dobles toques)
  const [offline, setOffline] = useState(null) // hora de la copia guardada que se está viendo sin red
  const timer = useRef(null)

  const fetchDay = useCallback(async (d) => {
    const [from, to] = dayRange(d)
    const r = await supabase.from('trips').select(TRIP_SELECT)
      .eq('center_id', center.id).gte('departs_at', from).lt('departs_at', to).order('departs_at')
    if (!r.error) store.set(cacheKey(center.id, d), { at: new Date().toISOString(), trips: r.data || [] })
    return r
  }, [center.id])
  const load = useCallback(async () => {
    const { data, error } = await fetchDay(day)
    if (error) {
      const c = store.get(cacheKey(center.id, day))
      if (c && isNetErr(error)) { setTrips(applyQueue(c.trips)); setOffline(c.at); return }
      setMsg({ ok: false, text: errMsg(error) }); setTrips(false); return
    }
    setOffline(null)
    setTrips(applyQueue(data || []))
    // Hoy: guarda también mañana y pasado para tener el manifiesto aunque no haya cobertura en el puerto
    if (day === today) for (const n of [1, 2]) fetchDay(addDays(today, n)).catch(() => {})
  }, [center.id, day, fetchDay, today])
  useEffect(() => { setTrips(null); load() }, [load])
  const loadGuides = useCallback(() => {
    const [from, to] = dayRange(day)
    supabase.rpc('trip_guides_list', { p_center: center.id, p_from: from, p_to: to }).then(({ data }) => setTg(Array.isArray(data) ? data : []))
  }, [center.id, day])
  useEffect(() => { loadGuides() }, [loadGuides])
  useEffect(() => { supabase.rpc('team_list', { p_center: center.id }).then(({ data }) => setTeam(data?.members || [])) }, [center.id])
  useEffect(() => () => clearTimeout(timer.current), [])
  // Al volver la red: envía los check-in pendientes
  useEffect(() => {
    async function flush() {
      const q = store.get(QUEUE, [])
      if (!q.length) return
      const left = []
      for (const x of q) {
        const { error } = await supabase.rpc('set_checkin', { p_booking: x.id, p_in: x.on })
        if (error && isNetErr(error)) left.push(x)
      }
      store.set(QUEUE, left)
      if (left.length < q.length) { toast({ ok: true, text: t('Check-in sin conexión enviados') }); load() }
    }
    flush()
    window.addEventListener('online', flush)
    return () => window.removeEventListener('online', flush)
  }, [load])

  function offlineCheckin(b, on) {
    const q = store.get(QUEUE, []).filter((x) => x.id !== b.id)
    store.set(QUEUE, [...q, { id: b.id, on }])
    setTrips((ts) => {
      const next = applyQueue(ts)
      const c = store.get(cacheKey(center.id, day))
      if (c) store.set(cacheKey(center.id, day), { ...c, trips: next })
      return next
    })
    toast({ ok: true, text: on ? t('Check-in guardado sin conexión: se enviará al volver la red') : t('Check-in deshecho sin conexión') })
  }

  // Aviso flotante abajo: se ve aunque estés a mitad del manifiesto
  function toast(m) {
    setMsg(m)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMsg(null), m.ok ? 3500 : 7000)
  }

  async function run(promise, okText, key = 'x', undo = null) {
    setBusy(key)
    const { error } = await promise
    setBusy(null)
    toast(error ? { ok: false, text: errMsg(error) } : { ok: true, text: okText, undo })
    load()
    return error
  }

  return (
    <>
      <div className="row between wrap" style={{ gap: 8 }}>
        <h1>{t('Agenda')}</h1>
        <span className="row wrap" style={{ gap: 6 }}>{!readOnly && <QrCheckin ghost onDone={() => load()} />}<Link to="/centro/nueva" className="btn small">{t('+ Salida')}</Link></span>
      </div>
      <div className="seg view-switch" role="group" aria-label={t('Vista')}>
        <button type="button" aria-pressed={view === 'day'} className={view === 'day' ? 'on' : ''} onClick={() => pickView('day')}>{t('Día')}</button>
        <button type="button" aria-pressed={view === 'week'} className={view === 'week' ? 'on' : ''} onClick={() => pickView('week')}>{t('Semana')}</button>
      </div>
      {view === 'week' && <WeekView centerId={center.id} day={day} today={today} onPick={(d) => { setDay(d); pickView('day') }} />}
      {view === 'day' && <>
      <div className="days" role="group" aria-label={t('Día')}>
        {Array.from({ length: 17 }, (_, i) => addDays(today, i - 3)).map((d) => (
          <button key={d} type="button" aria-pressed={d === day} className={d === day ? 'day on' : 'day'} onClick={() => setDay(d)}>
            <small>{d === today ? t('Hoy') : dayLabel(d, { weekday: 'short' })}</small><b>{dayLabel(d, { day: 'numeric' })}</b>
          </button>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: -4 }}>{dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      {!readOnly && !offline && team.length === 0 && trips?.length > 0 && (
        <p className="small" style={{ marginTop: -4 }}><Link to="/centro/ajustes?ver=equipo">{t('Invita a tus guías en Centro → Equipo')}</Link> {t('para asignarlos a cada salida.')}</p>
      )}
      {offline && <div className="banner" role="status"><span>{t('Sin conexión: ves la copia guardada a las {hora}. Los check-in se guardan y se envían al volver la red.', { hora: time(offline) })}</span></div>}
      {trips === null && <p className="muted">{t('Cargando…')}</p>}
      {trips === false && <div className="msg err" role="alert">{t('No se pudo cargar la agenda.')} <button type="button" className="linkish" onClick={() => { setTrips(null); load() }}>{t('Reintentar')}</button></div>}
      {trips?.length === 0 && <div className="card muted center">{t('No hay salidas este día.')} <Link to="/centro/nueva">{t('Crear una')}</Link></div>}
      {trips && trips.map((tr) => <TripCard readOnly={readOnly} key={tr.id} t={tr} center={center} verified={verified} run={run} busy={busy} defaultOpen={trips.length === 1} offline={!!offline} offlineCheckin={offlineCheckin}
        tripGuides={tg.filter((g) => g.trip_id === tr.id)}
        guides={<GuideAssign trip={tr} team={team} assigned={tg.filter((g) => g.trip_id === tr.id)} onSaved={loadGuides} readOnly={readOnly} />} />)}
      </>}
      {msg && (
        <div className={msg.ok ? 'toast' : 'toast err'} role={msg.ok ? 'status' : 'alert'} aria-live="polite">
          <span>{msg.text}</span>
          {msg.undo && <button type="button" onClick={() => { const u = msg.undo; setMsg(null); u() }}>{t('Deshacer')}</button>}
        </div>
      )}
    </>
  )
}

// Check-in encolados (sin red) aplicados sobre los datos
function applyQueue(trips) {
  const q = Object.fromEntries(store.get(QUEUE, []).map((x) => [x.id, x.on]))
  if (!Object.keys(q).length) return trips
  return trips.map((tr) => ({ ...tr, bookings: (tr.bookings || []).map((b) => (b.id in q ? { ...b, checked_in_at: q[b.id] ? (b.checked_in_at || new Date().toISOString()) : null, _queued: true } : b)) }))
}

// Plazas de última hora: descuento opcional y aviso a buceadores que siguen el destino (salidas de las próximas 48 h)
function LastMinute({ trip, run, busy, free }) {
  const [pct, setPct] = useState(trip.last_minute_pct || 0)
  const [notify, setNotify] = useState(!trip.last_minute_notified_at)
  const h = (new Date(trip.departs_at) - Date.now()) / 36e5
  if (trip.status !== 'published' || h <= 1 || h > 48 || free < 1) return null
  return (
    <div className="lastmin-box">
      <b className="small">{free === 1 ? t('Última plaza libre') : t('Últimas {n} plazas libres', { n: free })}</b>
      <div className="row wrap" style={{ gap: 8, marginTop: 6, alignItems: 'center' }}>
        <label className="small row" style={{ gap: 6 }}>{t('Descuento')}
          <select value={pct} onChange={(e) => setPct(+e.target.value)} style={{ width: 'auto' }}>
            {[0, 10, 15, 20, 25, 30, 40, 50].map((n) => <option key={n} value={n}>{n ? '−' + n + ' %' : t('Sin descuento')}</option>)}
          </select>
        </label>
        <label className="check small"><input type="checkbox" checked={notify} disabled={!!trip.last_minute_notified_at} onChange={(e) => setNotify(e.target.checked)} /> {trip.last_minute_notified_at ? t('Aviso ya enviado') : t('Avisar a buceadores que siguen este destino')}</label>
        <button type="button" className="btn small" disabled={busy === 'lm' + trip.id} onClick={async () => {
          const r = await supabase.rpc('set_last_minute', { p_trip: trip.id, p_pct: pct, p_notify: notify && !trip.last_minute_notified_at })
          const n = r.data?.notified || 0
          run(Promise.resolve({ error: r.error }), n ? t('Guardado. Avisados {n} buceadores.', { n }) : pct ? t('Descuento de última hora aplicado') : t('Plazas de última hora guardadas'), 'lm' + trip.id)
        }}>{t('Aplicar')}</button>
      </div>
    </div>
  )
}

// Semana de un vistazo: cada salida con su ocupación y cuántos buceadores están listos para salir. Al tocar un día se abre
// su vista de detalle (manifiesto, check-in). Buenas prácticas de FareHarbor/Bookeo: calendario semanal para la oficina.
function WeekView({ centerId, day, today, onPick }) {
  const monday = (d) => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return addDays(d, -((w + 6) % 7)) }
  const [start, setStart] = useState(() => monday(day))
  const [trips, setTrips] = useState(null)
  useEffect(() => {
    let live = true
    setTrips(null)
    const from = dayRange(start)[0], to = dayRange(addDays(start, 6))[1]
    supabase.from('trips').select(TRIP_SELECT).eq('center_id', centerId).gte('departs_at', from).lt('departs_at', to).order('departs_at')
      .then(({ data, error }) => { if (live) setTrips(error ? false : data || []) })
    return () => { live = false }
  }, [centerId, start])
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const dayOf = (iso) => manilaDate(new Date(iso))
  const total = (trips || []).filter((tr) => tr.status !== 'draft' && tr.status !== 'cancelled_weather').reduce((a, tr) => { const s = seatsSummary(tr); return { b: a.b + s.booked, o: a.o + s.operative } }, { b: 0, o: 0 })
  return (
    <div className="week">
      <div className="row between wrap" style={{ gap: 8, margin: '4px 0 10px' }}>
        <span className="row" style={{ gap: 6 }}>
          <button type="button" className="btn small ghost" aria-label={t('Semana anterior')} onClick={() => setStart(addDays(start, -7))}>‹</button>
          <button type="button" className="btn small ghost" onClick={() => setStart(monday(today))}>{t('Esta semana')}</button>
          <button type="button" className="btn small ghost" aria-label={t('Semana siguiente')} onClick={() => setStart(addDays(start, 7))}>›</button>
        </span>
        <span className="small muted">{dayLabel(start, { day: 'numeric', month: 'short' })} – {dayLabel(addDays(start, 6), { day: 'numeric', month: 'short' })}{trips?.length ? ' · ' + t('{b}/{o} plazas ocupadas', { b: total.b, o: total.o }) : ''}</span>
      </div>
      {trips === null && <p className="muted">{t('Cargando…')}</p>}
      {trips === false && <div className="msg err" role="alert">{t('No se pudo cargar la agenda.')}</div>}
      {trips && (
        <div className="week-grid">
          {days.map((d) => {
            const ts = trips.filter((tr) => dayOf(tr.departs_at) === d)
            return (
              <section key={d} className={'week-day' + (d === today ? ' today' : '') + (d < today ? ' past' : '')}>
                <button type="button" className="week-head" onClick={() => onPick(d)} aria-label={dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' })}>
                  <small>{d === today ? t('Hoy') : dayLabel(d, { weekday: 'short' })}</small><b>{dayLabel(d, { day: 'numeric' })}</b>
                </button>
                {ts.length === 0 && <p className="week-empty">{t('Sin salidas')}</p>}
                {ts.map((tr) => {
                  const s = seatsSummary(tr)
                  const active = (tr.bookings || []).filter((b) => b.status === 'confirmed' || b.status === 'pending_payment')
                  const withProfile = active.filter((b) => b.divers)
                  const ready = withProfile.filter((b) => !missingFor(b, tr).length).length
                  const pct = s.operative ? Math.min(100, Math.round((s.booked / s.operative) * 100)) : 0
                  return (
                    <button key={tr.id} type="button" className={'week-trip st-' + tr.status} onClick={() => onPick(d)}>
                      <span className="row between" style={{ gap: 6 }}><b>{time(tr.departs_at)}</b><span className="small">{s.booked}/{s.operative}</span></span>
                      <span className="small week-boat">{tr.boats?.name}</span>
                      <span className="bar" aria-hidden="true"><span style={{ width: pct + '%' }} /></span>
                      {tr.status !== 'published' && <span className={'pill' + (tr.status === 'draft' ? ' warn' : tr.status === 'cancelled_weather' ? ' bad' : '')}>{TRIP_STATUS[tr.status]}</span>}
                      {withProfile.length > 0 && tr.status === 'published' && <span className={'small ' + (ready === withProfile.length ? 'ok-txt' : 'warn-txt')}>{t('Listos {a}/{b}', { a: ready, b: withProfile.length })}</span>}
                    </button>
                  )
                })}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Lo que le falta a una reserva para salir (como la «paperwork» de los programas de centros de buceo):
// cuestionario médico, pago, seguro y tallas si alquila equipo. Solo reservas de la app con ficha del buceador.
// wv = descargo del centro para esta salida ({ required, signed: [diver_id] }, de trip_waivers); sin él no se cuenta
export function missingFor(b, trip, wv) {
  const d = b.divers
  if (!d) return []
  const m = []
  if (wv?.required && b.diver_id && !wv.signed.includes(b.diver_id)) m.push('waiver')
  if (!noMedical(trip) && !medicalValid(d)) m.push('medical')
  if ((b.paid_php || 0) < (b.amount_php || 0) && !b.pay_on_site) m.push('pay')
  if (!hasInsurance(d)) m.push('insurance')
  if (b.with_gear && !(d.wetsuit_size || d.bcd_size || d.fin_size)) m.push('sizes')
  return m
}
const MISSING_LABEL = { medical: 'sin cuestionario médico', pay: 'sin pagar', insurance: 'sin seguro', sizes: 'sin tallas', waiver: 'sin descargo firmado' }
// Mensaje para pedirle al buceador lo que falta (por el chat privado de la reserva; también le llega por email/aviso)
// En el idioma del buceador (divers.locale), no en el del centro: es él quien lo lee
function askText(b, trip, miss) {
  const lang = b.divers?.locale || 'en'
  const tt = (s, v) => tIn(lang, s, v)
  const parts = miss.map((k) => k === 'medical' ? tt('el cuestionario médico (se rellena y firma en la app: Perfil → Buceo y salud)')
    : k === 'pay' ? tt('el pago pendiente de {amount}', { amount: php(b.amount_php - (b.paid_php || 0)) })
    : k === 'insurance' ? tt('los datos de tu seguro de buceo (en tu perfil)')
    : k === 'waiver' ? tt('firmar el descargo de responsabilidad del centro (en la app: Reservas)') : tt('tus tallas de equipo (en tu perfil)'))
  const date = new Date(trip.departs_at).toLocaleString(localeOf(lang), { timeZone: 'Asia/Manila', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return tt('Hola {name}, para la salida del {date} nos falta: {list}. ¡Gracias y nos vemos a bordo!', { name: (b.divers?.full_name || '').split(' ')[0], date, list: parts.join('; ') })
}

function TripCard({ t: trip, center, verified, run, busy, defaultOpen, offline, offlineCheckin, guides, tripGuides = [], readOnly }) {
  const [open, setOpen] = useState(defaultOpen)
  const [printing, setPrinting] = useState(false)
  const donePrint = useCallback(() => setPrinting(false), [])
  const [manual, setManual] = useState({ guest: '', seats: 1, gear: false, source: 'whatsapp' })
  const s = seatsSummary(trip)
  const sites = (trip.trip_sites || []).sort((a, b) => a.position - b.position).map((x) => x.dive_sites?.name)
  const active = (trip.bookings || []).filter((b) => b.status === 'confirmed' || b.status === 'pending_payment')
  const checked = active.filter((b) => b.checked_in_at).reduce((n, b) => n + b.seats, 0)
  const paidTotal = active.reduce((n, b) => n + (b.paid_php || 0), 0)
  const statusCls = trip.status === 'published' ? 'pill ok' : trip.status === 'draft' ? 'pill warn' : trip.status === 'completed' ? 'pill' : 'pill bad'
  const started = new Date(trip.departs_at) <= new Date()
  // Descargo firmado: quién lo tiene (solo si el centro lo pide)
  const [wv, setWv] = useState(null)
  useEffect(() => { if (!readOnly && active.some((b) => b.diver_id)) supabase.rpc('trip_waivers', { p_trip: trip.id }).then(({ data }) => setWv(data || null)) // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id, readOnly, active.length])
  // Grupos por guía: solo con dos o más guías asignados a la salida
  const grouping = tripGuides.length >= 2 && active.length > 0 && !offline
  const [groups, setGroups] = useTripGroups(trip.id, grouping && open)
  const guideOf = grouping ? (b) => tripGuides.find((g) => g.user_id === groups[b.id])?.name || '' : null
  const miss = active.map((b) => [b, missingFor(b, trip, wv)])
  const ready = miss.filter(([b, m]) => b.divers && !m.length).length, withProfile = miss.filter(([b]) => b.divers).length
  const counts = {}
  for (const [, m] of miss) for (const k of m) counts[k] = (counts[k] || 0) + 1
  const askable = miss.filter(([b, m]) => m.length && b.source === 'app' && b.diver_id)
  const [asked, setAsked] = useState({})
  async function ask(list) {
    if (list.length > 1 && !window.confirm(t('¿Enviar un mensaje a {n} buceadores con lo que le falta a cada uno?', { n: list.length }))) return
    for (const [b, m] of list) {
      const { error } = await supabase.rpc('booking_chat_send', { p_booking: b.id, p_body: askText(b, trip, m) })
      if (error) return run(Promise.resolve({ error }), '')
      setAsked((x) => ({ ...x, [b.id]: true }))
    }
    run(Promise.resolve({}), list.length > 1 ? t('Mensaje enviado a {n} buceadores', { n: list.length }) : t('Mensaje enviado'))
  }

  function copyList() {
    const lines = active.map((b, i) => `${i + 1}. ${b.divers?.full_name || b.guest_name} · ${b.seats === 1 ? t('{n} plaza', { n: 1 }) : t('{n} plazas', { n: b.seats })}${b.with_gear ? ' · ' + t('equipo') : ''} · ${b.paid_php >= b.amount_php ? t('pagado') : t('falta {amount}', { amount: php(b.amount_php - b.paid_php) })}`)
    const text = `${dateTime(trip.departs_at)} · ${trip.boats?.name}\n${sites.join(', ')}\n\n${lines.join('\n')}`
    navigator.clipboard?.writeText(text).then(() => run(Promise.resolve({}), t('Lista copiada: pégala en WhatsApp')))
  }

  function checkin(b) {
    const on = !b.checked_in_at
    if (offline || !navigator.onLine) return offlineCheckin(b, on)
    run(supabase.rpc('set_checkin', { p_booking: b.id, p_in: on }), on ? t('Check-in hecho') : t('Check-in deshecho'), 'ci' + b.id,
      () => run(supabase.rpc('set_checkin', { p_booking: b.id, p_in: !on }), on ? t('Check-in deshecho') : t('Check-in hecho'), 'ci' + b.id))
  }

  function saveBlocked(e) {
    const v = Math.max(0, +e.target.value || 0)
    if (v !== trip.blocked_seats) run(supabase.from('trips').update({ blocked_seats: v }).eq('id', trip.id), t('Plazas bloqueadas actualizadas'), 'bl' + trip.id)
  }

  return (
    <div className="card">
      <button type="button" className="row between linkish" aria-expanded={open} onClick={() => setOpen(!open)}
        style={{ width: '100%', color: 'inherit', alignItems: 'flex-start' }}>
        {/* El título ocupa todo el ancho; los avisos (mar, última hora) van debajo para no estrecharlo */}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="big trip-title">{time(trip.departs_at)} · {trip.boats?.name}</div>
          <div className="small muted">{trip.activity && trip.activity !== 'scuba' ? activityName(trip.activity) : <>{t('{n} inm.', { n: trip.num_dives })} · {t('mín. {level}', { level: levelName(trip.min_level) })}</>} · {php(trip.price_php)} · {sites.join(', ') || t('sin puntos')}</div>
          {!started && (!offline || trip.last_minute_pct > 0) && (
            <span className="row wrap" style={{ gap: 6, marginTop: 6 }}>{!offline && <SeaChip tripId={trip.id} />}{trip.last_minute_pct > 0 && <span className="pill lastmin">−{trip.last_minute_pct} %</span>}</span>
          )}
        </div>
        <span className="row nowrap" style={{ gap: 6, flexShrink: 0 }}><span className={statusCls}>{TRIP_STATUS[trip.status]}</span><span className="small muted" aria-hidden>{open ? '▲' : '▼'}</span></span>
      </button>
      <div className="bar" style={{ marginTop: 10 }}><div style={{ width: `${s.operative ? Math.min(100, (s.booked / s.operative) * 100) : 0}%` }} /></div>
      <div className="row wrap small" style={{ marginTop: 6, gap: 14 }}>
        <span>{t('Ocupadas')} <b>{s.booked}/{s.operative}</b></span>
        <span>{t('App')} <b>{s.app}</b></span>
        <span>{t('Manual')} <b>{s.manual}</b></span>
        <span>{t('Libres en app')} <b>{s.appFree}</b></span>
        <span>{t('Check-in')} <b>{checked}/{s.booked}</b></span>
      </div>
      {withProfile > 0 && !started && (
        <div className="row wrap small ready-line" style={{ gap: 6, marginTop: 6 }}>
          <span className={'pill ' + (ready === withProfile ? 'ok' : 'warn')}>{t('Listos {a}/{b}', { a: ready, b: withProfile })}</span>
          {Object.entries(counts).map(([k, n]) => <span key={k} className="muted">{n} {t(MISSING_LABEL[k])}</span>)}
        </div>
      )}
      {guides}

      {open && (
        <>
          <hr />
          <div className="row between">
            <b>{t('Manifiesto')}</b>
            {active.length > 0 && <button type="button" className="btn small ghost" onClick={copyList}>{t('Copiar lista')}</button>}
          </div>
          {active.length > 0 && (
            <div className="row wrap" style={{ gap: 8, margin: '6px 0 4px' }}>
              <button type="button" className="btn small ghost" onClick={() => (printing ? window.print() : setPrinting(true))}>{t('Imprimir manifiesto')}</button>
              <button type="button" className="btn small ghost" onClick={() => manifestCsv(trip, active, guideOf)}>{t('Descargar CSV')}</button>
            </div>
          )}
          {!readOnly && !started && askable.length > 0 && (
            <div className="msg warn row between wrap" style={{ gap: 8 }}>
              <span className="small">{t('A {n} buceadores les falta algo para salir.', { n: askable.length })} <span className="muted">{t('DivingSlot se lo recuerda solo 3 días antes y el día anterior.')}</span></span>
              <button type="button" className="btn small" disabled={askable.every(([b]) => asked[b.id])} onClick={() => ask(askable.filter(([b]) => !asked[b.id]))}>{t('Pedírselo a todos')}</button>
            </div>
          )}
          {grouping && <GroupBar trip={trip} active={active} guides={tripGuides} map={groups} onChange={setGroups} readOnly={readOnly} run={run} />}
          {printing && <ManifestSheet trip={trip} active={active} centerName={center.name} sites={sites} onDone={donePrint} guideOf={guideOf} />}
          {active.length === 0 && <p className="muted small">{t('Sin reservas.')}</p>}
          {active.map((b) => (
            <div key={b.id} className="doc-row" style={{ display: 'block' }}>
              <div className="row between" style={{ alignItems: 'flex-start', gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <b>{b.divers?.full_name || b.guest_name}</b>{b.seats > 1 ? ' ×' + b.seats : ''}
                  <div className="small muted">
                    {sourceName(b.source)}{b.channel === 'direct' ? ' · ' + t('tu enlace') : ''} · {BOOKING_STATUS[b.status]}{b.with_gear ? ' · ' + t('equipo') : ''}{b._queued ? ' · ' + t('pendiente de enviar') : ''}
                    {b.divers?.logged_dives ? ' · ' + t('{n} inm.', { n: b.divers.logged_dives }) : ''}
                  </div>
                  {b.divers && <DiverReady d={b.divers} gear={b.with_gear} />}
                  {grouping && <GuidePick trip={trip} booking={b} guides={tripGuides} map={groups} onChange={setGroups} readOnly={readOnly} run={run} />}
                  {!readOnly && b.source === 'app' && b.diver_id && <div className="row wrap booking-links" style={{ gap: '0 14px' }}><Link to={'/centro/mensajes/' + b.id} className="small linkish">{t('Mensajes')}</Link><MedicalButton bookingId={b.id} name={b.divers?.full_name} />{wv?.signed?.includes(b.diver_id) && <WaiverDocButton bookingId={b.id} name={b.divers?.full_name} />}{!started && missingFor(b, trip, wv).length > 0 && (asked[b.id] ? <span className="small muted">{t('Pedido')} ✓</span> : <button type="button" className="linkish small" onClick={() => ask([[b, missingFor(b, trip, wv)]])}>{t('Pedir lo que falta')}</button>)}</div>}
                  {b.booking_extras?.length > 0 && <div className="small muted">{t('Extras')}: {b.booking_extras.map((e) => extraName(e) + (e.qty > 1 ? ' ×' + e.qty : '')).join(', ')}</div>}
                  {b.divers?.certifications?.map((c) => (
                    <div key={c.id} className="small row wrap" style={{ gap: 6 }}>
                      <span>{c.agency} {levelName(c.level)} {c.verified_at ? '✓' : ''}</span>
                      {c.photo_path && <button type="button" className="linkish" onClick={async () => { const { data, error } = await supabase.rpc('cert_photo_url', { p_cert: c.id }); if (!error && data?.url) window.open(data.url, '_blank', 'noopener') }}>{t('Ver tarjeta')}</button>}
                      {!c.verified_at && (
                        <button type="button" className="linkish" disabled={busy === 'vc' + c.id}
                          onClick={() => run(supabase.rpc('verify_certification', { p_cert: c.id, p_center: center.id }), t('Certificación verificada'), 'vc' + c.id)}>{t('Verificar')}</button>
                      )}
                    </div>
                  ))}
                </div>
                <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <b>{php(b.amount_php)}</b>
                  <div className={b.paid_php >= b.amount_php ? 'small muted' : 'small'} style={b.paid_php >= b.amount_php ? undefined : { color: 'var(--warn)' }}>
                    {b.paid_php >= b.amount_php ? t('Pagado') : t('Falta {amount}', { amount: php(b.amount_php - b.paid_php) })}
                  </div>
                  {b.paid_php < b.amount_php && b.pay_on_site && <div className="small muted">{t('pagará en efectivo')}</div>}
                </div>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <button type="button" className={b.checked_in_at ? 'btn small grow' : 'btn small ghost grow'} aria-pressed={!!b.checked_in_at}
                  disabled={busy === 'ci' + b.id} onClick={() => checkin(b)}>
                  {b.checked_in_at ? '✓ ' + t('A bordo') : t('Check-in')}
                </button>
                {b.paid_php < b.amount_php && !(b.source === 'app' && b.status !== 'confirmed') && (
                  <button type="button" className="btn small ghost grow" disabled={busy === 'ca' + b.id} onClick={() => {
                    if (window.confirm(t('¿Registrar cobro en efectivo de {amount}?', { amount: php(b.amount_php - b.paid_php) })))
                      run(supabase.rpc('record_cash_payment', { p_booking: b.id }), t('Cobro en efectivo registrado'), 'ca' + b.id)
                  }}>{t('Cobrar efectivo')}</button>
                )}
              </div>
            </div>
          ))}

          {!offline && <LastMinute trip={trip} run={run} busy={busy} free={s.appFree} />}

          {trip.status === 'published' && !started && (
            <form style={{ marginTop: 12 }} onSubmit={async (e) => {
              e.preventDefault()
              const err = await run(supabase.rpc('add_manual_booking', { p_trip: trip.id, p_guest: manual.guest, p_seats: manual.seats, p_with_gear: manual.gear, p_source: manual.source }), t('Reserva manual añadida'), 'mb' + trip.id)
              if (!err) setManual({ ...manual, guest: '', seats: 1 })
            }}>
              <div className="row between"><b>{t('Añadir reserva manual')}</b><span className="small muted">{t('{n} libres en el barco', { n: s.boatFree })}</span></div>
              <div className="grid2" style={{ marginTop: 6 }}>
                <input aria-label={t('Nombre del cliente')} placeholder={t('Nombre del cliente')} required value={manual.guest} onChange={(e) => setManual({ ...manual, guest: e.target.value })} />
                <select aria-label={t('Origen')} value={manual.source} onChange={(e) => setManual({ ...manual, source: e.target.value })}>{SOURCES.map(([k, n]) => <option key={k} value={k}>{t(n)}</option>)}</select>
                <input aria-label={t('Plazas')} type="number" inputMode="numeric" min="1" max={Math.max(1, s.boatFree)} value={manual.seats} onChange={(e) => setManual({ ...manual, seats: +e.target.value })} />
                <label className="check"><input type="checkbox" checked={manual.gear} onChange={(e) => setManual({ ...manual, gear: e.target.checked })} /> {t('Con equipo')}</label>
              </div>
              <button className="btn small" style={{ marginTop: 8 }} disabled={busy === 'mb' + trip.id || s.boatFree < 1}>{t('Añadir')}</button>
            </form>
          )}

          <hr />
          <div className="row wrap">
            <Link to={'/centro/salida/' + trip.id} className="btn small ghost">{t('Editar salida')}</Link>
            {trip.status === 'draft' && verified && (
              <button type="button" className="btn small" onClick={() => run(supabase.from('trips').update({ status: 'published' }).eq('id', trip.id), t('Salida publicada'))}>{t('Publicar')}</button>
            )}
            {trip.status === 'draft' && !verified && <span className="small muted">{t('Podrás publicarla cuando tu centro esté verificado.')}</span>}
            {started && active.some((b) => b.checked_in_at && b.divers) && (
              <button type="button" className="btn small ghost" title={t('Confirma en la bitácora de cada buceador con check-in que hizo esta salida')}
                onClick={() => run(supabase.rpc('sign_trip_logs', { p_trip: trip.id }), t('Bitácoras firmadas. Las inmersiones que se apunten más tarde se firman al volver a pulsar.'))}>{t('Firmar bitácoras')}</button>
            )}
            {trip.status === 'published' && started && (
              <button type="button" className="btn small" onClick={() => run(supabase.from('trips').update({ status: 'completed' }).eq('id', trip.id), t('Salida marcada como completada'))}>{t('Marcar completada')}</button>
            )}
            {trip.status === 'published' && !started && (
              <>
                <label className="small row">{t('Bloquear plazas:')}
                  <input type="number" inputMode="numeric" min="0" style={{ width: 70 }} defaultValue={trip.blocked_seats}
                    onBlur={saveBlocked} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
                </label>
                <CancelTrip trip={trip} activeCount={active.length} paidTotal={paidTotal} run={run} />
              </>
            )}
          </div>
          <WaitCount tripId={trip.id} />
          <TripChat tripId={trip.id} />
          <p className="small muted">{trip.guides === 1
            ? t('Salida: {date} · {guides} guía × {n} buceadores', { date: dateTime(trip.departs_at), guides: trip.guides, n: trip.divers_per_guide })
            : t('Salida: {date} · {guides} guías × {n} buceadores', { date: dateTime(trip.departs_at), guides: trip.guides, n: trip.divers_per_guide })}</p>
        </>
      )}
    </div>
  )
}

// Lo que el guía revisa antes de salir: cuestionario médico, última inmersión, nitrox y tallas si alquila equipo
function DiverReady({ d, gear }) {
  const days = daysSinceDive(d)
  const sizes = [d.wetsuit_size && t('Traje {s}', { s: d.wetsuit_size }), d.bcd_size && t('Chaleco {s}', { s: d.bcd_size }), d.fin_size && t('Aletas {s}', { s: d.fin_size })].filter(Boolean)
  return (
    <div className="small diver-gear">
      {medicalValid(d)
        ? <span className={d.medical_result === 'physician_ok' ? 'pill warn' : 'pill ok'}>{d.medical_result === 'physician_ok' ? t('Médico: pedir autorización firmada') : t('Médico al día')}</span>
        : <span className="pill bad">{t('Sin cuestionario médico')}</span>}
      {days != null && days > 365 && <span className="pill warn">{t('Sin bucear desde hace más de 12 meses')}</span>}
      {days != null && days <= 365 && <span className="muted">{t('Última inmersión hace {n} días', { n: days })}</span>}
      {d.nitrox && <span className="muted">{t('Nitrox')}</span>}
      {d.allergies && <span className="pill warn">{t('Alergias: {a}', { a: d.allergies })}</span>}
      {d.insurance_provider && (!d.insurance_expiry || d.insurance_expiry >= manilaDate())
        ? <span className="muted">{t('Seguro: {s}', { s: d.insurance_provider })}</span>
        : <span className="pill warn">{t('Sin seguro de buceo')}</span>}
      {gear && (sizes.length ? <span className="muted">{sizes.join(' · ')}</span> : <span className="muted">{t('Sin tallas')}</span>)}
    </div>
  )
}

// Buceadores en la lista de espera (la plaza que se libera se les ofrece sola, 30 min)
function WaitCount({ tripId }) {
  const [n, setN] = useState(null)
  useEffect(() => { supabase.from('trip_waitlist').select('id', { count: 'exact', head: true }).eq('trip_id', tripId).eq('status', 'waiting').then(({ count }) => setN(count || 0)) }, [tripId])
  if (!n) return null
  return <p className="small"><b>{n === 1 ? t('1 buceador en la lista de espera') : t('{n} buceadores en la lista de espera', { n })}</b> · {t('si se libera una plaza, se le ofrece sola durante 30 min')}</p>
}
