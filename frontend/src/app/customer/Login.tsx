import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { apiError } from '../../lib/apiError'
import { useCustomerAuth } from '../../lib/customerAuth'
import { toAsciiDigits } from '../../lib/digits'
import Icon from '../icons'
import { tr } from '../strings'
import { Field, Head, LangPill, useAppLang } from '../ui'
import { rememberSide } from '../util'
import { Consent } from '../Start'

// Customer sign-in: phone, then the 6-digit code; a new customer adds their name on the code step.
export default function Login() {
  const { requestOtp, verifyOtp, isAuthenticated } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // Only a path inside the app, as on the website's sign-in.
  const wanted = params.get('next')
  const next = wanted && /^\/(?![/\\])/.test(wanted) ? wanted : '/account/home'
  const business = params.get('business') || (wanted ? next.split(/[/?#]/)[1] : undefined)

  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [first, setFirst] = useState('')
  const [family, setFamily] = useState('')
  const [sent, setSent] = useState<{ isNew: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (isAuthenticated) return <Navigate to={next} replace />

  async function sendCode(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const r = await requestOtp(phone, business)
      setCode(r.devOtp ?? '')
      setSent({ isNew: r.isNewCustomer, text: r.channel === 'whatsapp' ? tr(lang, 'otpSentWhatsApp').replace('{business}', r.businessName ?? '') : tr(lang, 'codeSent') })
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status
      setError(apiError(err) ?? tr(lang, status === 429 ? 'otpRateLimitError' : 'otpSendFailed'))
    } finally { setBusy(false) }
  }

  async function verify(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      await verifyOtp(phone, code, sent?.isNew ? first : undefined, sent?.isNew ? family : undefined)
      rememberSide('customer')
      navigate(next, { replace: true })
    } catch (err) {
      setError(apiError(err) ?? tr(lang, 'invalidOtp'))
    } finally { setBusy(false) }
  }

  const changePhone = () => { setSent(null); setCode(''); setError('') }
  return (
    <div className="a-screen">
      <Head lang={lang} back={sent ? changePhone : '/'} right={<LangPill value={lang} onChange={setLang} />} />
      <form onSubmit={sent ? verify : sendCode} className="flex flex-col gap-3.5 px-5 pt-2">
        <span className="w-[60px] h-[60px] rounded-[21px] flex items-center justify-center" style={{ background: 'var(--hero)', color: '#f6f1ea' }}><Icon n={sent ? 'lock' : 'phone'} s={30} /></span>
        <h1 className="mt-1 mb-0 text-[28px] font-bold leading-tight">{tr(lang, sent ? 'enterOtp' : 'loginTitle')}</h1>
        <p className="m-0 mb-1 text-base leading-snug text-muted">{sent ? sent.text : tr(lang, 'enterPhone')}</p>
        {sent ? (
          <>
            <input type="text" dir="ltr" inputMode="numeric" autoComplete="one-time-code" required autoFocus aria-label={tr(lang, 'enterOtp')} className="a-input code"
              value={code} onChange={(e) => setCode(toAsciiDigits(e.target.value).replace(/\D/g, '').slice(0, 6))} />
            {sent.isNew && (
              <div className="a-card flex flex-col gap-3">
                <span className="a-mu">{tr(lang, 'newHere')}</span>
                <Field label={tr(lang, 'fullName')} value={first} required autoComplete="given-name" onChange={(e) => setFirst(e.target.value)} />
                <Field label={tr(lang, 'familyName')} value={family} required autoComplete="family-name" onChange={(e) => setFamily(e.target.value)} />
              </div>
            )}
          </>
        ) : (
          <Field label={tr(lang, 'phoneNumber')} type="tel" dir="ltr" autoComplete="tel" required autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="050 000 0000" />
        )}
        {error && <p role="alert" className="a-err">{error}</p>}
        <button type="submit" className="a-btn lg" disabled={busy || (sent ? code.length < 6 || (sent.isNew && (!first.trim() || !family.trim())) : !phone.trim())}>
          {busy ? '…' : tr(lang, sent ? 'verifyCode' : 'sendCode')}
        </button>
        {sent ? <button type="button" className="a-btn link" onClick={changePhone}>{tr(lang, 'changePhone')}</button>
          : <p className="a-mu text-center"><Consent lang={lang} /></p>}
      </form>
    </div>
  )
}
