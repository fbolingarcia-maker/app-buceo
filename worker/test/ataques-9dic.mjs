// Ataques contra lo nuevo del 9 dic 2026 (sin red): node --no-warnings worker/test/ataques-9dic.mjs
// Código de confirmación, descargo, plantillas, grupos, cambio de reserva, acceso con Apple, /api/proof, tablas internas.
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


// ── Datos: dos centros, buceadores, un guía y salidas ──
await db.batch([
  db.prepare("INSERT INTO destinations VALUES ('Panglao', 'Bohol', 'Visayas', 9.55, 123.77)"),
  db.prepare("INSERT INTO centers (id, name, destination, listing_status, verification_status) VALUES ('c1', 'Azul Divers', 'Panglao', 'socio', 'verified'), ('c2', 'Otro', 'Panglao', 'socio', 'verified')"),
  db.prepare("INSERT INTO boats (id, center_id, name, capacity) VALUES ('b1', 'c1', 'Banca', 10), ('b2', 'c2', 'Otra', 8)"),
])
const owner = new Client(), other = new Client(), A = new Client(), B = new Client(), guide = new Client(), guide2 = new Client()
await owner.signup('owner@x.test', { full_name: 'Olga', account_type: 'center' })
await other.signup('otro@x.test', { full_name: 'Otro', account_type: 'center' })
await A.signup('a@x.test', { full_name: 'Ana Pérez' })
await B.signup('b@x.test', { full_name: 'Beto' })
await guide.signup('g@x.test', { full_name: 'Gabi' })
await guide2.signup('g2@x.test', { full_name: 'Hugo' })
const uid = async (e) => (await db.prepare('SELECT id FROM users WHERE email = ?').bind(e).first()).id
const did = async (e) => (await db.prepare('SELECT d.id FROM divers d JOIN users u ON u.id = d.user_id WHERE u.email = ?').bind(e).first()).id
for (const [e, c] of [['owner@x.test', 'c1'], ['otro@x.test', 'c2']]) await db.prepare("INSERT INTO center_staff (center_id, user_id, role) VALUES (?, ?, 'owner')").bind(c, await uid(e)).run()
await owner.call('POST', '/api/auth/login', { email: 'owner@x.test', password: 'Clave1234' })
await other.call('POST', '/api/auth/login', { email: 'otro@x.test', password: 'Clave1234' })
const dA = await did('a@x.test'), dB = await did('b@x.test'), gU = await uid('g@x.test'), g2U = await uid('g2@x.test')
await db.batch([
  db.prepare("INSERT INTO certifications (diver_id, agency, level) VALUES (?, 'PADI', 'open_water'), (?, 'PADI', 'advanced')").bind(dA, dB),
  db.prepare("INSERT INTO center_guides (center_id, user_id) VALUES ('c1', ?), ('c2', ?)").bind(gU, g2U),
  db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('t1', 'c1', 'b1', ?, 3000, 4, 2, 'published')").bind(dep(24 * 5)),
  db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('t2', 'c1', 'b1', ?, 3000, 4, 2, 'published')").bind(dep(24 * 6)),
  db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status, min_level) VALUES ('t3', 'c1', 'b1', ?, 3000, 4, 2, 'published', 'advanced')").bind(dep(24 * 7)),
  db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('t4', 'c1', 'b1', ?, 3000, 4, 2, 'published')").bind(dep(24 * 8)),
  db.prepare("INSERT INTO trips (id, center_id, boat_id, departs_at, price_php, divers_per_guide, guides, status) VALUES ('tx', 'c2', 'b2', ?, 3000, 4, 1, 'published')").bind(dep(24 * 5)),
  db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, deposit_php, source) VALUES ('ba1', 't1', ?, 1, 'confirmed', 3000, 1500, 1500, 'app')").bind(dA),
  db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, deposit_php, source) VALUES ('bb1', 't1', ?, 1, 'confirmed', 3000, 1500, 1500, 'app')").bind(dB),
  db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, deposit_php, source) VALUES ('bx', 'tx', ?, 1, 'confirmed', 3000, 1500, 1500, 'app')").bind(dB),
  db.prepare("INSERT INTO payments (id, booking_id, kind, method, amount_php, status, paid_at) VALUES ('px', 'bx', 'deposit', 'card', 1500, 'paid', ?)").bind(new Date().toISOString()),
])

section('código del email: fuerza bruta y caducidad')
{
  const V = new Client()
  await V.call('POST', '/api/auth/signup', { email: 'v@x.test', password: 'Clave1234', data: { full_name: 'Vic' } })
  const m = mails.filter((x) => x.to === 'v@x.test').pop()
  const X = new Client()
  let r, limited = false
  for (let i = 0; i < 12; i++) { r = await X.call('POST', '/api/auth/verify-code', { email: 'v@x.test', code: String(100000 + i) }); if (r.status === 429) { limited = true; break } }
  ok(limited, 'más de 10 intentos por email en 15 min: bloqueado (429)', r)
  r = await new Client().call('POST', '/api/auth/verify-code', { email: 'v@x.test', code: m.code })
  ok(r.status !== 200, 'tras el bloqueo, ni el código bueno abre sesión', r.status)
  // Código de otra cuenta: el hash va ligado al usuario
  const W = new Client()
  await W.call('POST', '/api/auth/signup', { email: 'w@x.test', password: 'Clave1234', data: {} })
  const mw = mails.filter((x) => x.to === 'w@x.test').pop()
  r = await new Client().call('POST', '/api/auth/verify-code', { email: 'a@x.test', code: mw.code })
  ok(r.status === 400, 'el código de una cuenta no vale para otra', r)
  // Confirmar con el enlace anula el código
  await W.raw('GET', new URL(mw.url).pathname + new URL(mw.url).search)
  r = await new Client().call('POST', '/api/auth/verify-code', { email: 'w@x.test', code: mw.code })
  ok(r.status === 400, 'confirmado con el enlace, el código ya no abre sesión', r)
  r = await new Client().call('POST', '/api/auth/verify-code', { email: "a@x.test' OR 1=1 --", code: "1' OR '1'='1" })
  ok(r.status === 400, 'inyección SQL en email y código: rechazada', r)
}

section('descargo: permisos e inyección')
{
  const BODY = 'Texto de prueba suficientemente largo para el descargo de responsabilidad del centro de buceo, más de ochenta caracteres.'
  let r = await guide.rpc('waiver_set', { p_center: 'c1', p_title: 'X', p_body: BODY })
  ok(code(r) === 'FORBIDDEN', 'un guía no puede cambiar el descargo', r)
  r = await owner.rpc('waiver_set', { p_center: 'c1', p_title: '<img src=x onerror=alert(1)>', p_body: BODY + '<script>alert(1)</script>' })
  ok(r.data?.version === 1, 'el texto se guarda tal cual (la app lo muestra como texto, nunca como HTML)', r)
  r = await other.rpc('waiver_remove', { p_center: 'c1' })
  ok(code(r) === 'FORBIDDEN', 'otro centro no puede quitarlo', r)
  for (const [sig, why] of [['M0 0"/><script>alert(1)</script>', 'HTML en la firma'], ['M' + '1 '.repeat(30000), 'firma enorme'], ['javascript:alert(1)', 'URL en la firma']]) {
    r = await A.rpc('waiver_sign', { p_center: 'c1', p_version: 1, p_name: 'Ana Pérez', p_signature: sig })
    ok(code(r) === 'INVALID', 'rechaza ' + why, r)
  }
  r = await A.rpc('waiver_sign', { p_center: 'c2', p_version: 1, p_name: 'Ana Pérez', p_signature: 'M1 1 L20 20 L30 40 L40 10' })
  ok(code(r) === 'NOT_FOUND', 'no se firma un descargo que no existe', r)
  r = await new Client().rpc('waiver_sign', { p_center: 'c1', p_version: 1, p_name: 'Anon', p_signature: 'M1 1 L20 20 L30 40 L40 10' })
  ok(r.status >= 400, 'sin sesión no se firma', r.status)
  r = await A.rpc('waiver_sign', { p_center: 'c1', p_version: 1, p_name: 'Ana Pérez', p_signature: 'M1 1 L20 20 L30 40 L40 10', p_booking: 'bx' })
  ok(code(r) === 'FORBIDDEN', 'no se puede atar la firma a la reserva de otro', r)
  r = await guide2.rpc('trip_waivers', { p_trip: 't1' })
  ok(code(r) === 'FORBIDDEN', 'el guía de otro centro no ve quién ha firmado', r)
  r = await guide2.rpc('waiver_signature', { p_booking: 'ba1' })
  ok(code(r) === 'FORBIDDEN', 'ni la firma de un buceador de otro centro', r)
}

section('tablas internas fuera de la API genérica')
{
  for (const tbl of ['confirm_codes', 'center_waivers', 'waiver_signatures', 'trip_templates', 'booking_guides', 'apple_identities', 'users', 'sessions']) {
    const r = await A.rest({ table: tbl, select: '*' })
    ok(r.status >= 400 || r.error, 'no se lee ' + tbl + ' por /api/rest', r)
  }
  // Pagos de otro centro: aunque se pidan sus ids, la API solo da los propios
  const r = await owner.rest({ table: 'payments', select: '*', filters: [['booking_id', 'in', ['bx']]] })
  ok(!r.error && (r.data || []).length === 0, 'un centro no ve los pagos de otro (Contabilidad)', r)
}

section('plantillas y grupos: datos raros')
{
  let r = await owner.rpc('trip_template_save', { p_center: 'c2', p_name: 'Robo', p_data: {} })
  ok(code(r) === 'FORBIDDEN', 'no se guardan plantillas en otro centro', r)
  r = await owner.rpc('trip_template_save', { p_center: 'c1', p_name: 'X'.repeat(5000), p_data: { __proto__: { admin: true }, constructor: 'x', hour: '25:99<script>', course_name: 'C'.repeat(9999), sites: Array(500).fill('s'), price_php: -5, guides: 1e9 } })
  const t = (await owner.rpc('trip_templates', { p_center: 'c1' })).data?.[0]
  ok(t && t.name.length === 60 && t.data.course_name.length === 80 && t.data.sites.length === 5 && t.data.price_php === 1 && t.data.guides === 15 && t.data.admin === undefined && t.data.constructor === Object,
    'nombres y datos se recortan y limpian (sin claves extrañas)', t)
  await owner.rpc('assign_guides', { p_trip: 't1', p_users: [gU] })
  r = await owner.rpc('set_trip_groups', { p_trip: 't1', p_map: JSON.parse('{"__proto__": "' + gU + '"}') })
  ok(code(r) === 'INVALID', '__proto__ como reserva: rechazado', r)
  r = await owner.rpc('set_trip_groups', { p_trip: 't1', p_map: { ba1: g2U } })
  ok(code(r) === 'NOT_GUIDE', 'no se asigna un guía de otro centro', r)
  r = await owner.rpc('set_trip_groups', { p_trip: 't1', p_map: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => ['bk' + i, null])) })
  ok(code(r) === 'INVALID', 'un mapa enorme de reservas inventadas se rechaza', r)
  r = await other.rpc('trip_groups', { p_trip: 't1' })
  ok(code(r) === 'FORBIDDEN', 'otro centro no ve los grupos', r)
}

section('cambiar la reserva: abusos')
{
  // Bono: 3 salidas en 10 días, −20 % desde la 3.ª. Ana tiene t1 y t2; cambiar t2 → t4 no puede contar la t2 como otra salida
  await db.prepare("INSERT INTO center_packs (center_id, name, trips, discount_pct, valid_days) VALUES ('c1', 'Semana', 3, 20, 10)").run()
  await db.prepare("INSERT INTO bookings (id, trip_id, diver_id, seats, status, amount_php, paid_php, deposit_php, source) VALUES ('ba2', 't2', ?, 1, 'confirmed', 3000, 3000, 1500, 'app')").bind(dA).run()
  let r = await A.rpc('change_booking', { p_booking: 'ba2', p_trip: 't4' })
  ok(r.data?.booking?.discount_php === 0 && r.data.booking.amount_php === 3000, 'cambiar de día no regala el descuento del bono', r.data?.booking)
  r = await A.rpc('change_booking', { p_booking: 'ba2', p_trip: 't2' })
  ok(code(r) === 'BAD_STATE', 'una reserva cancelada no se cambia', r)
  r = await A.rpc('change_booking', { p_booking: 'ba1', p_trip: 't3' })
  ok(code(r) === 'LEVEL', 'no se cambia a una salida de más nivel', r)
  const still = await db.prepare("SELECT status, refund_choice FROM bookings WHERE id = 'ba1'").first()
  ok(still.status === 'confirmed' && still.refund_choice === null, 'y la reserva original queda intacta', still)
  // Dos cambios a la vez (doble clic): solo uno
  const rs = await Promise.all([B.rpc('change_booking', { p_booking: 'bb1', p_trip: 't2' }), B.rpc('change_booking', { p_booking: 'bb1', p_trip: 't4' })])
  const n = (await db.prepare("SELECT count(*) AS n FROM bookings WHERE diver_id = ? AND trip_id IN ('t2', 't4')").bind(dB).first()).n
  ok(rs.filter((x) => x.data?.booking).length === 1 && n === 1, 'con dos cambios a la vez solo se crea una reserva', rs.map((x) => x.error?.message || 'ok'))
  r = await A.rpc('change_options', { p_booking: 'bx' })
  ok(code(r) === 'NOT_FOUND', 'no se ven opciones de la reserva de otro', r)
}

section('acceso con Apple: rutas y redirecciones')
{
  let res = await handleApi(new Request(ORIGIN + '/api/auth/callback/applex', { method: 'POST', headers: { Origin: 'https://appleid.apple.com' }, body: 'x=1' }), env, { waitUntil: (p) => p })
  ok(res.status === 403, 'la excepción de origen es solo para la ruta exacta de Apple', res.status)
  res = await handleApi(new Request(ORIGIN + '/api/auth/callback/apple', { method: 'POST', headers: { Origin: 'https://evil.test', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'state=x&code=y' }), env, { waitUntil: (p) => p })
  ok(res.status === 302 && /error_description/.test(res.headers.get('Location') || '') && !/session/.test(res.headers.get('Set-Cookie') || ''), 'sin configurar, la vuelta de Apple no abre sesión', res.headers.get('Location'))
  const { appleCallback } = await import('../apple.js')
  const env2 = { ...env, APPLE_CLIENT_ID: 'x', APPLE_TEAM_ID: 'x', APPLE_KEY_ID: 'x', APPLE_PRIVATE_KEY: 'x' }
  res = await appleCallback(new Request(ORIGIN + '/api/auth/callback/apple', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'state=x&code=y' }), env2, {})
  ok(/error_description/.test(res.headers.get('Location') || ''), 'sin la cookie firmada no se acepta ningún state', res.headers.get('Location'))
  res = await handleApi(new Request(ORIGIN + '/api/auth/oauth/apple?redirect=https://evil.test/app/'), { ...env, ...env2 }, { waitUntil: (p) => p })
  const st = decodeURIComponent((res.headers.get('Set-Cookie') || '').split('=')[1].split(';')[0]).split('.')[0]
  const back = JSON.parse(Buffer.from(st, 'base64url')).r
  ok(back === ORIGIN + '/app/#/login', 'una vuelta a otro dominio se cambia por la app (sin redirección abierta)', back)
}

section('reseñas públicas de la web')
{
  await db.prepare("INSERT INTO center_reviews (id, booking_id, center_id, diver_id, author, rating, body) VALUES ('r1', 'ba1', 'c1', ?, 'Ana P.', 5, ?)").bind(dA, '<script>alert(1)</script>' + 'x'.repeat(500)).run()
  await db.prepare("INSERT INTO center_reviews (id, booking_id, center_id, diver_id, author, rating, body) VALUES ('r2', 'bb1', 'c1', ?, 'Beto', 4, 'Muy bien organizado todo, repetiremos seguro.')").bind(dB).run()
  await db.prepare("INSERT INTO center_reviews (id, booking_id, center_id, diver_id, author, rating, body) VALUES ('r3', 'bx', 'c2', ?, 'Beto', 3, 'Correcto, nada más que contar del día.')").bind(dB).run()
  const res = await handleApi(new Request(ORIGIN + '/api/proof'), env, { waitUntil: (p) => p })
  const j = await res.json()
  const keys = [...new Set(j.latest.flatMap((x) => Object.keys(x)))].sort().join(',')
  ok(keys === 'author,body,centre,created_at,destination,rating', 'solo nombre corto, centro, nota, fecha y comentario (sin ids ni emails)', keys)
  ok(j.latest.every((x) => x.body.length <= 280), 'comentarios recortados a 280 caracteres', j.latest.map((x) => x.body.length))
}

console.log(`\n${passes} bien, ${fails} mal`)
process.exit(fails ? 1 : 0)
