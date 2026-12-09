// Plantillas de salida (worker/templates.js): se guardan desde «Nueva salida» y se usan al crear la siguiente.
// En Mi centro → Salidas y reservas se ven y se borran.
import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg } from './supabase'
import { t } from './i18n'
import { php } from './format'

// Campos del formulario de Nueva salida que guarda una plantilla
export const TEMPLATE_FIELDS = ['boat_id', 'hour', 'num_dives', 'min_level', 'price_php', 'gear_rental_php', 'guides', 'divers_per_guide',
  'seat_override', 'include_fees', 'fees_per_diver', 'early_pct', 'early_days', 'kind', 'activity', 'course_name', 'course_days', 'course_prereq', 'sites']

export function useTemplates(centerId) {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    if (!centerId) return
    supabase.rpc('trip_templates', { p_center: centerId }).then(({ data, error }) => { setError(error ? errMsg(error) : ''); setList(data || []) })
  }, [centerId])
  useEffect(load, [load])
  return { list, error, load }
}

// Aplica una plantilla al formulario: mantiene el día y lo que la plantilla no trae
export function applyTemplate(f, data, boats) {
  const o = { ...f }
  for (const k of TEMPLATE_FIELDS) if (data[k] !== undefined) o[k] = data[k]
  if (o.boat_id && boats && !boats.some((b) => b.id === o.boat_id)) o.boat_id = f.boat_id
  const n = o.num_dives || f.num_dives
  o.sites = Array.from({ length: n }, (_, i) => (data.sites || [])[i] || '')
  if (o.seat_override == null) o.seat_override = ''
  if (o.fees_per_diver == null) o.fees_per_diver = ''
  if (o.course_days == null) o.course_days = ''
  return o
}

export function templateSummary(d) {
  const kind = d.kind === 'course' ? (d.course_name || t('Curso')) : { snorkel: t('Esnórquel'), freedive: t('Apnea'), try_dive: t('Bautismo') }[d.activity] || t('Salida de buceo')
  return [kind, d.hour, d.num_dives && (d.activity === 'snorkel' ? t('{n} paradas', { n: d.num_dives }) : t('{n} inmersiones', { n: d.num_dives })), d.price_php && php(d.price_php)].filter(Boolean).join(' · ')
}

// Selector en Nueva salida + guardar el formulario actual como plantilla
export function TemplatePicker({ centerId, f, onApply }) {
  const { list, load } = useTemplates(centerId)
  if (!list || !list.length) return null
  return (
    <div className="field">
      <label htmlFor="ns-tpl">{t('Empezar desde una plantilla')}</label>
      <select id="ns-tpl" defaultValue="" onChange={(e) => { const x = list.find((y) => y.id === e.target.value); if (x) onApply(x.data); e.target.value = '' }} onFocus={load}>
        <option value="">{t('Elige una plantilla…')}</option>
        {list.map((x) => <option key={x.id} value={x.id}>{x.name} · {templateSummary(x.data)}</option>)}
      </select>
    </div>
  )
}

export function SaveTemplate({ centerId, f }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [msg, setMsg] = useState(null)
  async function save() {
    const data = Object.fromEntries(TEMPLATE_FIELDS.map((k) => [k, f[k]]))
    data.sites = (f.sites || []).slice(0, f.num_dives)
    const { data: r, error } = await supabase.rpc('trip_template_save', { p_center: centerId, p_name: name, p_data: data })
    setMsg(error ? { ok: false, text: errMsg(error) } : { ok: true, text: r?.replaced ? t('Plantilla «{name}» actualizada', { name: name.trim() }) : t('Plantilla «{name}» guardada', { name: name.trim() }) })
    if (!error) setOpen(false)
  }
  return (
    <div className="stack" style={{ gap: 6, marginTop: 10 }}>
      {!open
        ? <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => { setOpen(true); setMsg(null) }}>{t('Guardar como plantilla')}</button>
        : (
          <div className="row wrap" style={{ gap: 6, alignItems: 'flex-end' }}>
            <div className="field" style={{ margin: 0, flex: '1 1 220px' }}>
              <label htmlFor="ns-tpl-name">{t('Nombre de la plantilla')}</label>
              <input id="ns-tpl-name" maxLength={60} autoFocus placeholder={t('p. ej. Mañana 3 inmersiones Balicasag')} value={name} onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (name.trim()) save() } }} />
            </div>
            <button type="button" className="btn small" disabled={!name.trim()} onClick={save}>{t('Guardar plantilla')}</button>
            <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>{t('Cancelar')}</button>
          </div>
        )}
      <p className="small muted" style={{ margin: 0 }}>{t('Guarda barco, hora, precio, guías y puntos para crear la próxima salida en dos toques. El día no se guarda.')}</p>
      {msg && <div className={msg.ok ? 'msg ok' : 'msg err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
    </div>
  )
}

// Mi centro → Salidas y reservas
export function TripTemplates({ center, readOnly }) {
  const { list, error, load } = useTemplates(center.id)
  async function del(x) {
    if (!window.confirm(t('¿Borrar la plantilla «{name}»? Las salidas ya creadas no cambian.', { name: x.name }))) return
    const { error } = await supabase.rpc('trip_template_delete', { p_id: x.id })
    if (error) alert(errMsg(error)); else load()
  }
  return (
    <div className="card stack">
      {error && <div className="msg err" role="alert">{error}</div>}
      {list && list.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('Aún no tienes plantillas. Al crear una salida, pulsa «Guardar como plantilla» y la próxima vez solo tendrás que elegir el día.')}</p>}
      {(list || []).map((x) => (
        <div key={x.id} className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
          <div><b>{x.name}</b><div className="small muted">{templateSummary(x.data)}</div></div>
          {!readOnly && <button type="button" className="btn small ghost danger-text" onClick={() => del(x)}>{t('Borrar')}</button>}
        </div>
      ))}
      {!readOnly && <a className="btn small ghost" style={{ alignSelf: 'flex-start' }} href="#/centro/nueva">{t('Nueva salida')}</a>}
    </div>
  )
}
