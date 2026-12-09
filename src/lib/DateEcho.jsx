// Fecha escrita en el idioma de la app bajo un selector de fecha/hora. Los selectores nativos siguen el idioma del
// navegador («12/10/2026 07:30 AM» en una app en español): así no hay dudas entre día y mes ni con AM/PM.
import { locale } from './i18n'

export default function DateEcho({ date, time, id }) {
  if (!date) return null
  const d = new Date(date + 'T' + (time || '12:00') + ':00+08:00')
  if (isNaN(d)) return null
  const txt = d.toLocaleString(locale(), { timeZone: 'Asia/Manila', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) })
  return <span id={id} className="small muted hint date-echo" aria-live="polite">{txt}</span>
}
