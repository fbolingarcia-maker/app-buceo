// Pruebas de las mejoras del análisis de usabilidad del 9 dic 2026 (sin red): node --no-warnings worker/test/ux9dic.mjs
// Confirmar el email con un código sin salir de la reserva, descargo firmado, plantillas de salida, exportación
// contable, guías por buceador y cambiar la reserva uno mismo.
import { D1 } from './shim.mjs'
import { handleApi } from '../index.js'

const ORIGIN = 'https://divingslot.test'
const db = new D1(new URL('../schema.sql', import.meta.url).pathname)
const env = { DB: db, AUTH_SECRET: 'prueba-secreto-de-32-caracteres-x', EMAIL_DEV_LOG: '1', PBKDF2_ITER: '1000', STAFF_MFA_OPTIONAL: '1', ASSETS: { fetch: () => new Response('app') } }
let fails = 0, passes = 0
const ok = (c, name, extra) => { if (c) passes++; else { fails++; console.log('  ✗', name, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : '') } }
const section = (s) => console.log('·', s)
const mails = []
const log = console.log
console.log = (...a) => { if (a[0] === 'EMAIL (modo prueba)') mails.push({ to: a[1], subject: a[2], url: a[3], code: a[4] }); else log(...a) }
console.error = (...a) => { if (process.env.DEBUG) log(...a) }

class Client {
  constructor() { this.cookie = ''; this.ip = '10.2.' + Math.floor(Math.random() * 250) + '.' + Math.floor(Math.random() * 250) }
  async raw(method, path, body) {
    const h = { Origin: ORIGIN, 'X-DivingSlot': '1', 'CF-Connecting-IP': this.ip }
    if (this.cookie) h.Cookie = this.cookie
    if (body !== undefined) h['Content-Type'] = 'application/json'
    const res = await handleApi(new Request(ORIGIN + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' }), env, { waitUntil: (p) => p })
    const sc = res.headers.get('Set-Cookie')
    if (sc) { const v = sc.split(';')[0]; this.cookie = v.endsWith('=') ? '' : v }
    return res
  }
  async call(m, p, b) { const r = await this.raw(m, p, b); const j = await r.json().catch(() => null); return { status: r.status, ...j } }
  rest(q) { return this.call('POST', '/api/rest', q) }
  rpc(n, a) { return this.call('POST', '/api/rpc/' + n, a) }
  async signup(email, data = {}) {
    await this.call('POST', '/api/auth/signup', { email, password: 'Clave1234', data })
    const link = new URL(mails.filter((m) => m.to === email).pop().url)
    await this.raw('GET', link.pathname + link.search)
  }
}
const code = (r) => r.error?.message?.split(':')[0]
const dep = (h) => new Date(Date.now() + h * 36e5).toISOString()

section('confirmar el email con el código, sin salir de la app')
{
  const N = new Client()
  let r = await N.call('POST', '/api/auth/signup', { email: 'nuevo@x.test', password: 'Clave1234', data: { full_name: 'Nuevo Buzo' } })
  const m = mails.filter((x) => x.to === 'nuevo@x.test').pop()
  ok(r.status === 200 && !N.cookie, 'el alta no abre sesión hasta confirmar', r)
  ok(/^\d{6}$/.test(m?.code || '') && /\/api\/auth\/verify\?type=confirm/.test(m?.url || ''), 'el email lleva el enlace y un código de 6 cifras', m)
  r = await N.call('POST', '/api/auth/login', { email: 'nuevo@x.test', password: 'Clave1234' })
  ok(r.error?.code === 'email_not_confirmed', 'sin confirmar no se entra con la contraseña', r)
  const wrong = m.code === '000000' ? '111111' : '000000'
  r = await N.call('POST', '/api/auth/verify-code', { email: 'nuevo@x.test', code: wrong })
  ok(r.status === 400 && !N.cookie, 'un código equivocado no confirma', r)
  r = await N.call('POST', '/api/auth/verify-code', { email: 'nuevo@x.test', code: m.code.slice(0, 3) + ' ' + m.code.slice(3) })
  ok(r.status === 200 && r.user?.email_confirmed_at && N.cookie, 'el código correcto confirma y abre la sesión (admite espacios)', r)
  r = await N.call('GET', '/api/auth/session')
  ok(r.session?.user?.email === 'nuevo@x.test', 'la sesión queda abierta', r)
  const N2 = new Client()
  r = await N2.call('POST', '/api/auth/verify-code', { email: 'nuevo@x.test', code: m.code })
  ok(r.status === 400, 'el código es de un solo uso', r)

  const L = new Client()
  await L.call('POST', '/api/auth/signup', { email: 'lento@x.test', password: 'Clave1234', data: {} })
  const lc = mails.filter((x) => x.to === 'lento@x.test').pop().code
  for (let i = 0; i < 5; i++) await L.call('POST', '/api/auth/verify-code', { email: 'lento@x.test', code: lc === '123456' ? '654321' : '123456' })
  r = await L.call('POST', '/api/auth/verify-code', { email: 'lento@x.test', code: lc })
  ok(r.status === 400, 'tras 5 intentos fallidos el código deja de valer', r)
  r = await L.call('POST', '/api/auth/resend', { email: 'lento@x.test' })
  const lc2 = mails.filter((x) => x.to === 'lento@x.test').pop().code
  r = await L.call('POST', '/api/auth/verify-code', { email: 'lento@x.test', code: lc2 })
  ok(r.status === 200 && L.cookie, 'reenviar da un código nuevo que sí vale', r)
  r = await new Client().call('POST', '/api/auth/verify-code', { email: 'nadie@x.test', code: '123456' })
  ok(r.status === 400, 'un email sin cuenta da el mismo error (no se revela si existe)', r)
}

section('datos del centro')
await db.batch([
  db.prepare("INSERT INTO destinations VALUES ('Panglao', 'Bohol', 'Visayas', 9.55, 123.77)"),
  db.prepare("INSERT INTO centers (id, name, destination, listing_status, verification_status) VALUES ('c1', 'Azul Divers', 'Panglao', 'socio', 'verified'), ('c2', 'Otro', 'Panglao', 'socio', 'verified')"),
  db.prepare("INSERT INTO boats (id, center_id, name, capacity) VALUES ('b1', 'c1', 'Banca', 10), ('b2', 'c2', 'Otra', 8)"),
])
const owner = new Client(), A = new Client(), B = new Client(), other = new Client(), guide = new Client()
await owner.signup('owner@x.test', { full_name: 'Olga Owner', account_type: 'center' })
await other.signup('otro@x.test', { full_name: 'Otro Centro', account_type: 'center' })
await guide.signup('guia@x.test', { full_name: 'Gabi Guía' })
for (const [e, c] of [['owner@x.test', 'c1'], ['otro@x.test', 'c2']]) {
  const uid = (await db.prepare('SELECT id FROM users WHERE email = ?').bind(e).first()).id
  await db.prepare("INSERT INTO center_staff (center_id, user_id, role) VALUES (?, ?, 'owner')").bind(c, uid).run()
}
await owner.call('POST', '/api/auth/login', { email: 'owner@x.test', password: 'Clave1234' })
await other.call('POST', '/api/auth/login', { email: 'otro@x.test', password: 'Clave1234' })
await A.signup('a@x.test', { full_name: 'Ana Pérez' })
await B.signup('b@x.test', { full_name: 'Beto Buzo' })
const diverOf = async (e) => (await db.prepare('SELECT d.id FROM divers d JOIN users u ON u.id = d.user_id WHERE u.email = ?').bind(e).first()).id
const dA = await diverOf('a@x.test'), dB = await diverOf('b@x.test')
const gUid = (await db.prepare("SELECT id FROM users WHERE email = 'guia@x.test'").first()).id
await db.batch([
  db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('t1', 'c1', 'b1', ?, 3000, 4, 2, 'published')").bind(dep(70)),
  db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('t0', 'c1', 'b1', ?, 3000, 4, 2, 'completed')").bind(dep(-24 * 30)),
  db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, source) VALUES ('bk1', 't1', ?, 1, 'confirmed', 3000, 3000, 'app')").bind(dA),
  db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, source) VALUES ('bk2', 't1', ?, 1, 'confirmed', 3000, 3000, 'app')").bind(dB),
  db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, source) VALUES ('bk0', 't0', ?, 1, 'confirmed', 3000, 3000, 'app')").bind(dA),
  db.prepare("INSERT INTO center_guides (center_id, user_id) VALUES ('c1', ?)").bind(gUid),
])
const SIG = 'M10 10 L20 20 L30 40 L50 20 L60 10'
const BODY = 'Yo, la persona que firma, participo voluntariamente en actividades de buceo. Entiendo los riesgos y seguiré las normas del guía.'

section('descargo de responsabilidad firmado')
{
  let r = await A.rpc('waiver_get', { p_center: 'c1' })
  ok(r.data?.waiver === null, 'sin descargo, el centro no pide nada', r)
  r = await A.rpc('waiver_set', { p_center: 'c1', p_title: 'Descargo', p_body: BODY })
  ok(code(r) === 'FORBIDDEN', 'un buceador no puede escribir el descargo de un centro', r)
  r = await other.rpc('waiver_set', { p_center: 'c1', p_title: 'Descargo', p_body: BODY })
  ok(code(r) === 'FORBIDDEN', 'otro centro tampoco', r)
  r = await owner.rpc('waiver_set', { p_center: 'c1', p_title: 'Descargo', p_body: 'corto' })
  ok(code(r) === 'INVALID', 'un texto demasiado corto no vale', r)
  r = await owner.rpc('waiver_set', { p_center: 'c1', p_title: 'Descargo', p_body: BODY, p_required: true })
  ok(r.data?.version === 1 && r.data.changed, 'el centro guarda su descargo (versión 1)', r)
  r = await owner.rpc('waiver_set', { p_center: 'c1', p_title: 'Descargo', p_body: BODY, p_required: true })
  ok(r.data?.version === 1 && !r.data.changed, 'guardar el mismo texto no sube la versión', r)
  r = await owner.rpc('trip_waivers', { p_trip: 't1' })
  ok(r.data?.required && r.data.signed.length === 0, 'en la agenda: nadie ha firmado aún', r)
  const { paperworkReminders } = await import('../cron.js')
  // Solo le falta el descargo (esnórquel no pide médico; tiene seguro): el enlace lleva a Reservas, donde se firma
  await db.batch([db.prepare("UPDATE trips SET activity = 'snorkel' WHERE id = 't1'"), db.prepare("UPDATE divers SET insurance_provider = 'DAN' WHERE id = ?").bind(dA)])
  mails.length = 0
  await paperworkReminders(env, ORIGIN)
  const pm = mails.find((m) => m.to === 'a@x.test')
  ok(pm && /reservas/.test(pm.url || ''), 'el recordatorio de 3 días lo pide y lleva a Reservas', pm)

  r = await A.rpc('waiver_sign', { p_center: 'c1', p_version: 1, p_name: 'Ana Pérez', p_signature: '<svg onload=x>' })
  ok(code(r) === 'INVALID', 'una firma que no es un trazo se rechaza', r)
  r = await A.rpc('waiver_sign', { p_center: 'c1', p_version: 1, p_name: 'Ana Pérez', p_signature: SIG, p_booking: 'bk2' })
  ok(code(r) === 'FORBIDDEN', 'no se puede firmar con la reserva de otro', r)
  r = await A.rpc('waiver_sign', { p_center: 'c1', p_version: 1, p_name: 'Ana Pérez', p_signature: SIG, p_booking: 'bk1' })
  ok(r.data?.version === 1, 'Ana firma la versión 1', r)
  r = await A.rpc('waiver_get', { p_center: 'c1' })
  ok(r.data?.signed && r.data.mine?.full_name === 'Ana Pérez', 'Ana lo ve firmado', r)
  r = await owner.rpc('trip_waivers', { p_trip: 't1' })
  ok(r.data?.signed.length === 1 && r.data.signed[0] === dA, 'la agenda muestra quién ha firmado', r)
  r = await guide.rpc('trip_waivers', { p_trip: 't1' })
  ok(r.data?.signed?.length === 1, 'un guía del centro también lo ve', r)
  r = await B.rpc('trip_waivers', { p_trip: 't1' })
  ok(code(r) === 'FORBIDDEN', 'otro buceador de la salida no ve quién ha firmado', r)

  r = await owner.rpc('waiver_signature', { p_booking: 'bk1' })
  ok(r.data?.full_name === 'Ana Pérez' && /^[0-9a-f]{64}$/.test(r.data.text_hash) && r.data.body === BODY, 'el centro ve el documento firmado con su huella', r)
  r = await A.rpc('waiver_signature', { p_booking: 'bk1' })
  ok(r.data?.version === 1, 'Ana ve su propia firma', r)
  r = await B.rpc('waiver_signature', { p_booking: 'bk1' })
  ok(code(r) === 'FORBIDDEN', 'otro buceador no ve la firma de Ana', r)
  r = await other.rpc('waiver_signature', { p_booking: 'bk1' })
  ok(code(r) === 'FORBIDDEN', 'otro centro no ve la firma de Ana', r)

  r = await owner.rpc('waiver_set', { p_center: 'c1', p_title: 'Descargo', p_body: BODY + ' Añadido: no se bucea con resaca.', p_required: true })
  ok(r.data?.version === 2 && r.data.changed, 'cambiar el texto sube la versión', r)
  r = await A.rpc('waiver_get', { p_center: 'c1' })
  ok(r.data && !r.data.signed && r.data.mine?.version === 1, 'tras el cambio, a Ana se le pide firmar de nuevo', r)
  r = await B.rpc('waiver_sign', { p_center: 'c1', p_version: 1, p_name: 'Beto Buzo', p_signature: SIG })
  ok(code(r) === 'OUTDATED', 'no se puede firmar una versión antigua', r)
  r = await B.rpc('waiver_sign', { p_center: 'c1', p_version: 2, p_name: 'Beto Buzo', p_signature: SIG })
  ok(r.data?.version === 2, 'Beto firma la versión vigente', r)
  r = await owner.rpc('trip_waivers', { p_trip: 't1' })
  ok(r.data?.version === 2 && r.data.signed.length === 1 && r.data.signed[0] === dB, 'la agenda cuenta solo la versión vigente', r)

  const { paperworkMissing } = await import('../cron.js')
  const base = { departs_at: dep(70), activity: 'snorkel', insurance_provider: 'DAN', due: 0 }
  ok(paperworkMissing({ ...base, waiver_missing: 1 }).includes('waiver') && !paperworkMissing({ ...base, waiver_missing: 0 }).includes('waiver'), 'lo que falta incluye el descargo solo si no está firmado')

  // Al eliminar la cuenta se conservan las firmas de centros con los que buceó (c1, salida t0) y se borran las demás
  await other.rpc('waiver_set', { p_center: 'c2', p_title: 'Waiver', p_body: BODY })
  r = await A.rpc('waiver_sign', { p_center: 'c2', p_version: 1, p_name: 'Ana Pérez', p_signature: SIG })
  ok(r.data?.version === 1, 'Ana firma también el de otro centro con el que no ha buceado', r)
  const { deleteDiverWaivers } = await import('../waiver.js')
  await db.batch(await deleteDiverWaivers(db, dA))
  const left = await db.prepare('SELECT center_id FROM waiver_signatures WHERE diver_id = ?').bind(dA).all()
  ok(left.results.length === 1 && left.results[0].center_id === 'c1', 'al borrar la cuenta solo se guarda la firma del centro donde buceó', left.results)
  r = await owner.rpc('waiver_remove', { p_center: 'c1' })
  r = await owner.rpc('trip_waivers', { p_trip: 't1' })
  ok(r.data && !r.data.required, 'el centro puede dejar de pedirlo', r)
}

section('plantillas de salida')
{
  const data = { boat_id: 'b1', hour: '07:30', num_dives: 3, price_php: 5500, guides: 2, divers_per_guide: 4, kind: 'fun', activity: 'scuba', include_fees: true, sites: ['', ''], status: 'published', center_id: 'c2', departs_at: '2030-01-01' }
  let r = await owner.rpc('trip_template_save', { p_center: 'c1', p_name: '  Mañana   Balicasag ', p_data: data })
  ok(r.data?.id && !r.data.replaced, 'el centro guarda una plantilla', r)
  r = await owner.rpc('trip_templates', { p_center: 'c1' })
  const tp = r.data?.[0]
  ok(r.data?.length === 1 && tp.name === 'Mañana Balicasag' && tp.data.price_php === 5500 && tp.data.hour === '07:30', 'la lista devuelve la plantilla con sus datos', r)
  ok(tp && tp.data.status === undefined && tp.data.center_id === undefined && tp.data.departs_at === undefined, 'la plantilla no guarda estado, centro ni fecha', tp?.data)
  r = await owner.rpc('trip_template_save', { p_center: 'c1', p_name: 'Mañana Balicasag', p_data: { ...data, price_php: 6000, hour: '7h', guides: 99 } })
  ok(r.data?.replaced, 'con el mismo nombre se actualiza', r)
  r = await owner.rpc('trip_templates', { p_center: 'c1' })
  ok(r.data?.length === 1 && r.data[0].data.price_php === 6000 && r.data[0].data.hour === undefined && r.data[0].data.guides === 15, 'los valores raros se limpian (hora inválida, guías al máximo)', r.data?.[0]?.data)
  r = await owner.rpc('trip_template_save', { p_center: 'c1', p_name: 'Con barco ajeno', p_data: { ...data, boat_id: 'b2' } })
  r = await owner.rpc('trip_templates', { p_center: 'c1' })
  ok(r.data?.find((x) => x.name === 'Con barco ajeno')?.data.boat_id === undefined, 'no se guarda el barco de otro centro', r.data)
  r = await other.rpc('trip_templates', { p_center: 'c1' })
  ok(code(r) === 'FORBIDDEN', 'otro centro no ve mis plantillas', r)
  r = await A.rpc('trip_template_save', { p_center: 'c1', p_name: 'X', p_data: data })
  ok(code(r) === 'FORBIDDEN', 'un buceador no puede crear plantillas', r)
  r = await other.rpc('trip_template_delete', { p_id: tp.id })
  ok(code(r) === 'FORBIDDEN', 'otro centro no puede borrar mis plantillas', r)
  r = await owner.rpc('trip_template_save', { p_center: 'c1', p_name: '   ', p_data: data })
  ok(code(r) === 'INVALID', 'hace falta un nombre', r)
  for (let i = 0; i < 28; i++) await owner.rpc('trip_template_save', { p_center: 'c1', p_name: 'P' + i, p_data: data })
  r = await owner.rpc('trip_template_save', { p_center: 'c1', p_name: 'Una más', p_data: data })
  ok(code(r) === 'LIMIT', 'máximo 30 plantillas por centro', r)
  r = await owner.rpc('trip_template_delete', { p_id: tp.id })
  r = await owner.rpc('trip_templates', { p_center: 'c1' })
  ok(r.data?.length === 29 && !r.data.some((x) => x.id === tp.id), 'el centro borra una plantilla', r.data?.length)
}

section('grupos por guía')
{
  const g2 = new Client()
  await g2.signup('guia2@x.test', { full_name: 'Hugo Guía' })
  const g2Uid = (await db.prepare("SELECT id FROM users WHERE email = 'guia2@x.test'").first()).id
  await db.prepare("INSERT INTO center_guides (center_id, user_id) VALUES ('c1', ?)").bind(g2Uid).run()
  await db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('t9', 'c2', 'b2', ?, 3000, 4, 1, 'published')").bind(dep(70)).run()
  await db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, source) VALUES ('bk9', 't9', ?, 1, 'confirmed', 3000, 'app')").bind(dB).run()
  let r = await owner.rpc('assign_guides', { p_trip: 't1', p_users: [gUid, g2Uid] })
  ok(r.data?.assigned === 2, 'el centro asigna dos guías a la salida', r)
  r = await owner.rpc('set_trip_groups', { p_trip: 't1', p_map: { bk1: gUid, bk2: g2Uid } })
  ok(r.data?.saved === 2, 'el centro reparte a los buceadores entre los guías', r)
  r = await owner.rpc('trip_groups', { p_trip: 't1' })
  ok(r.data?.map?.bk1 === gUid && r.data.map.bk2 === g2Uid && r.data.per_guide === 4, 'el reparto se guarda', r)
  r = await guide.rpc('trip_groups', { p_trip: 't1' })
  ok(r.data?.map?.bk1 === gUid, 'un guía del centro ve el reparto', r)
  r = await A.rpc('trip_groups', { p_trip: 't1' })
  ok(code(r) === 'FORBIDDEN', 'un buceador no ve el reparto', r)
  r = await other.rpc('trip_groups', { p_trip: 't1' })
  ok(code(r) === 'FORBIDDEN', 'otro centro no ve el reparto', r)
  r = await guide.rpc('set_trip_groups', { p_trip: 't1', p_map: { bk2: gUid } })
  ok(code(r) === 'FORBIDDEN', 'un guía no puede cambiar el reparto', r)
  r = await owner.rpc('set_trip_groups', { p_trip: 't1', p_map: { bk9: gUid } })
  ok(code(r) === 'INVALID', 'no se puede meter una reserva de otra salida', r)
  const outsider = (await db.prepare("SELECT id FROM users WHERE email = 'otro@x.test'").first()).id
  r = await owner.rpc('set_trip_groups', { p_trip: 't1', p_map: { bk1: outsider } })
  ok(code(r) === 'NOT_GUIDE', 'solo guías asignados a la salida', r)
  r = await guide.rpc('guide_day', { p_day: new Date(Date.parse(dep(70)) + 8 * 36e5).toISOString().slice(0, 10) })
  const t1 = (r.data || []).find((x) => x.id === 't1')
  ok(t1?.bookings.find((b) => b.id === 'bk1')?.my_group === true && t1.bookings.find((b) => b.id === 'bk2')?.my_group === false, '«Mi día» marca los buceadores del grupo del guía', t1?.bookings)
  r = await owner.rpc('set_trip_groups', { p_trip: 't1', p_map: { bk1: null } })
  r = await owner.rpc('trip_groups', { p_trip: 't1' })
  ok(!r.data?.map?.bk1 && r.data.map.bk2 === g2Uid, 'se puede dejar a un buceador sin guía', r)
  await owner.rpc('assign_guides', { p_trip: 't1', p_users: [gUid] })
  r = await owner.rpc('trip_groups', { p_trip: 't1' })
  ok(!r.data?.map?.bk2, 'si se quita a un guía de la salida, su grupo queda sin guía', r)
}

section('día de transferencia a los centros')
{
  const admin = new Client()
  await admin.signup('admin@x.test', { full_name: 'Admin' })
  const aUid = (await db.prepare("SELECT id FROM users WHERE email = 'admin@x.test'").first()).id
  await db.prepare('INSERT INTO platform_admins (user_id) VALUES (?)').bind(aUid).run()
  await admin.call('POST', '/api/auth/login', { email: 'admin@x.test', password: 'Clave1234' })
  let r = await owner.rpc('admin_set_payout_day', { p_day: 5 })
  ok(code(r) === 'FORBIDDEN', 'un centro no puede fijar el día de transferencia', r)
  r = await admin.rpc('admin_set_payout_day', { p_day: 31 })
  ok(code(r) === 'BAD_INPUT', 'solo días del 1 al 28', r)
  r = await admin.rpc('admin_set_payout_day', { p_day: 5 })
  ok(r.data?.payout_day === 5, 'el administrador fija el día 5', r)
  r = await owner.rest({ table: 'app_config', select: 'value', filters: [['key', 'eq', 'payout_day']] })
  const row = (r.data || r.rows || [])[0]
  ok(row?.value === '5' || row?.value === 5, 'los centros lo pueden leer', r)
  r = await admin.rpc('admin_commission_vat', {})
  ok(r.data?.payout_day === 5, 'y sale en el resumen de administración', r)
}

section('cierre mensual del centro')
{
  const { monthClose } = await import('../../src/lib/accounting.js')
  const trips = [
    { status: 'completed', bookings: [
      { id: 'a', status: 'confirmed', amount_php: 3000, paid_php: 3000, commission_php: 135, commission_vat_php: 16, commission_paid_php: 151, refund_php: 0 },
      { id: 'b', status: 'confirmed', amount_php: 3000, paid_php: 3000, commission_php: 0, refund_php: 0 },            // reserva manual, todo en efectivo
      { id: 'c', status: 'cancelled_by_diver', amount_php: 3000, paid_php: 1500, commission_php: 135, commission_vat_php: 0, commission_paid_php: 135, refund_php: 0 }, // cancelación tardía
      { id: 'd', status: 'cancelled_by_diver', amount_php: 3000, paid_php: 1500, commission_php: 0, refund_php: 1500 }, // cancelación a tiempo
      { id: 'e', status: 'pending_payment', amount_php: 3000, paid_php: 0 },
      { id: 'f', status: 'confirmed', amount_php: 3000, paid_php: 1500, commission_php: 135, commission_paid_php: 135, refund_php: 0 }, // viene de otro día (traspaso)
    ] },
    { status: 'cancelled_weather', bookings: [{ id: 'g', status: 'cancelled_by_center', amount_php: 3000, paid_php: 1500, commission_php: 0, refund_php: 0, moved_php: 1500 }] },
  ]
  const pays = [
    { booking_id: 'a', amount_php: 1500, method: 'card' }, { booking_id: 'a', amount_php: 1500, method: 'cash' },
    { booking_id: 'b', amount_php: 3000, method: 'cash' }, { booking_id: 'c', amount_php: 1500, method: 'gcash' },
    { booking_id: 'd', amount_php: 1500, method: 'card' }, { booking_id: 'g', amount_php: 1500, method: 'card' },
  ]
  const m = monthClose(trips, pays)
  ok(m.lines.length === 6, 'no cuenta las reservas sin pagar', m.lines.length)
  ok(m.amount === 9000, 'facturado = reservas confirmadas de salidas que se hicieron', m.amount)
  ok(m.online === 6000 && m.cash === 4500, 'separa lo cobrado en la app y en el centro', [m.online, m.cash])
  ok(m.commission === 405 && m.vat === 16 && m.retained === 421, 'comisión e IVA de las reservas por la app', [m.commission, m.vat, m.retained])
  const by = Object.fromEntries(m.lines.map((l) => [l.b.id, l.toCentre]))
  ok(by.a === 1349 && by.b === 0 && by.c === 1365 && by.d === 0, 'a transferir por reserva (pago en la app − comisión − devuelto)', by)
  ok(by.f === 1365 && by.g === 0 && m.moved === 0, 'el traspaso a otro día pasa el dinero a la reserva nueva', [by.f, by.g, m.moved])
  ok(m.toCentre === 1349 + 1365 + 1365, 'total a transferir', m.toCentre)
}

section('reseñas reales en la web comercial')
{
  let res = await handleApi(new Request(ORIGIN + '/api/proof'), env, { waitUntil: (p) => p })
  let j = await res.json()
  ok(res.status === 200 && j.count === 0 && j.latest.length === 0, 'sin reseñas no se enseña nada', j)
  await db.prepare("INSERT INTO centers (id, name, destination, listing_status, verification_status) VALUES ('cd', 'Demo · Centro', 'Panglao', 'socio', 'verified')").run()
  await db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('td', 'cd', 'b1', ?, 3000, 4, 1, 'completed')").bind(dep(-24 * 20)).run()
  await db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, source) VALUES ('bkr2', 't0', ?, 1, 'confirmed', 3000, 'app'), ('bkr3', 't0', ?, 1, 'confirmed', 3000, 'app'), ('bkr4', 'td', ?, 1, 'confirmed', 3000, 'app')").bind(dB, dB, dB).run()
  const cols = (await db.prepare("PRAGMA table_info(center_reviews)").all()).results.map((r) => r.name)
  const ins = (id, b, c, rating, body, d) => db.prepare(`INSERT INTO center_reviews (id, booking_id, center_id, diver_id, author, rating, body${cols.includes('created_at') ? ', created_at' : ''}) VALUES (?, ?, ?, ?, ?, ?, ?${cols.includes('created_at') ? ', ?' : ''})`)
    .bind(...[id, b, c, dA, 'Ana P.', rating, body, ...(cols.includes('created_at') ? [d] : [])]).run()
  await ins('rv1', 'bk0', 'c1', 5, 'Briefing muy claro y vimos tortugas en las tres inmersiones.', '2026-11-01T00:00:00Z')
  await ins('rv2', 'bkr2', 'c1', 3, 'Bien, aunque salimos tarde del muelle por el barco.', '2026-11-02T00:00:00Z')
  res = await handleApi(new Request(ORIGIN + '/api/proof'), env, { waitUntil: (p) => p }); j = await res.json()
  ok(j.count === 2 && j.latest.length === 0, 'con menos de 3 reseñas la web no enseña ninguna', j)
  await ins('rv3', 'bkr3', 'c1', 4, 'ok', '2026-11-03T00:00:00Z')
  await ins('rv4', 'bkr4', 'cd', 1, 'Reseña de un centro de demostración que no debe salir.', '2026-11-04T00:00:00Z')
  res = await handleApi(new Request(ORIGIN + '/api/proof'), env, { waitUntil: (p) => p }); j = await res.json()
  ok(j.count === 3 && j.avg === 4, 'cuenta y media de reseñas reales (sin centros de demostración)', j)
  ok(j.latest.length === 2 && j.latest[0].body.startsWith('Bien') && j.latest.every((x) => x.centre === 'Azul Divers'), 'las últimas con comentario, buenas o no, sin las de demostración', j.latest)
  ok(/max-age=3600/.test(res.headers.get('Cache-Control') || ''), 'se guarda en caché una hora')
}

section('cambiar la reserva uno mismo')
{
  const C = new Client()
  await C.signup('c@x.test', { full_name: 'Carla Cambia' })
  const dC = await diverOf('c@x.test')
  await db.batch([
    db.prepare("INSERT INTO certifications (diver_id, agency, level) VALUES (?, 'PADI', 'advanced')").bind(dC),
    db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('ch1', 'c1', 'b1', ?, 3000, 4, 2, 'published')").bind(dep(24 * 5)),
    db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('ch2', 'c1', 'b1', ?, 4000, 4, 2, 'published')").bind(dep(24 * 6)),
    db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('ch3', 'c1', 'b1', ?, 2000, 4, 2, 'published')").bind(dep(24 * 7)),
    db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('ch4', 'c1', 'b1', ?, 3000, 4, 2, 'published')").bind(dep(10)),
    db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('chx', 'c2', 'b2', ?, 3000, 4, 2, 'published')").bind(dep(24 * 6)),
    db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, deposit_php, source, commission_php, commission_paid_php) VALUES ('cb1', 'ch1', ?, 1, 'confirmed', 3000, 1500, 1500, 'app', 135, 135)").bind(dC),
    db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, deposit_php, source) VALUES ('cb4', 'ch4', ?, 1, 'confirmed', 3000, 1500, 1500, 'app')").bind(dC),
  ])
  let r = await C.rpc('change_options', { p_booking: 'cb1' })
  const ids = (r.data?.trips || []).map((x) => x.id)
  ok(ids.includes('ch2') && ids.includes('ch3') && !ids.includes('ch1') && !ids.includes('chx') && !ids.includes('ch4'), 'ofrece otras salidas del mismo centro (no la suya, ni otro centro, ni donde ya va)', ids)
  ok(r.data?.trips.find((x) => x.id === 'ch2')?.difference_php === 2500, 'con la diferencia respecto a lo pagado', r.data?.trips)
  r = await A.rpc('change_options', { p_booking: 'cb1' })
  ok(code(r) === 'NOT_FOUND', 'nadie más puede cambiar mi reserva', r)
  r = await C.rpc('change_options', { p_booking: 'cb4' })
  ok(code(r) === 'TOO_LATE', 'con menos de 24 h ya no se puede cambiar', r)
  r = await C.rpc('change_booking', { p_booking: 'cb1', p_trip: 'chx' })
  ok(code(r) === 'OTHER_CENTER', 'no se puede pasar a otro centro', r)

  r = await C.rpc('change_options', { p_booking: 'cb1' })
  ok(r.data.trips.find((x) => x.id === 'ch2')?.covered === false && r.data.trips.find((x) => x.id === 'ch3')?.covered === true, 'dice si lo pagado cubre la señal de cada salida', r.data.trips)
  r = await C.rpc('change_booking', { p_booking: 'cb1', p_trip: 'ch2' })
  ok(code(r) === 'NEEDS_PAYMENT', 'si lo pagado no cubre la señal de la nueva, no se cambia', r)
  const still = await db.prepare("SELECT status, refund_choice FROM bookings WHERE id = 'cb1'").first()
  const stray = await db.prepare("SELECT count(*) AS n FROM bookings WHERE trip_id = 'ch2'").first()
  ok(still.status === 'confirmed' && still.refund_choice === null && stray.n === 0, 'y la reserva original sigue como estaba, sin reservas a medias', [still, stray])

  r = await C.rpc('change_booking', { p_booking: 'cb1', p_trip: 'ch3' })
  ok(r.data?.moved_php === 1500 && r.data.refund_php === 0 && r.data.due_php === 500, 'pasa lo pagado a la salida nueva y queda el resto', r.data)
  const nb = r.data?.booking
  ok(nb?.status === 'confirmed' && nb.paid_php === 1500 && nb.rebooked_from === 'cb1', 'la reserva nueva queda confirmada con lo pagado', nb)
  const old = await db.prepare('SELECT status, refund_choice, rebooked_to, moved_php, refund_php, commission_php FROM bookings WHERE id = ?').bind('cb1').first()
  ok(old.status === 'cancelled_by_diver' && old.refund_choice === 'rebooked' && old.rebooked_to === nb?.id && old.moved_php === 1500 && old.commission_php === 0, 'la vieja queda cancelada sin comisión y apunta a la nueva', old)
  r = await C.rpc('change_booking', { p_booking: 'cb1', p_trip: 'ch2' })
  ok(code(r) === 'BAD_STATE', 'una reserva ya cambiada no se cambia otra vez', r)

  // A una más barata: se devuelve la diferencia
  await db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('ch5', 'c1', 'b1', ?, 1000, 4, 2, 'published')").bind(dep(24 * 8)).run()
  await db.prepare("UPDATE bookings SET paid_php = 2000 WHERE id = ?").bind(nb.id).run()
  r = await C.rpc('change_booking', { p_booking: nb.id, p_trip: 'ch5' })
  ok(r.data?.moved_php === 1000 && r.data.refund_php === 1000 && r.data.due_php === 0, 'si la nueva cuesta menos, se devuelve la diferencia', r.data)
  r = await C.rpc('change_options', { p_booking: r.data.booking.id, p_seats: 9 })
  ok(code(r) === 'BAD_SEATS', 'de 1 a 6 plazas', r)
}

section('acceso con Apple (preparado, sin activar)')
{
  let res = await handleApi(new Request(ORIGIN + '/api/auth/providers'), env, { waitUntil: (p) => p })
  let j = await res.json()
  ok(j.apple === false, 'sin las variables APPLE_* el botón no sale', j)
  res = await handleApi(new Request(ORIGIN + '/api/auth/oauth/apple'), env, { waitUntil: (p) => p })
  ok(res.status === 302 && /error_description=/.test(res.headers.get('Location') || ''), 'y la ruta responde «no configurado»', res.headers.get('Location'))

  // Con una clave de prueba: el Worker firma el client_secret (ES256) y valida state, nonce, aud y emisor del id_token
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64')
  const env2 = { ...env, APPLE_CLIENT_ID: 'com.divingslot.web', APPLE_TEAM_ID: 'TEAM123456', APPLE_KEY_ID: 'KEY1234567', APPLE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\n' + der.match(/.{1,64}/g).join('\n') + '\n-----END PRIVATE KEY-----' }
  const api = (req) => handleApi(req, env2, { waitUntil: (p) => p })
  j = await (await api(new Request(ORIGIN + '/api/auth/providers'))).json()
  ok(j.apple === true, 'con las variables, el botón sale', j)
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  async function startAndCallback({ sub, email, name, tamper } = {}) {
    const r1 = await api(new Request(ORIGIN + '/api/auth/oauth/apple?redirect=' + encodeURIComponent(ORIGIN + '/app/#/salida/t1')))
    const loc = new URL(r1.headers.get('Location'))
    const ck = r1.headers.get('Set-Cookie').split(';')[0]
    const state = loc.searchParams.get('state'), nonce = loc.searchParams.get('nonce')
    let secretOk = null
    const realFetch = globalThis.fetch
    globalThis.fetch = async (u, o) => {
      if (String(u) !== 'https://appleid.apple.com/auth/token') return realFetch(u, o)
      const cs = new URLSearchParams(o.body).get('client_secret').split('.')
      const head = JSON.parse(Buffer.from(cs[0], 'base64url')), body = JSON.parse(Buffer.from(cs[1], 'base64url'))
      secretOk = head.alg === 'ES256' && head.kid === 'KEY1234567' && body.iss === 'TEAM123456' && body.sub === 'com.divingslot.web' &&
        await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, Buffer.from(cs[2], 'base64url'), new TextEncoder().encode(cs[0] + '.' + cs[1]))
      const idt = b64u({ alg: 'RS256' }) + '.' + b64u({ iss: 'https://appleid.apple.com', aud: 'com.divingslot.web', sub, email, email_verified: 'true', nonce: tamper === 'nonce' ? 'otro' : nonce, exp: Math.floor(Date.now() / 1000) + 600 }) + '.x'
      return new Response(JSON.stringify({ id_token: idt }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    const form = new URLSearchParams({ state: tamper === 'state' ? 'falso' : state, code: 'c0de', user: JSON.stringify({ name: { firstName: name, lastName: 'Apple' } }) })
    const r2 = await api(new Request(ORIGIN + '/api/auth/callback/apple', { method: 'POST', body: form, redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://appleid.apple.com', Cookie: ck, 'CF-Connecting-IP': '10.9.9.9' } }))
    globalThis.fetch = realFetch
    return { r2, secretOk }
  }
  let { r2, secretOk } = await startAndCallback({ sub: 'apple-001', email: 'x1@privaterelay.appleid.com', name: 'Lola' })
  ok(r2.status === 303 && r2.headers.get('Location') === ORIGIN + '/app/#/salida/t1' && /__Host-ds_session=[^;]+/.test(r2.headers.get('Set-Cookie') || ''), 'crea la cuenta, abre la sesión y vuelve a la reserva', [r2.status, r2.headers.get('Location')])
  ok(secretOk === true, 'el client_secret va firmado con la clave de Apple (ES256)', secretOk)
  const nu = await db.prepare("SELECT u.provider, u.email_confirmed_at, d.full_name FROM users u JOIN divers d ON d.user_id = u.id WHERE u.email = 'x1@privaterelay.appleid.com'").first()
  ok(nu?.provider === 'apple' && nu.email_confirmed_at && nu.full_name === 'Lola Apple', 'cuenta de buceador con el nombre de Apple y el email confirmado', nu)
  ;({ r2 } = await startAndCallback({ sub: 'apple-001', email: 'x1@privaterelay.appleid.com', name: 'Otra' }))
  const n = await db.prepare("SELECT count(*) AS n FROM users WHERE email = 'x1@privaterelay.appleid.com'").first()
  ok(r2.status === 303 && n.n === 1, 'la segunda vez entra en la misma cuenta', n)
  ;({ r2 } = await startAndCallback({ sub: 'apple-002', email: 'a@x.test', name: 'Ana' }))
  const linked = await db.prepare("SELECT a.user_id = u.id AS same FROM apple_identities a JOIN users u ON u.email = 'a@x.test' WHERE a.sub = 'apple-002'").first()
  ok(r2.status === 303 && linked?.same === 1, 'con el email de una cuenta que ya existe, se enlaza a ella', linked)
  ;({ r2 } = await startAndCallback({ sub: 'apple-003', email: 'z@x.test', name: 'Z', tamper: 'state' }))
  ok(/error_description=/.test(r2.headers.get('Location') || ''), 'un state que no coincide no entra', r2.headers.get('Location'))
  ;({ r2 } = await startAndCallback({ sub: 'apple-003', email: 'z@x.test', name: 'Z', tamper: 'nonce' }))
  ok(/error_description=/.test(r2.headers.get('Location') || '') && !(await db.prepare("SELECT 1 AS x FROM users WHERE email = 'z@x.test'").first()), 'un nonce que no coincide tampoco', r2.headers.get('Location'))
}

console.log(`\n${passes} bien, ${fails} mal`)
process.exit(fails ? 1 : 0)
