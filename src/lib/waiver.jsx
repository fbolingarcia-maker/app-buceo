// Descargo de responsabilidad del centro, firmado en la app (worker/waiver.js). El buceador lo firma desde la reserva o
// desde Reservas; el centro escribe su texto en Ajustes y ve en la Agenda quién lo ha firmado.
import { useEffect, useState } from 'react'
import { supabase, errMsg } from './supabase'
import { useAuth } from './auth'
import { t, getLang } from './i18n'
import { dateTime } from './format'
import Icon from './Icon'
import { Check, FilePenLine, X, Printer, TriangleAlert } from 'lucide-react'
import { SignaturePad, SignatureView } from './medicalForm'

// Plantilla orientativa (redacción propia, no la de ninguna agencia): el centro la revisa y la adapta
const TEMPLATE = {
  es: (c) => ({
    title: 'Descargo de responsabilidad y asunción de riesgos',
    body: `Yo, la persona que firma, participo voluntariamente en actividades de buceo, esnórquel o apnea organizadas por ${c} («el centro»).

1. Riesgos. Entiendo que bucear tiene riesgos propios, entre otros: enfermedad descompresiva, embolia gaseosa, ahogamiento, lesiones por la vida marina, corrientes, cambios del tiempo y fallos del equipo, y que en el lugar de la inmersión puede no haber atención médica ni cámara hiperbárica cerca.

2. Mi estado y mi nivel. Declaro que estoy en condiciones físicas de bucear, que he respondido con verdad al cuestionario médico y que bucearé dentro de los límites de mi certificación y de mi experiencia.

3. Normas. Seguiré las instrucciones del briefing, del guía y de la tripulación, bucearé con mi compañero y no tomaré alcohol ni drogas antes de bucear. El centro puede cambiar el punto de buceo, retrasar o cancelar la salida, o no dejarme bucear, por mi seguridad o la del grupo.

4. Equipo. Revisaré el equipo antes de usarlo, avisaré de cualquier fallo y respondo de su pérdida o daño por mal uso.

5. Responsabilidad. Asumo los riesgos anteriores y, en la medida que permita la ley de Filipinas, renuncio a reclamar al centro, a su personal y a sus guías por daños que resulten de esos riesgos, salvo los causados por negligencia grave o mala conducta.

6. Emergencias. Autorizo al centro a darme primeros auxilios y a organizar mi traslado a un centro médico si hace falta, a mi cargo o al de mi seguro.

7. Datos. Acepto que el centro guarde este documento firmado y lo use solo para gestionar mis inmersiones y ante una posible reclamación.

He leído este documento, lo entiendo y lo firmo libremente.`,
  }),
  en: (c) => ({
    title: 'Liability release and assumption of risk',
    body: `I, the person signing, take part voluntarily in scuba diving, snorkelling or freediving activities run by ${c} ("the centre").

1. Risks. I understand that diving has its own risks, including decompression sickness, gas embolism, drowning, injuries from marine life, currents, changes in the weather and equipment failure, and that medical care or a hyperbaric chamber may not be close to the dive site.

2. My fitness and level. I declare that I am physically fit to dive, that I answered the medical questionnaire truthfully and that I will dive within the limits of my certification and experience.

3. Rules. I will follow the instructions of the briefing, the guide and the crew, dive with my buddy and not take alcohol or drugs before diving. The centre may change the dive site, delay or cancel the trip, or not let me dive, for my safety or the group's.

4. Equipment. I will check the equipment before using it, report any fault and am responsible for its loss or damage through misuse.

5. Liability. I accept the risks above and, as far as the law of the Philippines allows, waive any claim against the centre, its staff and its guides for harm resulting from those risks, except harm caused by gross negligence or misconduct.

6. Emergencies. I authorise the centre to give me first aid and arrange my transfer to a medical facility if needed, at my own cost or my insurer's.

7. Data. I agree that the centre keeps this signed document and uses it only to manage my dives and in case of a claim.

I have read this document, I understand it and I sign it freely.`,
  }),
}

// Buceador: estado y botón para leer y firmar. compact = una línea (paso 2 de la reserva, tarjeta de Reservas)
// row = fila del paso 2 de la reserva (como certificación o seguro); onlyMissing = nada si ya está firmado
export function WaiverSign({ centerId, bookingId, centerName, compact, row, onlyMissing, onChange }) {
  const { diver } = useAuth()
  const [d, setD] = useState(null)
  const [open, setOpen] = useState(false)
  const load = () => supabase.rpc('waiver_get', { p_center: centerId }).then(({ data }) => { setD(data || { waiver: null }); onChange?.(data) })
  useEffect(() => { if (centerId) load() // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerId])
  if (!d?.waiver) return null
  const w = d.waiver
  const status = d.signed
    ? <span className="small"><Icon icon={Check} size={14} className="ok-ink" /> {t('Firmado el {fecha}', { fecha: dateTime(d.mine.signed_at) })}</span>
    : <span className="small">{d.mine ? t('El centro ha cambiado el texto: fírmalo de nuevo.') : w.required ? t('El centro lo pide antes de salir.') : t('El centro lo ofrece; firmarlo es opcional.')} <button type="button" className="linkish" onClick={() => setOpen(true)}>{t('Leer y firmar (1 min)')}</button></span>
  if (onlyMissing && d.signed) return null
  const modal = open && <WaiverModal w={w} centerId={centerId} bookingId={bookingId} defaultName={diver?.full_name || ''} onClose={() => setOpen(false)} onDone={() => { setOpen(false); load() }} />
  if (row) return (
    <li className="pd-row">
      <Icon icon={d.signed ? Check : TriangleAlert} size={16} className={d.signed ? 'ok-ink' : w.required ? 'warn-ink' : 'muted'} />
      <span><b>{t('Descargo de responsabilidad')}</b><br />{status}</span>
      {modal}
    </li>
  )
  return (
    <>
      {compact ? status : (
        <div className={'msg ' + (d.signed ? 'ok' : 'warn')} role="status">
          <b className="row" style={{ gap: 6 }}><Icon icon={FilePenLine} size={16} /> {t('Descargo de responsabilidad de {centro}', { centro: centerName || '' })}</b>
          <div style={{ marginTop: 4 }}>{status}</div>
        </div>
      )}
      {modal}
    </>
  )
}

function WaiverModal({ w, centerId, bookingId, defaultName, onClose, onDone }) {
  const [name, setName] = useState(defaultName)
  const [sig, setSig] = useState('')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function sign(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('waiver_sign', { p_center: centerId, p_version: w.version, p_name: name, p_signature: sig, p_booking: bookingId || null })
    setBusy(false)
    if (error) return setErr(errMsg(error))
    onDone()
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="wv-h">
      <form className="modal-card waiver-modal" onSubmit={sign}>
        <button type="button" className="modal-x" onClick={onClose} aria-label={t('Cerrar')}><Icon icon={X} /></button>
        <h2 id="wv-h" style={{ marginTop: 0 }}>{w.title}</h2>
        <div className="waiver-text" tabIndex={0}>{w.body}</div>
        <div className="field"><label htmlFor="wv-name">{t('Tu nombre completo')}</label><input id="wv-name" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></div>
        <div className="field"><span className="label">{t('Firma')}</span><SignaturePad onChange={setSig} /></div>
        <label className="check field"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> {t('He leído el texto completo y lo acepto')}</label>
        {err && <div className="msg err" role="alert">{err}</div>}
        <button className="btn block" disabled={busy || !agree || !sig || name.trim().length < 3}>{busy ? t('Un momento…') : t('Firmar')}</button>
        <p className="small muted" style={{ margin: '8px 0 0' }}>{t('Lo ven solo tú y el equipo del centro. Queda la fecha, la versión del texto y tu firma.')}</p>
      </form>
    </div>
  )
}

// Centro (Ajustes): su texto, si lo pide a todos, plantilla y versión
export function WaiverSettings({ centerId, centerName }) {
  const [w, setW] = useState(undefined)
  const [f, setF] = useState({ title: '', body: '', required: true })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const load = () => supabase.rpc('waiver_get', { p_center: centerId }).then(({ data }) => { const x = data?.waiver || null; setW(x); if (x) setF({ title: x.title, body: x.body, required: x.required }) })
  useEffect(() => { if (centerId) load() // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerId])
  if (w === undefined) return <p className="muted small">{t('Cargando…')}</p>
  const useTemplate = (l) => setF({ ...f, ...TEMPLATE[l](centerName || 'el centro') })
  async function save(e) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('waiver_set', { p_center: centerId, p_title: f.title, p_body: f.body, p_required: f.required })
    setBusy(false)
    if (error) return setMsg({ ok: false, text: errMsg(error) })
    setMsg({ ok: true, text: data?.changed && w ? t('Guardado como versión {n}: los buceadores que firmaron la anterior tendrán que firmar de nuevo.', { n: data.version }) : t('Guardado') })
    load()
  }
  async function remove() {
    if (!window.confirm(t('¿Quitar el descargo? Tus buceadores dejarán de verlo. Las firmas que ya tienes se conservan.'))) return
    await supabase.rpc('waiver_remove', { p_center: centerId }); setW(null); setF({ title: '', body: '', required: true })
  }
  return (
    <form className="card" onSubmit={save}>
      <p className="small muted" style={{ marginTop: 0 }}>{t('Tus buceadores lo leen y lo firman con el dedo en la app antes de salir. En la Agenda ves quién lo ha firmado y puedes imprimirlo.')}</p>
      {!w && !f.body && (
        <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
          <button type="button" className="btn small ghost" onClick={() => useTemplate(getLang() === 'es' ? 'es' : 'en')}>{t('Empezar con la plantilla de DivingSlot')}</button>
          <button type="button" className="btn small ghost" onClick={() => useTemplate(getLang() === 'es' ? 'en' : 'es')}>{getLang() === 'es' ? t('Plantilla en inglés') : t('Plantilla en español')}</button>
        </div>
      )}
      <div className="field"><label htmlFor="wv-t">{t('Título')}</label><input id="wv-t" maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required /></div>
      <div className="field"><label htmlFor="wv-b">{t('Texto completo')}</label><textarea id="wv-b" rows={12} maxLength={12000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required /></div>
      <p className="small muted" style={{ marginTop: -6 }}>{t('La plantilla es orientativa: revísala con tu abogado o con tu agencia (PADI, SSI…) antes de usarla. Si cambias el texto, se guarda una versión nueva y se pide firmar otra vez.')}</p>
      <label className="check field"><input type="checkbox" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} /> {t('Pedirlo a todos mis buceadores (sale en «Lo que falta» y en el recordatorio de 3 días)')}</label>
      {w && <p className="small muted">{t('Versión {n} · actualizado el {fecha}', { n: w.version, fecha: dateTime(w.updated_at) })}</p>}
      {msg && <div className={msg.ok ? 'msg ok' : 'msg err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn" disabled={busy}>{busy ? t('Guardando…') : t('Guardar descargo')}</button>
        {w && <button type="button" className="btn ghost danger-text" onClick={remove}>{t('Quitar')}</button>}
      </div>
    </form>
  )
}

// Centro (Agenda) o el propio buceador: ver e imprimir la firma de una reserva
export function WaiverDocButton({ bookingId, name }) {
  const [open, setOpen] = useState(false)
  const [s, setS] = useState(undefined)
  useEffect(() => { if (open && s === undefined) supabase.rpc('waiver_signature', { p_booking: bookingId }).then(({ data }) => setS(data || null)) }, [open, s, bookingId])
  return (
    <>
      <button type="button" className="linkish small" onClick={() => setOpen(true)}><Icon icon={FilePenLine} size={14} /> {t('Descargo')}</button>
      {open && (
        <div className="modal" role="dialog" aria-modal="true" aria-label={t('Descargo firmado')} onClick={() => setOpen(false)}>
          <div className="modal-card waiver-modal print-only-this" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-x no-print" onClick={() => setOpen(false)} aria-label={t('Cerrar')}><Icon icon={X} /></button>
            {s === undefined ? <p className="muted">{t('Cargando…')}</p> : !s ? <p className="muted">{t('{name} aún no ha firmado el descargo.', { name: name || '' })}</p> : <>
              <h2 style={{ marginTop: 0 }}>{s.title}</h2>
              <div className="waiver-text print-full">{s.body}</div>
              <p><b>{s.full_name}</b> · {t('firmado el {fecha}', { fecha: dateTime(s.signed_at) })} · {t('versión {n}', { n: s.version })}</p>
              <SignatureView d={s.signature} />
              <p className="tiny muted" style={{ overflowWrap: 'anywhere' }}>SHA-256: {s.text_hash}</p>
              <button type="button" className="btn small ghost no-print" onClick={() => window.print()}><Icon icon={Printer} size={16} /> {t('Imprimir')}</button>
            </>}
          </div>
        </div>
      )}
    </>
  )
}
