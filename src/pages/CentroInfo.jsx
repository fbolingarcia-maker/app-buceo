import { useEffect, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { Link } from '../lib/router'
import { t } from '../lib/i18n'
import { levelName, time, dayLabel, manilaDate } from '../lib/format'
import { loadRatings, centerScore } from '../lib/places'
import { Flags, langName } from '../lib/langs'
import { Agencies } from '../lib/agencies'
import { GreenFinsBadge, EcoList, LastMinuteTag, PriceTag } from '../lib/extras'
import Icon from '../lib/Icon'
import FavButton from '../lib/FavButton'
import { CenterReviews } from '../lib/plus'
import { CenterGuideRatings } from '../lib/guides'
import { FollowButton } from '../lib/comunidad'
import { useAuth } from '../lib/auth'
import { centerPhotoUrl } from '../lib/photos'
import { ArrowLeft, ChevronRight, MapPin, ShieldCheck } from 'lucide-react'

// Ficha pública de un centro: datos, valoración y próximas salidas
export default function CentroInfo({ id }) {
  const [c, setC] = useState(null)
  const [trips, setTrips] = useState([])
  const [rating, setRating] = useState(null)
  const [rev, setRev] = useState(null)
  const [error, setError] = useState('')
  const [allDays, setAllDays] = useState(false)

  useEffect(() => {
    supabase.from('centers').select('id, name, area, locality, destination, province, website, phone, listing_status, lat, lng, location_precision, source_url, languages, course_languages, agencies, agency_detail, verification_status, green_fins, green_fins_verified, eco, photo_v').eq('id', id).maybeSingle()
      .then(({ data, error }) => { if (error) setError(errMsg(error)); setC(data || false) })
    supabase.from('published_trips').select('*').eq('center_id', id).gte('departs_at', new Date().toISOString()).order('departs_at').limit(60)
      .then(({ data }) => setTrips(data || []))
    loadRatings().then((r) => setRating(r[id] || null))
    supabase.rpc('center_reviews', { p_center: id, p_limit: 1 }).then(({ data }) => setRev(data || null))
  }, [id])

  if (c === null) return <p className="muted">{error || t('Cargando…')}</p>
  if (c === false) return <div className="card">{t('Centro no encontrado.')} <Link to="/centros">{t('Ver el directorio de centros')}</Link></div>

  const dest = c.destination || c.area
  const byDay = Object.entries(trips.reduce((m, tr) => { const d = manilaDate(new Date(tr.departs_at)); (m[d] = m[d] || []).push(tr); return m }, {}))
  const mapUrl = c.location_precision === 'exacta' && c.lat
    ? `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`
    : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c.name + ' ' + (dest || ''))

  return (
    <>
      <Link to="/centros" className="small"><Icon icon={ArrowLeft} size={16} /> {t('Centros')}</Link>
      {c.photo_v > 0 && <img className="hero-photo" src={centerPhotoUrl(c.id, c.photo_v)} alt={t('Foto de {name}', { name: c.name })} style={{ marginTop: 10 }} />}
      <h1 style={{ marginTop: 8, marginBottom: 4 }}>{c.name}</h1>
      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        {dest && <Link to={'/d/' + encodeURIComponent(dest)} className="small"><Icon icon={MapPin} size={14} /> {[c.locality !== dest ? c.locality : null, dest, c.province].filter(Boolean).join(', ')}</Link>}
        {(() => { const sc = centerScore(rev?.avg, rev?.count, rating); return sc && <span className="pill ok" title={t('Junta {r} reseñas de reservas y {l} valoraciones de inmersiones en la bitácora', { r: sc.reviews, l: sc.logs })}>★ {sc.rating} · {sc.count === 1 ? t('1 valoración') : t('{n} valoraciones', { n: sc.count })}</span> })()}
        {c.listing_status === 'socio' ? <span className="pill ok">{t('Reserva en la app')}</span> : <span className="pill">{t('Próximamente')}</span>}
        <GreenFinsBadge level={c.green_fins} verified={c.green_fins_verified} />
        {c.verification_status === 'verified' && c.listing_status === 'socio' && <span className="pill ok" title={t('DivingSlot ha comprobado los permisos y la identidad de este centro')}><Icon icon={ShieldCheck} size={14} /> {t('Centro verificado')}</span>}
      </div>
      {c.agencies?.length > 0 && (
        <div className="row wrap small" style={{ gap: 8, marginBottom: 12 }}>
          <span className="muted">{t('Certifica con')}</span><Agencies list={c.agencies} />{c.agency_detail && <span className="muted">· {c.agency_detail}</span>}
        </div>
      )}

      {Object.values(c.eco || {}).some(Boolean) && (
        <div className="card"><div className="over" style={{ marginBottom: 6 }}>{t('Prácticas ecológicas')}</div><EcoList eco={c.eco} /></div>
      )}

      {(c.languages?.length > 0 || c.course_languages?.length > 0) && (
        <div className="card stack small">
          {c.languages?.length > 0 && <div className="row between" style={{ gap: 8 }}><span className="muted">{t('Atienden en')}</span><span><Flags codes={c.languages} size={20} /> {c.languages.map(langName).join(', ')}</span></div>}
          {c.course_languages?.length > 0 && <div className="row between" style={{ gap: 8 }}><span className="muted">{t('Cursos en')}</span><span><Flags codes={c.course_languages} size={20} /> {c.course_languages.map(langName).join(', ')}</span></div>}
        </div>
      )}

      <div className="card row wrap" style={{ gap: 8 }}>
        <FavButton id={c.id} name={c.name} />
        <FollowIf id={c.id} />
        {c.phone && <a className="btn small ghost" href={'https://wa.me/' + c.phone.replace(/\D/g, '')} target="_blank" rel="noreferrer">WhatsApp</a>}
        {c.website && <a className="btn small ghost" href={c.website} target="_blank" rel="noreferrer">{t('Web')}</a>}
        {!c.website && c.source_url && <a className="btn small ghost" href={c.source_url} target="_blank" rel="noreferrer">{t('Más información')}</a>}
        <a className="btn small ghost" href={mapUrl} target="_blank" rel="noreferrer">{t('Mapa')}</a>
      </div>

      <CentroPacks centerId={id} />
      <h2>{t('Próximas salidas')}</h2>
      {trips.length === 0 && (
        <div className="card muted">
          {c.listing_status === 'socio' ? t('Este centro no tiene salidas publicadas ahora mismo.') : t('Este centro todavía no publica sus salidas en DivingSlot. Puedes contactarle directamente.')}
        </div>
      )}
      {/* Agrupadas por día y en filas compactas: un centro puede tener decenas de salidas */}
      {byDay.slice(0, allDays ? undefined : 3).map(([day, list]) => (
        <div key={day}>
          <h3 className="day-h">{dayLabel(day, { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
          <div className="list" style={{ marginTop: 6 }}>
            {list.map((tr) => (
              <Link key={tr.id} to={'/salida/' + tr.id} className="li trip-li">
                <b className="data trip-time">{time(tr.departs_at)}</b>
                <span className="grow" style={{ minWidth: 0 }}>
                  <b className="ellipsis">{(tr.sites || []).join(' · ') || t('Puntos por confirmar')}</b>
                  <small className="ellipsis">{t('{n} inmersiones', { n: tr.num_dives })} · {t('Mín. {nivel}', { nivel: levelName(tr.min_level) })}</small>
                </span>
                <span style={{ textAlign: 'right' }}>
                  <span><LastMinuteTag trip={tr} /> <PriceTag trip={tr} withFees /></span>
                  <small className={tr.available_seats > 0 ? (tr.available_seats === 1 ? 'last' : '') : 'full'}>{tr.available_seats > 0 ? (tr.available_seats === 1 ? t('Última plaza') : t('{n} plazas', { n: tr.available_seats })) : t('Completa')}</small>
                </span>
                <ChevronRight size={18} />
              </Link>
            ))}
          </div>
        </div>
      ))}
      {!allDays && byDay.length > 3 && <button type="button" className="btn ghost block" onClick={() => setAllDays(true)}>{t('Ver más días ({n})', { n: byDay.length - 3 })}</button>}
      <h2>{t('Reseñas')}</h2>
      {(() => { const sc = centerScore(rev?.avg, rev?.count, rating); return sc && sc.logs > 0 && sc.reviews > 0 && <p className="small muted" style={{ marginTop: -4 }}>{t('La nota del centro ({r}) junta estas reseñas y {l} valoraciones de inmersiones en la bitácora.', { r: sc.rating, l: sc.logs })}</p> })()}
      <div className="card"><CenterReviews centerId={id} limit={10} />{' '}<ReviewsEmpty centerId={id} /></div>
      <CenterGuideRatings centerId={id} />
    </>
  )
}

// Bonos del centro (N salidas en X días con descuento)
function CentroPacks({ centerId }) {
  const [packs, setPacks] = useState([])
  useEffect(() => { supabase.from('center_packs').select('id, name, trips, discount_pct, valid_days').eq('center_id', centerId).eq('active', true).order('trips').then(({ data }) => setPacks(data || [])) }, [centerId])
  if (!packs.length) return null
  return (
    <div className="card msg ok" style={{ margin: '12px 0' }}>
      <b>{t('Bonos del centro')}</b>
      {packs.map((p) => <div key={p.id} className="small">{p.name}: {t('con {n} salidas en {d} días, −{pct} % a partir de la {n}.ª', { n: p.trips, d: p.valid_days, pct: p.discount_pct })}</div>)}
      <div className="small muted">{t('Se aplica solo al reservar.')}</div>
    </div>
  )
}
function ReviewsEmpty({ centerId }) {
  const [n, setN] = useState(null)
  useEffect(() => { supabase.rpc('center_reviews', { p_center: centerId, p_limit: 1 }).then(({ data }) => setN(data?.count || 0)) }, [centerId])
  return n === 0 ? <span className="small muted">{t('Aún no hay reseñas. Los buceadores pueden valorar el centro después de su salida.')}</span> : null
}

// Seguir al centro: solo con sesión (sus salidas y avistamientos salen en tu muro)
function FollowIf({ id }) {
  const { session, isCenter } = useAuth()
  return session && !isCenter ? <FollowButton type="center" id={id} /> : null
}
