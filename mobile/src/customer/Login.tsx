import { useEffect, useState } from 'react'
import { Redirect, type Href } from 'expo-router'
import { apiError } from '../lib/apiError'
import { useCustomerAuth } from '../lib/customerAuth'
import { toAsciiDigits } from '../lib/digits'
import { B, Err, Field, Form, Head, Icon, Input, LangPill, Screen, Submit, T, useAppLang, useEnv, useGo, useQ, V } from '../kit/ui'
import { Consent } from '../Start'
import { tr } from '../strings'
import { rememberSide } from '../util'

// Customer sign-in: phone, then the 6-digit code; a new customer adds their name on the code step.
export default function Login() {
  const { requestOtp, verifyOtp, isAuthenticated } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const go = useGo(), q = useQ(), { focused } = useEnv()
  // Only a path inside the app, as on the website's sign-in.
  const next = q.next && /^\/(?![/\\])/.test(q.next) ? q.next : '/account/home'
  const business = q.business || (q.next ? next.split(/[/?#]/)[1] : undefined)
  const [phone, setPhone] = useState(''), [code, setCode] = useState(''), [first, setFirst] = useState(''), [family, setFamily] = useState('')
  const [sent, setSent] = useState<{ isNew: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  if (isAuthenticated && !busy) return focused ? <Redirect href={next as Href} /> : null

  async function sendCode() {
    setBusy(true); setError('')
    try {
      const r = await requestOtp(phone, business)
      setCode(r.devOtp ?? ''); setWait(30)
      setSent({ isNew: r.isNewCustomer, text: r.channel === 'whatsapp' ? tr(lang, 'otpSentWhatsApp').replace('{business}', r.businessName ?? '') : tr(lang, 'codeSent') })
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status
      setError(apiError(err) ?? tr(lang, status === 429 ? 'otpRateLimitError' : 'otpSendFailed'))
    } finally { setBusy(false) }
  }
  async function verify() {
    setBusy(true); setError('')
    try {
      await verifyOtp(phone, code, sent?.isNew ? first : undefined, sent?.isNew ? family : undefined)
      rememberSide('customer')
      go(next, true)
    } catch (err) { setError(apiError(err) ?? tr(lang, 'invalidOtp')); setBusy(false) }
  }
  // A new code only after a while: the last one may still be on its way.
  const [wait, setWait] = useState(0)
  useEffect(() => { if (wait > 0) { const timer = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(timer) } }, [wait])
  const changePhone = () => { setSent(null); setCode(''); setError('') }
  return (
    <Screen head={<Head lang={lang} back={sent ? changePhone : '/'} right={<LangPill value={lang} onChange={setLang} />} />}>
      <Form lang={lang} onSubmit={() => void (sent ? verify() : sendCode())}>
        <V c="gap-3.5 px-5 pt-6">
          <V c="a-ring logo mb-2"><Icon n={sent ? 'lock' : 'phone'} s={40} /></V>
          <T role="heading" c="text-center mt-1 text-[34px] font-bold leading-tight">{tr(lang, sent ? 'enterOtp' : 'loginTitle')}</T>
          <T c="text-center mb-4 text-[17px] leading-snug text-muted">{sent ? sent.text : tr(lang, 'enterPhone')}</T>
          {sent ? (
            <>
              <Input kind="code" required autoFocus label={tr(lang, 'enterOtp')} value={code} onChange={(v) => setCode(toAsciiDigits(v).replace(/\D/g, '').slice(0, 6))} />
              {sent.isNew && (
                <V c="gap-3 pt-2">
                  <T c="a-mu">{tr(lang, 'newHere')}</T>
                  <Field label={tr(lang, 'fullName')} value={first} required autoComplete="given-name" onChange={setFirst} />
                  <Field label={tr(lang, 'familyName')} value={family} required autoComplete="family-name" onChange={setFamily} />
                </V>
              )}
            </>
          ) : <Field label={tr(lang, 'phoneNumber')} kind="tel" ltr autoComplete="tel" required autoFocus value={phone} onChange={setPhone} placeholder="050 000 0000" />}
          <Err>{error}</Err>
          <Submit disabled={busy || (sent ? code.length < 6 || (sent.isNew && (!first.trim() || !family.trim())) : !phone.trim())}>{busy ? '…' : tr(lang, sent ? 'verifyCode' : 'sendCode')}</Submit>
          {sent ? (
            <>
              <B c="a-btn soft" disabled={busy || wait > 0} onPress={() => void sendCode()}>{wait > 0 ? tr(lang, 'codeAgainIn').replace('{n}', String(wait)) : tr(lang, 'codeAgain')}</B>
              <B c="a-btn link" disabled={busy} onPress={changePhone}>{tr(lang, 'changePhone')}</B>
            </>
          ) : <T c="a-mu text-center"><Consent lang={lang} /></T>}
        </V>
      </Form>
    </Screen>
  )
}
