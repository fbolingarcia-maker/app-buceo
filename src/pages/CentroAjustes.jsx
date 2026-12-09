import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { AGENCIES } from '../lib/agencies'
import { Link } from '../lib/router'
import { t } from '../lib/i18n'
import DestinoSelect from '../lib/DestinoSelect'
import { CENTER_LANGS, FlagImg, langName } from '../lib/langs'
import Icon from '../lib/Icon'
import { LocateFixed } from 'lucide-react'
import { CenterPhoto } from '../lib/photos'
import { CanalPropio, Extras, GreenFins, Packs } from '../lib/centroExtras'
import { TeamSection, WidgetSection } from '../lib/comunidad'
import { CenterGuideRatings } from '../lib/guides'
import { WaiverSettings } from '../lib/waiver'
import { hashParam } from '../lib/centro'
import { TripTemplates } from '../lib/templates'

// «Mi centro» por secciones (#/centro/ajustes?ver=perfil|reservas|equipo|canal): antes era una sola página de 5.500 px
// con doce bloques. Cada bloque guarda por su cuenta; la ficha avisa si se sale con cambios sin guardar.
const SECTIONS = [['perfil', 'Ficha del centro'], ['reservas', 'Salidas y reservas'], ['equipo', 'Equipo'], ['canal', 'Vender en tu web']]
export default function CentroAjustes() {
  const { center, refresh, readOnly, user } = useAuth()
  const [ver, setVer] = useState(() => (SECTIONS.some(([k]) => k === hashParam('ver')) ? hashParam('ver') : 'perfil'))
  const dirty = useRef(false)
  useEffect(() => {
    const on = () => { const v = hashParam('ver'); if (v && SECTIONS.some(([k]) => k === v)) setVer(v) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const pick = (v) => {
    if (v === ver) return
    if (dirty.current && !window.confirm(t('Tienes cambios sin guardar en la ficha del centro. ¿Salir sin guardar?'))) return
    dirty.current = false
    setVer(v); history.replaceState(null, '', window.location.pathname + '#/centro/ajustes?ver=' + v); window.scrollTo(0, 0)
  }
  return (
    <>
      <h1>{t('Mi centro')}</h1>
      <div className="seg settings-nav" role="tablist" aria-label={t('Secciones de Mi centro')}>
        {SECTIONS.map(([k, n]) => <button key={k} type="button" role="tab" aria-selected={ver === k} className={ver === k ? 'on' : ''} onClick={() => pick(k)}>{t(n)}</button>)}
      </div>
      {ver === 'perfil' && <>
        <h2>{t('Datos del centro')}</h2>
        <Datos center={center} refresh={refresh} onDirty={(d) => { dirty.current = d }} />
        <h2>{t('Foto del centro')}</h2>
        <CenterPhoto center={center} uid={user?.id} refresh={refresh} readOnly={readOnly} />
        <h2>{t('Green Fins y prácticas ecológicas')}</h2>
        <GreenFins center={center} refresh={refresh} readOnly={readOnly} />
      </>}
      {ver === 'reservas' && <>
        <h2>{t('Barcos y plazas')}</h2>
        <Barcos center={center} />
        <h2>{t('Plantillas de salida')}</h2>
        <TripTemplates center={center} readOnly={readOnly} />
        <h2>{t('Extras al reservar')}</h2>
        <Extras center={center} readOnly={readOnly} />
        <h2>{t('Bonos para varios días')}</h2>
        <Packs center={center} readOnly={readOnly} />
        <h2 id="descargo">{t('Descargo de responsabilidad')}</h2>
        {readOnly ? <p className="muted small">{t('Solo lo ve el equipo del centro.')}</p> : <WaiverSettings centerId={center.id} centerName={center.name} />}
      </>}
      {ver === 'equipo' && <>
        <h2 id="equipo">{t('Equipo')}</h2>
        <TeamSection center={center} readOnly={readOnly} />
        {!readOnly && <CenterGuideRatings centerId={center.id} staff />}
      </>}
      {ver === 'canal' && <>
        <h2>{t('Tu enlace de reservas')}</h2>
        <CanalPropio center={center} />
        <h2>{t('Widget de reservas para tu web')}</h2>
        <WidgetSection center={center} />
      </>}
    </>
  )
}

function Barcos({ center }) {
  const [boats, setBoats] = useState([])
  const [nb, setNb] = useState({ name: '', capacity: 10 })
  const [msg, setMsg] = useState(null)
  const load = useCallback(() => supabase.from('boats').select('*').eq('center_id', center.id).order('name').then(({ data }) => setBoats(data || [])), [center.id])
  useEffect(() => { load() }, [load])

  async function run(p, ok) { const { error } = await p; setMsg(error ? { ok: false, text: errMsg(error) } : { ok: true, text: ok }); load(); return error }

  return (
    <div className="card">
      {msg && <div className={msg.ok ? 'msg ok' : 'msg err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
      {boats.length === 0 && <p className="muted">{t('Añade tu primer barco para poder crear salidas.')}</p>}
      {boats.length > 0 && boats.length < 3 && <div className="row between wrap small" style={{ gap: 8, marginBottom: 8 }}><span className="muted">{t('¿Listo? Crea tu próxima salida con este barco.')}</span><Link to="/centro/nueva" className="btn small">{t('+ Nueva salida')}</Link></div>}
      <p className="small muted" style={{ marginTop: 0 }}>{t('Los barcos sirven para organizar tus salidas y su capacidad. Tú decides si los buceadores ven el nombre del barco.')}</p>
      {boats.map((b) => (
        <div key={b.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
          <div>
            <b>{b.name}</b> <span className="muted small">· {t('{n} plazas', { n: b.capacity })}</span> {!b.active && <span className="pill bad">{t('Inactivo')}</span>}
            <label className="check small" style={{ marginTop: 4 }}>
              <input type="checkbox" checked={!!b.show_to_divers} onChange={(e) => run(supabase.from('boats').update({ show_to_divers: e.target.checked }).eq('id', b.id), t('Barco actualizado'))} />
              {t('Mostrar el nombre del barco a los buceadores')}
            </label>
          </div>
          <div className="row">
            <input type="number" inputMode="numeric" aria-label={t('Capacidad de {name}', { name: b.name })} min="1" max="60" defaultValue={b.capacity} style={{ width: 70 }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
              onBlur={(e) => +e.target.value !== b.capacity && run(supabase.from('boats').update({ capacity: +e.target.value }).eq('id', b.id), t('Capacidad actualizada'))} />
            <button className="btn small ghost" onClick={() => run(supabase.from('boats').update({ active: !b.active }).eq('id', b.id), t('Barco actualizado'))}>{b.active ? t('Desactivar') : t('Activar')}</button>
          </div>
        </div>
      ))}
      <form className="row" style={{ marginTop: 12 }} onSubmit={async (e) => {
        e.preventDefault()
        const err = await run(supabase.from('boats').insert({ center_id: center.id, name: nb.name.trim(), capacity: +nb.capacity }), t('Barco añadido'))
        if (!err) setNb({ name: '', capacity: 10 })
      }}>
        <input className="grow" aria-label={t('Nombre del barco')} placeholder={t('Nombre del barco')} required value={nb.name} onChange={(e) => setNb({ ...nb, name: e.target.value })} />
        <input type="number" inputMode="numeric" aria-label={t('Capacidad')} title={t('Capacidad')} min="1" max="60" style={{ width: 80 }} value={nb.capacity} onChange={(e) => setNb({ ...nb, capacity: e.target.value })} />
        <button className="btn small">{t('Añadir')}</button>
      </form>
    </div>
  )
}

// Selector de idiomas con banderas
function LangPicker({ label, value, onChange }) {
  const toggle = (code) => onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code])
  return (
    <div className="field">
      <label>{label}</label>
      <div className="lang-pick" role="group" aria-label={label}>
        {CENTER_LANGS.map((l) => (
          <label key={l.code} className={value.includes(l.code) ? 'on' : ''}>
            <input type="checkbox" checked={value.includes(l.code)} onChange={() => toggle(l.code)} />
            <FlagImg code={l.code} size={18} /> {langName(l.code)}
          </label>
        ))}
      </div>
    </div>
  )
}

function Datos({ center, refresh, onDirty }) {
  const [f, setF] = useState({
    name: center.name || '', phone: center.phone || '', gcash_number: center.gcash_number || '',
    default_divers_per_guide: center.default_divers_per_guide || 4, locality: center.locality || '', website: center.website || '',
    lat: center.lat ?? null, lng: center.lng ?? null, destination: center.destination || '', province: center.province || '',
    languages: center.languages || [], course_languages: center.course_languages || [], agencies: center.agencies || [],
  })
  const [locating, setLocating] = useState(false)
  const [gps, setGps] = useState(false) // ubicación tomada con el GPS del móvil
  function useMyLocation() {
    if (!navigator.geolocation) return setMsg({ ok: false, text: t('Tu navegador no permite obtener la ubicación') })
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); setGps(true); setF((x) => ({ ...x, lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) })); setMsg({ ok: true, text: t('Ubicación obtenida. Pulsa «Guardar».') }) },
      () => { setLocating(false); setMsg({ ok: false, text: t('No se pudo obtener tu ubicación. Revisa los permisos del navegador.') }) },
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }
  const [msg, setMsg] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const [saved, setSaved] = useState(() => JSON.stringify(f))
  const dirty = JSON.stringify(f) !== saved
  useEffect(() => {
    onDirty?.(dirty)
    if (!dirty) return
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, onDirty])
  async function save(e) {
    e.preventDefault()
    const { error } = await supabase.from('centers').update({
      ...f, destination: f.destination || null, province: f.province || null, area: f.destination || center.area,
      default_divers_per_guide: +f.default_divers_per_guide, ...(gps ? { location_precision: 'exacta' } : {}),
    }).eq('id', center.id)
    setMsg(error ? { ok: false, text: errMsg(error) } : { ok: true, text: t('Datos guardados') })
    if (!error) { setSaved(JSON.stringify(f)); refresh() }
  }
  return (
    <form className="card" onSubmit={save}>
      <div className="field"><label htmlFor="centroajustes-1">{t('Nombre')}</label><input id="centroajustes-1" required value={f.name} onChange={set('name')} /></div>
      <div className="grid2">
        <div className="field"><label htmlFor="centroajustes-2">{t('Teléfono / WhatsApp')}</label><input id="centroajustes-2" type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} /></div>
        <div className="field"><label htmlFor="centroajustes-3">{t('Nº GCash')}</label><input id="centroajustes-3" value={f.gcash_number} onChange={set('gcash_number')} /></div>
        <div className="field"><label htmlFor="aj-dest">{t('Destino')}</label><DestinoSelect id="aj-dest" value={f.destination} onChange={(name, d) => setF((x) => ({
          ...x, destination: name, province: d?.province || '',
          ...(x.lat == null && d ? { lat: d.lat, lng: d.lng } : {}),
        }))} /></div>
        <div className="field"><label htmlFor="centroajustes-4">{t('Playa / barrio (opcional)')}</label><input id="centroajustes-4" placeholder={t('p. ej. Alona Beach')} value={f.locality} onChange={set('locality')} /></div>
        <div className="field"><label htmlFor="centroajustes-5">{t('Buceadores por guía')}</label><input id="centroajustes-5" type="number" inputMode="numeric" min="1" max="10" value={f.default_divers_per_guide} onChange={set('default_divers_per_guide')} /></div>
      </div>
      <LangPicker label={t('Idiomas en los que atendéis')} value={f.languages} onChange={(v) => setF((x) => ({ ...x, languages: v }))} />
      <LangPicker label={t('Idiomas en los que dais cursos')} value={f.course_languages} onChange={(v) => setF((x) => ({ ...x, course_languages: v }))} />
      <div className="field">
        <label>{t('Agencias con las que certificáis')}</label>
        <div className="lang-pick">
          {AGENCIES.map((a) => (
            <label key={a} className={f.agencies.includes(a) ? 'on' : ''}>
              <input type="checkbox" checked={f.agencies.includes(a)} onChange={() => setF((x) => ({ ...x, agencies: x.agencies.includes(a) ? x.agencies.filter((y) => y !== a) : [...x.agencies, a] }))} /> {a}
            </label>
          ))}
        </div>
      </div>
      <div className="field"><label htmlFor="centroajustes-6">{t('Web')}</label><input id="centroajustes-6" type="url" placeholder="https://" value={f.website} onChange={set('website')} /></div>
      <div className="field">
        <label>{t('Ubicación en el mapa')}</label>
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn small ghost" disabled={locating} onClick={useMyLocation}>{locating ? t('Buscando…') : <><Icon icon={LocateFixed} />{t('Usar mi ubicación actual')}</>}</button>
          {f.lat != null && f.lng != null
            ? <a className="small" href={`https://maps.google.com/?q=${f.lat},${f.lng}`} target="_blank" rel="noreferrer">{t('Ver en el mapa')}</a>
            : <span className="small muted">{t('Sin ubicación: los buceadores no te verán en «Cerca de mí».')}</span>}
        </div>
        <p className="small muted" style={{ margin: '6px 0 0' }}>{t('Hazlo desde el centro para que los buceadores te encuentren cerca.')}</p>
      </div>
      {msg && <div className={msg.ok ? 'msg ok' : 'msg err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
      <div className={'sticky-save' + (dirty ? ' dirty' : '')}>
        {dirty && <span className="small"><b>{t('Cambios sin guardar')}</b></span>}
        <button className="btn">{t('Guardar')}</button>
      </div>
    </form>
  )
}
