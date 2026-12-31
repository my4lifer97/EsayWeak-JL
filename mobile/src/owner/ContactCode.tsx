import { useState } from 'react'
import type { AxiosError } from 'axios'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { toAsciiDigits } from '../lib/digits'
import { t } from '../lib/i18n'
import { B, Err, Input, ltr, T, useColors, V } from '../kit/ui'
import { tr } from '../strings'

// One mailbox or phone, however it was typed: the last nine digits are a whole Israeli number.
// Only decides what to show; the server has the last word (OwnerContactService).
const same = (kind: 'phone' | 'email', v: string | null | undefined) =>
  kind === 'email' ? (v ?? '').trim().toLowerCase() : toAsciiDigits(v ?? '').replace(/\D/g, '').slice(-9)

// Under an alert's phone or email field: when it is a new one, sends it a code and takes the code
// back. The form can be saved after that. `known` are the contacts that need no code.
export default function ContactCode({ lang, kind, value, known }: { lang: string; kind: 'phone' | 'email'; value: string | null | undefined; known: (string | null | undefined)[] }) {
  const C = useColors()
  const contact = (value ?? '').trim(), id = same(kind, contact)
  // What was done for which contact, so editing the field starts over and typing it back doesn't.
  const [confirmed, setConfirmed] = useState<string[]>([])
  const [sent, setSent] = useState<{ id: string; channel: string | null } | null>(null)
  const [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const complete = kind === 'email' ? /^\S+@\S+\.\S+$/.test(contact) : id.length >= 8
  if (!complete || known.some((k) => same(kind, k) === id)) return null
  if (confirmed.includes(id)) return <T role="status" c="a-mu font-semibold" ink={C.ac} s={{ marginTop: 10 }}>✓ {t(lang, 'contactConfirmed')}</T>

  const waiting = sent?.id === id
  const [before, after = ''] = t(lang, waiting ? (sent.channel === 'whatsapp' ? 'contactSentWhatsApp' : 'contactSent') : 'contactConfirmHint').split('{contact}')
  async function run(work: () => Promise<void>) {
    setBusy(true); setError('')
    try { await work() } catch (err) { setError((kind === 'phone' && (err as AxiosError).response?.status === 503 ? tr(lang, 'noPhoneCodes') : apiError(err)) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  const send = () => run(async () => {
    const { data } = await api.post<{ channel: string | null }>('/admin/contact-codes', { [kind]: contact })
    setCode(''); setSent({ id, channel: data.channel })
  })
  const check = (typed: string) => run(async () => {
    try { await api.post('/admin/contact-codes/verify', { [kind]: contact, code: typed }) } catch (err) { setCode(''); throw err }
    setConfirmed((c) => [...c, id]); setSent(null)
  })
  return (
    <V c="gap-2.5 mt-3">
      <T c="a-mu">{before}{ltr(contact)}{after}</T>
      {/* Six digits are checked at once; Enter must not save the form around it. */}
      {waiting && <Input kind="code" autoFocus label={t(lang, 'enterOtp')} placeholder="••••••" value={code} editable={!busy} onSubmitEditing={() => {}}
        onChange={(typed) => { const v = toAsciiDigits(typed).replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6 && v !== code) void check(v) }} />}
      <Err>{error}</Err>
      <B c={`a-btn ${waiting ? 'link' : 'soft'}`} disabled={busy} onPress={() => void send()}>{t(lang, waiting ? 'authResendCode' : 'sendCode')}</B>
    </V>
  )
}
