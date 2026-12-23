import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { toAsciiDigits } from '../../lib/digits'
import { ConsentCheckbox } from '../../components/LegalConsent'
import { typeLabel, type BusinessType } from '../customer/data'
import Icon, { type IconName } from '../icons'
import { tr, type AnyKey } from '../strings'
import { Area, Field, Head, LangPill, useAppLang } from '../ui'
import { rememberSide } from '../util'

type Failure = { response?: { status?: number; data?: { error?: string; emailNotVerified?: boolean; accountDisabled?: boolean } } }
const failure = (err: unknown) => (err as Failure).response
const code6 = (v: string) => toAsciiDigits(v).replace(/\D/g, '').slice(0, 6)

function Shell({ back, icon, title, sub, onSubmit, children }: { back: string | (() => void); icon: IconName; title: AnyKey; sub?: string; onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  const { lang, setLang } = useAppLang('owner')
  return (
    <div className="a-screen">
      <Head lang={lang} back={back} right={<LangPill value={lang} onChange={setLang} />} />
      <form onSubmit={onSubmit} className="flex flex-col gap-3.5 px-5 pt-2">
        <span className="w-[60px] h-[60px] rounded-[21px] flex items-center justify-center" style={{ background: 'var(--hero)', color: '#f6f1ea' }}><Icon n={icon} s={30} /></span>
        <h1 className="mt-1 mb-0 text-[28px] font-bold leading-tight">{tr(lang, title)}</h1>
        {sub && <p className="m-0 mb-1 text-base leading-snug text-muted">{sub}</p>}
        {children}
      </form>
    </div>
  )
}

function CodeField({ lang, value, onChange }: { lang: string; value: string; onChange: (v: string) => void }) {
  return <input type="text" dir="ltr" inputMode="numeric" autoComplete="one-time-code" required aria-label={tr(lang, 'enterOtp')} className="a-input code" value={value} onChange={(e) => onChange(code6(e.target.value))} />
}

// The website's owner sign-in: email or username and password, a mailed code for an address that
// isn't confirmed yet, then a new password when the current one is temporary.
export function OwnerLogin() {
  const { login, verifyEmail, resendVerification, isAuthenticated, user } = useAuth()
  const { lang } = useAppLang('owner')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState(() => (params.get('disabled') ? tr(lang, 'authAccountDisabled') : ''))
  const [busy, setBusy] = useState(false)

  if (isAuthenticated) return <Navigate to={user?.mustChangePassword ? '/admin/set-password' : '/admin/dashboard'} replace />

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      if (code !== null) await verifyEmail(email, code)
      else await login(email, password)
      rememberSide('owner')
    } catch (err) {
      const r = failure(err)
      if (code !== null) setError(tr(lang, 'authInvalidCode'))
      else if (r?.status === 403 && r.data?.emailNotVerified) {
        const sent = await resendVerification(email).catch(() => null)
        setCode(sent?.devCode ?? '')
      } else if (r?.status === 403 && r.data?.accountDisabled) setError(tr(lang, 'authAccountDisabled'))
      else if (r?.status === 429) setError(r.data?.error ?? tr(lang, 'authTooManyAttempts'))
      else setError(tr(lang, r ? 'authInvalidCredentials' : 'loadFail'))
    } finally { setBusy(false) }
  }

  if (code !== null) return (
    <Shell back={() => setCode(null)} icon="mail" title="enterOtp" sub={email} onSubmit={submit}>
      <CodeField lang={lang} value={code} onChange={setCode} />
      {error && <p role="alert" className="a-err">{error}</p>}
      <button type="submit" className="a-btn lg" disabled={busy || code.length < 6}>{tr(lang, 'verifyCode')}</button>
    </Shell>
  )
  return (
    <Shell back="/" icon="shop" title="homeSignIn" sub={tr(lang, 'authSignInSubtitle')} onSubmit={submit}>
      <Field label={tr(lang, 'authEmailOrUsername')} dir="ltr" autoCapitalize="none" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label={tr(lang, 'authPassword')} dir="ltr" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <p role="alert" className="a-err">{error}</p>}
      <button type="submit" className="a-btn lg" disabled={busy}>{busy ? '…' : tr(lang, 'authLogIn')}</button>
      <button type="button" className="a-btn link" onClick={() => navigate('/admin/forgot-password')}>{tr(lang, 'authForgotPassword')}</button>
      <div className="a-card flex flex-col gap-2.5">
        <b className="font-semibold">{tr(lang, 'authNoAccount')}</b><span className="a-mu">{tr(lang, 'reqIntro')}</span>
        <button type="button" className="a-btn soft" onClick={() => navigate('/request-business-account')}>{tr(lang, 'reqTitle')}</button>
      </div>
    </Shell>
  )
}

const ENGLISH = /^[A-Za-z][A-Za-z '-]*$/

// The website's account request, asked in three short steps instead of one long form.
export function RequestAccount() {
  const { lang } = useAppLang('owner')
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [v, setV] = useState({ first: '', family: '', email: '', code: '', phone: '', business: '', typeId: '', about: '', needs: '' })
  const [sentTo, setSentTo] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { data: types } = useQuery<BusinessType[]>({ queryKey: ['business-types'], queryFn: () => api.get('/business-types').then((r) => r.data) })
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => { setV({ ...v, [k]: e.target.value }); setError('') } })

  async function sendCode() {
    setBusy(true); setError('')
    try {
      const { data } = await api.post<{ devCode?: string }>('/business-owner-requests/send-email-code', { email: v.email })
      setSentTo(v.email); setV({ ...v, code: data.devCode ?? '' })
    } catch (err) {
      const r = failure(err)
      setError(r?.status === 429 ? tr(lang, 'reqWaitForCode') : r?.data?.error ?? tr(lang, 'reqSendCodeFailed'))
    } finally { setBusy(false) }
  }

  // What is still wrong on this step, in the order it is asked.
  function problem(): AnyKey | null {
    if (step === 1) {
      const digits = v.phone.replace(/\D/g, '').length
      if (!ENGLISH.test(v.first.trim()) || !ENGLISH.test(v.family.trim())) return 'reqNamesEnglish'
      if (!v.email || sentTo !== v.email) return 'reqVerifyEmailFirst'
      if (v.code.length !== 6) return 'reqEnterCode'
      if (digits < 7 || digits > 15) return 'reqPhoneInvalid'
    }
    if (step === 2 && !v.typeId) return 'reqChooseType'
    if (step === 3 && !agreed) return 'consentRequired'
    return null
  }

  async function next(e: FormEvent) {
    e.preventDefault()
    const p = problem()
    if (p) { setError(tr(lang, p)); return }
    setError('')
    if (step < 3) { setStep(step + 1); window.scrollTo(0, 0); return }
    setBusy(true)
    try {
      await api.post('/business-owner-requests', {
        businessName: v.business, ownerFirstName: v.first.trim(), ownerFamilyName: v.family.trim(), email: v.email, phone: v.phone, businessTypeId: v.typeId,
        businessDescription: v.about || null, systemNeeds: v.needs || null, code: v.code, acceptedTerms: agreed,
      })
      setStep(4)
    } catch (err) {
      const r = failure(err)
      setError(r?.status === 409 ? tr(lang, 'reqAlreadyPending') : r?.data?.error ?? tr(lang, 'reqSubmitFailed'))
    } finally { setBusy(false) }
  }

  if (step === 4) return (
    <Shell back="/" icon="check" title="reqSubmittedTitle" sub={tr(lang, 'reqSubmittedBody')} onSubmit={(e) => { e.preventDefault(); navigate('/admin/login', { replace: true }) }}>
      <button type="submit" className="a-btn lg">{tr(lang, 'authSignIn')}</button>
    </Shell>
  )
  return (
    <div className="a-screen">
      <Head lang={lang} back={step > 1 ? () => { setStep(step - 1); setError('') } : '/admin/login'} title={tr(lang, step === 1 ? 'reqOwner' : step === 2 ? 'reqBusiness' : 'reqTitle')} right={<bdi dir="ltr" className="a-mu">{step} / 3</bdi>} />
      <div className="flex gap-1.5 px-4 pb-4" role="img" aria-label={tr(lang, 'step').replace('{a}', String(step)).replace('{b}', '3')}>{[1, 2, 3].map((n) => <span key={n} className="flex-1 h-[5px] rounded-full" style={{ background: n <= step ? 'var(--accent)' : 'var(--up)' }} />)}</div>
      <form className="a-body" style={{ gap: 14 }} onSubmit={next}>
        {step === 1 && <>
          <div className="flex gap-2.5">
            <div className="flex-1 min-w-0"><Field label={tr(lang, 'reqFirstName')} required dir="ltr" autoComplete="given-name" {...bind('first')} /></div>
            <div className="flex-1 min-w-0"><Field label={tr(lang, 'reqFamilyName')} required dir="ltr" autoComplete="family-name" {...bind('family')} /></div>
          </div>
          <p className="a-mu px-1 m-0">{tr(lang, 'reqEnglishNamesHint')}</p>
          <Field label={tr(lang, 'reqEmail')} type="email" dir="ltr" required autoComplete="email" {...bind('email')} />
          <button type="button" className="a-btn soft" disabled={busy || !/\S+@\S+\.\S+/.test(v.email)} onClick={() => void sendCode()}>{tr(lang, sentTo && sentTo === v.email ? 'reqResend' : 'reqSendCode')}</button>
          {sentTo && sentTo === v.email && <><CodeField lang={lang} value={v.code} onChange={(code) => setV({ ...v, code })} /><p className="a-mu px-1 m-0">{tr(lang, 'reqCheckSpam')}</p></>}
          <Field label={tr(lang, 'reqPhone')} type="tel" dir="ltr" required autoComplete="tel" {...bind('phone')} />
        </>}
        {step === 2 && <>
          <Field label={tr(lang, 'reqBusinessName')} required {...bind('business')} />
          <label className="block"><span className="a-label">{tr(lang, 'category')}</span>
            <select className="a-input" required {...bind('typeId')}><option value="">{tr(lang, 'authBusinessType')}</option>{types?.map((x) => <option key={x.id} value={x.id}>{typeLabel(types, x.key, lang)}</option>)}</select></label>
          <Area label={tr(lang, 'reqDescription')} {...bind('about')} />
        </>}
        {step === 3 && <>
          <Area label={tr(lang, 'reqSystemNeeds')} {...bind('needs')} />
          <div className="a-card"><ConsentCheckbox lang={lang} checked={agreed} onChange={(on) => { setAgreed(on); setError('') }} /></div>
        </>}
        {error && <p role="alert" className="a-err">{error}</p>}
        <button type="submit" className="a-btn lg" disabled={busy}>{busy ? '…' : tr(lang, step < 3 ? 'cont' : 'reqSubmit')}</button>
      </form>
    </div>
  )
}
