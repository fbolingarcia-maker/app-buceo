// Cierre mensual del centro (Informes → Contabilidad). Sin JSX para poder probarlo en node (worker/test/ux9dic.mjs).
// Pagos en la app = los que cobra DivingSlot por la pasarela (tarjeta, GCash…; «demo» mientras los pagos están en modo
// demo). De ellos se descuentan la comisión y su IVA ya retenidos y lo devuelto al buceador: el resto es del centro.
// Misma regla de comisión que el Resumen: reservas por la app confirmadas o canceladas tarde, no en salidas canceladas por meteo.
// Cambio a otro día tras una cancelación del centro (worker/rebook.js): el dinero pasa de una reserva a otra sin pago nuevo;
// sale de la vieja (moved_php) y entra en la nueva (lo pagado que no viene de ningún cobro).
export const ONLINE = new Set(['card', 'gcash', 'demo'])

export function monthClose(trips, pays) {
  const byBooking = {}
  for (const p of pays) { const x = (byBooking[p.booking_id] ||= { online: 0, cash: 0 }); if (ONLINE.has(p.method)) x.online += p.amount_php; else x.cash += p.amount_php }
  const lines = []
  for (const tr of trips) for (const b of tr.bookings || []) {
    if (b.status === 'pending_payment' || b.status === 'expired') continue
    const pay = byBooking[b.id] || { online: 0, cash: 0 }
    const billable = tr.status !== 'cancelled_weather' && (b.status === 'confirmed' || b.status === 'cancelled_by_diver') && (b.commission_php || 0) > 0
    const commission = billable ? b.commission_php : 0, vat = billable ? (b.commission_vat_php || 0) : 0
    const retained = billable ? Math.min(b.commission_paid_php || 0, commission + vat) : 0
    const refund = b.refund_php || 0
    const live = tr.status !== 'cancelled_weather' && b.status === 'confirmed'
    const moved = Math.max(0, (b.paid_php || 0) - pay.online - pay.cash) - (b.moved_php || 0)
    lines.push({ b, tr, amount: live ? b.amount_php : 0, online: pay.online, cash: pay.cash, moved, commission, vat, retained, refund,
      toCentre: Math.max(0, pay.online + moved - retained - refund), pendingCommission: Math.max(0, commission + vat - retained) })
  }
  const sum = (k) => lines.reduce((s, l) => s + l[k], 0)
  return { lines, amount: sum('amount'), online: sum('online'), cash: sum('cash'), moved: sum('moved'), commission: sum('commission'), vat: sum('vat'),
    retained: sum('retained'), refund: sum('refund'), toCentre: sum('toCentre'), pendingCommission: sum('pendingCommission') }
}
