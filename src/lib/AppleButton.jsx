import { useEffect, useState } from 'react'
import { supabase, siteUrl, errMsg } from './supabase'
import { t } from './i18n'

// «Continuar con Apple» (worker/apple.js). Solo con el backend de Cloudflare y cuando el Worker tiene las variables APPLE_*.
// Las normas de Apple piden su botón oficial con su logotipo: al activarlo, poner aquí el recurso de Apple
// (developer.apple.com/design/resources) en vez de este botón de solo texto.
export default function AppleButton({ label }) {
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { supabase.auth.providers?.().then((p) => setOn(!!p?.apple)) }, [])
  if (!on) return null
  async function go() {
    setBusy(true); setError('')
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'apple', options: { redirectTo: siteUrl() } })
    if (error) { setBusy(false); setError(errMsg(error)) }
  }
  return (
    <>
      <div style={{ height: 8 }} />
      <button type="button" className="btn block apple-btn" disabled={busy} onClick={go}>{busy ? t('Un momento…') : t(label || 'Continuar con Apple')}</button>
      {error && <div className="msg err" role="alert">{error}</div>}
    </>
  )
}
