// Acceso con Apple («Sign in with Apple»), preparado y desactivado hasta que haya cuenta de Apple Developer
// (análisis de usabilidad del 9 dic 2026, mejora 26). Mismo comportamiento que el acceso con Google (google.js).
//
//   GET  /api/auth/oauth/apple?redirect=…  → Apple (state y nonce en una cookie firmada de 10 min)
//   POST /api/auth/callback/apple           → Apple vuelve con un formulario (response_mode=form_post): crea o enlaza
//                                              la cuenta, abre la sesión y vuelve a la app
//   GET  /api/auth/providers                → { google, apple }: qué botones enseña la pantalla de entrar
//
// Para activarlo (Apple Developer, 99 USD/año): crear un App ID con «Sign in with Apple», un Services ID (será
// APPLE_CLIENT_ID) con el dominio divingslot.com y la vuelta https://divingslot.com/api/auth/callback/apple, y una clave
// (.p8). En el Worker: variables APPLE_CLIENT_ID, APPLE_TEAM_ID y APPLE_KEY_ID; secreto APPLE_PRIVATE_KEY (el .p8 entero).
// Sin las cuatro, el botón no sale y las rutas responden «no configurado».
//
// Diferencias con Google:
// - Apple vuelve con un POST desde appleid.apple.com: la cookie del state es SameSite=None (si no, el navegador no la manda)
//   y esta ruta va antes de la comprobación de origen (index.js); el state firmado + la cookie hacen de protección CSRF.
// - El nombre solo llega la primera vez (campo «user» del formulario). El email puede ser un relay privado de Apple
//   (…@privaterelay.appleid.com): se trata como cualquier email verificado.
// - El id de Apple se guarda en apple_identities (tabla propia, se crea sola: así no hace falta tocar users en D1).
import { nowIso, uuid, first, run, parseCookies } from './lib/util.js'
import { randomToken, hmacHex, b64url, safeEqual } from './lib/crypto.js'

const COOKIE = '__Host-ds_apple'
const enc = new TextEncoder()
const cookie = (v, maxAge) => `${COOKIE}=${v ? encodeURIComponent(v) : ''}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=${v ? maxAge : 0}`
const callbackUrl = (origin) => origin + '/api/auth/callback/apple'

export function appleConfigured(env) {
  return !!(env.APPLE_CLIENT_ID && env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY && env.AUTH_SECRET)
}

function backTo(origin, to) {
  try {
    const u = new URL(to || '', origin)
    if (u.origin === origin && u.pathname.startsWith('/app/')) return u.toString()
  } catch (e) { /* inválida */ }
  return origin + '/app/#/login'
}
const failTo = (origin, msg) => new Response(null, { status: 302, headers: {
  Location: origin + '/app/?error_description=' + encodeURIComponent(msg) + '#/login', 'Set-Cookie': cookie('', 0), 'Cache-Control': 'no-store' } })
const fromB64url = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const jwtPayload = (jwt) => { try { return JSON.parse(new TextDecoder().decode(fromB64url(String(jwt).split('.')[1]))) } catch (e) { return null } }

let ready = false
export async function ensureApple(db) {
  if (ready) return
  await db.prepare(`CREATE TABLE IF NOT EXISTS apple_identities (sub TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`).run()
  ready = true
}

// client_secret: JWT ES256 firmado con la clave .p8 (Apple lo pide en vez de un secreto fijo; vale 5 minutos)
export async function appleClientSecret(env, now = Date.now()) {
  const pem = String(env.APPLE_PRIVATE_KEY).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const key = await crypto.subtle.importKey('pkcs8', fromB64url(pem.replace(/\+/g, '-').replace(/\//g, '_')), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const iat = Math.floor(now / 1000)
  const head = b64url(enc.encode(JSON.stringify({ alg: 'ES256', kid: env.APPLE_KEY_ID })))
  const body = b64url(enc.encode(JSON.stringify({ iss: env.APPLE_TEAM_ID, iat, exp: iat + 300, aud: 'https://appleid.apple.com', sub: env.APPLE_CLIENT_ID })))
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body))
  return head + '.' + body + '.' + b64url(sig)
}

export async function appleStart(req, env) {
  const url = new URL(req.url)
  if (!appleConfigured(env)) return failTo(url.origin, 'El acceso con Apple no está configurado')
  const state = randomToken(24), nonce = randomToken(24)
  const payload = b64url(enc.encode(JSON.stringify({ s: state, n: nonce, r: backTo(url.origin, url.searchParams.get('redirect')), e: Date.now() + 600e3 })))
  const sig = await hmacHex(env.AUTH_SECRET, 'apple:' + payload)
  const q = new URLSearchParams({ client_id: env.APPLE_CLIENT_ID, redirect_uri: callbackUrl(url.origin), response_type: 'code',
    response_mode: 'form_post', scope: 'name email', state, nonce })
  return new Response(null, { status: 302, headers: { Location: 'https://appleid.apple.com/auth/authorize?' + q, 'Set-Cookie': cookie(payload + '.' + sig, 600), 'Cache-Control': 'no-store' } })
}

// newSession, createDiver y notify vienen de auth.js (como en google.js, para no crear un import circular)
export async function appleCallback(req, env, { newSession, createDiver, notify }, fetcher = fetch) {
  const url = new URL(req.url)
  const origin = url.origin
  if (!appleConfigured(env)) return failTo(origin, 'El acceso con Apple no está configurado')
  const form = await req.formData().catch(() => null)
  if (!form) return failTo(origin, 'No hemos podido entrar con Apple. Vuelve a intentarlo')
  if (form.get('error')) return failTo(origin, form.get('error') === 'user_cancelled_authorize' ? 'Has cancelado el acceso con Apple' : 'Apple no ha permitido el acceso')
  const raw = parseCookies(req)[COOKIE] || ''
  const [payload, sig] = raw.split('.')
  if (!payload || !sig || !safeEqual(sig, await hmacHex(env.AUTH_SECRET, 'apple:' + payload))) return failTo(origin, 'La sesión con Apple ha caducado. Vuelve a intentarlo')
  let st
  try { st = JSON.parse(new TextDecoder().decode(fromB64url(payload))) } catch (e) { st = null }
  if (!st || st.e < Date.now() || !safeEqual(String(form.get('state') || ''), st.s)) return failTo(origin, 'La sesión con Apple ha caducado. Vuelve a intentarlo')
  // Código → id_token (directo a Apple por TLS, como con Google: se comprueban sus datos)
  let tok
  try {
    const r = await fetcher('https://appleid.apple.com/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({
      client_id: env.APPLE_CLIENT_ID, client_secret: await appleClientSecret(env), code: String(form.get('code') || ''), grant_type: 'authorization_code', redirect_uri: callbackUrl(origin) }) })
    tok = await r.json()
    if (!r.ok) throw new Error(tok?.error || 'token ' + r.status)
  } catch (e) { console.error('apple token', e.message); return failTo(origin, 'No hemos podido entrar con Apple. Vuelve a intentarlo') }
  const p = jwtPayload(tok.id_token)
  if (!p || p.iss !== 'https://appleid.apple.com' || p.aud !== env.APPLE_CLIENT_ID || !p.sub || (p.exp || 0) * 1000 < Date.now() - 60e3 || p.nonce !== st.n)
    return failTo(origin, 'No hemos podido entrar con Apple. Vuelve a intentarlo')
  const email = String(p.email || '').trim().toLowerCase()
  if (!email || (p.email_verified !== true && p.email_verified !== 'true')) return failTo(origin, 'Tu cuenta de Apple no tiene un email verificado')
  let name = null
  try { const u = JSON.parse(form.get('user') || 'null'); name = [u?.name?.firstName, u?.name?.lastName].filter(Boolean).join(' ').trim().slice(0, 120) || null } catch (e) { /* sin nombre */ }

  await ensureApple(env.DB)
  const link = await first(env.DB, 'SELECT user_id FROM apple_identities WHERE sub = ?', p.sub)
  let u = link && await first(env.DB, 'SELECT * FROM users WHERE id = ?', link.user_id)
  if (!u) {
    const existing = await first(env.DB, 'SELECT * FROM users WHERE email = ?', email)
    if (existing) {
      // Enlazar con la cuenta que ya existe (si no estaba confirmada, su contraseña deja de valer: Apple confirma el email)
      await env.DB.batch([
        env.DB.prepare('INSERT OR REPLACE INTO apple_identities (sub, user_id) VALUES (?, ?)').bind(p.sub, existing.id),
        env.DB.prepare(`UPDATE users SET email_confirmed_at = coalesce(email_confirmed_at, ?),
          password_hash = CASE WHEN email_confirmed_at IS NULL THEN NULL ELSE password_hash END WHERE id = ?`).bind(nowIso(), existing.id),
      ])
      u = await first(env.DB, 'SELECT * FROM users WHERE id = ?', existing.id)
    } else {
      const meta = { full_name: name, name, email_verified: true, private_email: p.is_private_email === true || p.is_private_email === 'true' }
      u = { id: uuid(), email }
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users (id, email, password_hash, email_confirmed_at, user_metadata, provider) VALUES (?, ?, NULL, ?, ?, 'apple')").bind(u.id, email, nowIso(), JSON.stringify(meta)),
        env.DB.prepare('INSERT INTO apple_identities (sub, user_id) VALUES (?, ?)').bind(p.sub, u.id),
      ])
      await createDiver(env, u, { ...meta, account_type: 'diver' }, { provider: 'apple' })
      await notify(env, u, { full_name: name || email.split('@')[0], account_type: 'diver', provider: 'apple' })
      u = await first(env.DB, 'SELECT * FROM users WHERE id = ?', u.id)
    }
  }
  await run(env.DB, 'UPDATE users SET last_sign_in_at = ? WHERE id = ?', nowIso(), u.id)
  const session = await newSession(env, req, u.id)
  // 303: el navegador vuelve a la app con un GET
  const h = new Headers({ Location: backTo(origin, st.r), 'Cache-Control': 'no-store' })
  h.append('Set-Cookie', session)
  h.append('Set-Cookie', cookie('', 0))
  return new Response(null, { status: 303, headers: h })
}
