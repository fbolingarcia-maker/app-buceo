// Política de cancelación a la vista (antes de pagar, en la ficha de la salida y en cada reserva).
// La regla la aplica cancel_my_booking en el Worker (RULES.full_refund_hours = 24): hasta 24 h antes se devuelve todo;
// después, el centro se queda el 50 % del importe. Si el centro cancela, el buceador elige otro día o el reembolso.
import { t } from './i18n'
import { dateTime, php } from './format'
import Icon from './Icon'
import { ShieldCheck } from 'lucide-react'

export const FREE_CANCEL_H = 24
export const freeCancelUntil = (departsAt) => new Date(Date.parse(departsAt) - FREE_CANCEL_H * 36e5).toISOString()
export const freeCancelOpen = (departsAt, now = Date.now()) => Date.parse(departsAt) - now >= FREE_CANCEL_H * 36e5

// Lo que se devuelve si se cancela ahora (misma cuenta que el Worker: el centro se queda round(importe × 0,5))
export function refundIfCancelled(b, departsAt, now = Date.now()) {
  if (b.status === 'pending_payment' || freeCancelOpen(departsAt, now)) return { refund: b.paid_php || 0, keep: 0 }
  const keep = Math.round((b.amount_php || 0) * 0.5)
  return { refund: Math.max(0, (b.paid_php || 0) - keep), keep }
}

// Texto corto para una fila de datos: «Gratis hasta el jue, 9 dic, 07:30»
export function cancelShort(departsAt) {
  return freeCancelOpen(departsAt) ? t('Gratis hasta el {fecha}', { fecha: dateTime(freeCancelUntil(departsAt)) }) : t('Con menos de 24 h, el centro se queda el 50 %')
}

// Bloque completo, junto al total y al botón de pagar
export function CancelPolicy({ departsAt, style }) {
  const open = freeCancelOpen(departsAt)
  return (
    <div className="policy small" style={style}>
      <Icon icon={ShieldCheck} size={18} className="ok-ink" />
      <span>
        <b>{open ? t('Cancelación gratis hasta el {fecha}', { fecha: dateTime(freeCancelUntil(departsAt)) }) : t('Faltan menos de 24 h para la salida')}</b>
        {'. '}{open ? t('Después, si cancelas, el centro se queda el 50 % del importe.') : t('Si cancelas ahora, el centro se queda el 50 % del importe.')}
        {' '}{t('Si el centro cancela por el mar u otro imprevisto, eliges otro día o te devolvemos todo.')}
      </span>
    </div>
  )
}

// En la tarjeta de una reserva: cuánto se devolvería si se cancela ahora
export function RefundLine({ b, departsAt }) {
  const { refund, keep } = refundIfCancelled(b, departsAt)
  if (!keep) return <p className="small muted policy-line">{freeCancelOpen(departsAt) ? t('Cancelación gratis hasta el {fecha}.', { fecha: dateTime(freeCancelUntil(departsAt)) }) : t('Puedes cancelar sin coste mientras no esté pagada.')}</p>
  return <p className="small muted policy-line">{t('Faltan menos de 24 h: si cancelas, el centro se queda {keep} y te devolvemos {refund}.', { keep: php(keep), refund: php(refund) })}</p>
}
