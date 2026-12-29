import { useState } from 'react'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { toAsciiDigits } from '../../lib/digits'
import { t } from '../../lib/i18n'

// One mailbox or phone, however it was typed: the last nine digits are a whole Israeli number.
// Only decides what to show; the server has the last word (OwnerContactService).
const same = (kind: 'phone' | 'email', v: string | null | undefined) =>
  kind === 'email' ? (v ?? '').trim().toLowerCase() : toAsciiDigits(v ?? '').replace(/\D/g, '').slice(-9)

// Under an alert's phone or email field: when it is a new one, sends it a code and takes the code
// back. The form can be saved after that. `known` are the contacts that need no code.
export default function ContactCode({ lang, kind, value, known, app }: {
  lang: string; kind: 'phone' | 'email'; value: string | null | undefined; known: (string | null | undefined)[]; app?: boolean
}) {
  const contact = (value ?? '').trim()
  const id = same(kind, contact)
  // What was done for which contact, so editing the field starts over and typing it back doesn't.
  const [confirmed, setConfirmed] = useState<string[]>([])
  const [sent, setSent] = useState<{ id: string; channel: string | null } | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const complete = kind === 'email' ? /^\S+@\S+\.\S+$/.test(contact) : id.length >= 8
  if (!complete || known.some((k) => same(kind, k) === id)) return null

  const small = app ? 'a-mu m-0' : 'text-muted text-xs'
  if (confirmed.includes(id)) return <p role="status" className={`${small} font-semibold`} style={app ? { color: 'var(--ac)', marginTop: 10 } : undefined}>✓ {t(lang, 'contactConfirmed')}</p>

  const button = app ? 'a-btn soft' : 'px-4 py-2 rounded-lg border border-coral text-coral text-sm font-semibold hover:bg-cream disabled:opacity-50'
  const waiting = sent?.id === id
  const [before, after = ''] = t(lang, waiting ? (sent.channel === 'whatsapp' ? 'contactSentWhatsApp' : 'contactSent') : 'contactConfirmHint').split('{contact}')

  async function call(run: () => Promise<void>) {
    setBusy(true); setError('')
    try { await run() } catch (err) { setError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  const send = () => call(async () => {
    const { data } = await api.post<{ channel: string | null }>('/admin/contact-codes', { [kind]: contact })
    setCode(''); setSent({ id, channel: data.channel })
  })
  const check = (typed: string) => call(async () => {
    try { await api.post('/admin/contact-codes/verify', { [kind]: contact, code: typed }) } catch (err) { setCode(''); throw err }
    setConfirmed((c) => [...c, id]); setSent(null)
  })

  return (
    <div className="flex flex-col gap-2.5 mt-3">
      <p className={small}>{before}<bdi dir="ltr" className="font-semibold">{contact}</bdi>{after}</p>
      {waiting && (
        // Six digits are checked at once; Enter must not save the form around it.
        <input type="text" dir="ltr" inputMode="numeric" autoComplete="one-time-code" autoFocus aria-label={t(lang, 'enterOtp')} placeholder="••••••"
          value={code} readOnly={busy} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }}
          onChange={(e) => { const v = toAsciiDigits(e.target.value).replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6 && v !== code) void check(v) }}
          className={app ? 'a-input code' : 'w-full bg-cream border border-line rounded-lg px-3 py-2.5 text-ink text-center text-lg tracking-[0.4em] focus:outline-none focus:ring-2 focus:ring-coral'} />
      )}
      {error && <p role="alert" className={app ? 'a-err m-0' : 'text-red-600 text-xs'}>{error}</p>}
      <button type="button" className={waiting && app ? 'a-btn link' : button} disabled={busy} onClick={() => void send()}>{t(lang, waiting ? 'authResendCode' : 'sendCode')}</button>
    </div>
  )
}
