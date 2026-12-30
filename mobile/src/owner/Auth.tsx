import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Redirect, type Href } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { toAsciiDigits } from '../lib/digits'
import { t, type TKey } from '../lib/i18n'
import { Area, B, Body, Err, Field, Form, Grid, Head, Icon, Input, LangPill, ltr, Screen, Submit, T, Tick, useAppLang, useColors, useEnv, useGo, useStartOver, V, type IconName } from '../kit/ui'
import { Select } from '../kit/pickers'
import { typeLabel, type BusinessType } from '../customer/data'
import { Consent } from '../Start'
import { tr, type AnyKey } from '../strings'
import { rememberSide } from '../util'

type Failure = { response?: { status?: number; data?: { error?: string; emailNotVerified?: boolean; accountDisabled?: boolean; currentPasswordIncorrect?: boolean; samePassword?: boolean } } }
const failure = (err: unknown) => (err as Failure).response
const code6 = (v: string) => toAsciiDigits(v).replace(/\D/g, '').slice(0, 6)

function Shell({ back, icon = 'shop', title, sub, onSubmit, children }: { back?: string | (() => void); icon?: IconName; title: AnyKey; sub?: string; onSubmit: () => void; children: ReactNode }) {
  const { lang, setLang } = useAppLang('owner')
  return (
    <Screen head={<Head lang={lang} back={back} right={<LangPill value={lang} onChange={setLang} />} />}>
      <Form lang={lang} onSubmit={onSubmit}>
        <V c="gap-3.5 px-5 pt-6">
          <V c="a-ring logo mb-2"><Icon n={icon} s={40} /></V>
          <T role="heading" c="text-center mt-1 text-[34px] font-bold leading-tight">{tr(lang, title)}</T>
          {!!sub && <T c="text-center mb-4 text-[17px] leading-snug text-muted">{sub}</T>}
          {children}
        </V>
      </Form>
    </Screen>
  )
}
const CodeField = ({ lang, value, onChange }: { lang: string; value: string; onChange: (v: string) => void }) => <Input kind="code" required label={tr(lang, 'enterOtp')} value={value} onChange={(v) => onChange(code6(v))} />
const Password = ({ label, value, onChange, fresh }: { label: string; value: string; onChange: (v: string) => void; fresh?: boolean }) => (
  <Field label={label} kind="password" ltr required autoComplete={fresh ? 'new-password' : 'current-password'} textContentType={fresh ? 'newPassword' : 'password'} value={value} onChange={onChange} />
)

// The website's owner sign-in: email or username and password, a mailed code for an address that
// isn't confirmed yet, then a new password when the current one is temporary.
export function OwnerLogin() {
  const { login, verifyEmail, resendVerification, isAuthenticated, user, disabled } = useAuth()
  const { lang } = useAppLang('owner')
  const go = useGo(), { focused } = useEnv()
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState(() => (disabled ? tr(lang, 'authAccountDisabled') : '')), [busy, setBusy] = useState(false)
  if (isAuthenticated) return focused ? <Redirect href={(user?.mustChangePassword ? '/admin/set-password' : '/admin/dashboard') as Href} /> : null

  async function submit() {
    if (busy) return
    setBusy(true); setError('')
    try {
      if (code !== null) await verifyEmail(email.trim(), code)
      else await login(email.trim(), password)
      rememberSide('owner')
    } catch (err) {
      const r = failure(err)
      if (code !== null) setError(tr(lang, 'authInvalidCode'))
      else if (r?.status === 403 && r.data?.emailNotVerified) {
        const sent = await resendVerification(email.trim()).catch(() => null)
        setCode(sent?.devCode ?? '')
      } else if (r?.status === 403 && r.data?.accountDisabled) setError(tr(lang, 'authAccountDisabled'))
      else if (r?.status === 429) setError(r.data?.error ?? tr(lang, 'authTooManyAttempts'))
      else setError(tr(lang, r ? 'authInvalidCredentials' : 'loadFail'))
    } finally { setBusy(false) }
  }
  if (code !== null) return (
    <Shell back={() => setCode(null)} icon="lock" title="enterOtp" sub={ltr(email.trim())} onSubmit={() => void submit()}>
      <CodeField lang={lang} value={code} onChange={setCode} />
      <Err>{error}</Err>
      <Submit disabled={busy || code.length < 6}>{tr(lang, 'verifyCode')}</Submit>
    </Shell>
  )
  return (
    <Shell back="/" title="homeSignIn" sub={tr(lang, 'authSignInSubtitle')} onSubmit={() => void submit()}>
      <Field label={tr(lang, 'authEmailOrUsername')} ltr keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" required value={email} onChange={setEmail} />
      <Password label={tr(lang, 'authPassword')} value={password} onChange={setPassword} />
      <Err>{error}</Err>
      <Submit disabled={busy}>{busy ? '…' : tr(lang, 'authLogIn')}</Submit>
      <B c="a-btn link" onPress={() => go('/admin/forgot-password')}>{tr(lang, 'authForgotPassword')}</B>
      <V c="a-card gap-2.5 mt-4">
        <T c="font-semibold">{tr(lang, 'authNoAccount')}</T><T c="a-mu">{tr(lang, 'reqIntro')}</T>
        <B c="a-btn soft" onPress={() => go('/request-business-account')}>{tr(lang, 'reqTitle')}</B>
      </V>
    </Shell>
  )
}

export function ForgotPassword() {
  const { forgotPassword, resetPassword } = useAuth()
  const { lang } = useAppLang('owner')
  const over = useStartOver()
  const [sent, setSent] = useState(false), [email, setEmail] = useState(''), [code, setCode] = useState('')
  const [fresh, setFresh] = useState(''), [again, setAgain] = useState('')
  const [error, setError] = useState<TKey | ''>(''), [busy, setBusy] = useState(false)
  async function send() {
    setError(''); setBusy(true)
    try {
      const { devCode } = await forgotPassword(email.trim())
      setCode(devCode ?? ''); setSent(true)
    } catch (err) { setError(failure(err)?.status === 429 ? 'authWaitForCode' : sent ? 'authResendFailed' : 'authSendResetFailed') } finally { setBusy(false) }
  }
  async function reset() {
    setError('')
    if (fresh !== again) { setError('authPasswordsMismatch'); return }
    setBusy(true)
    try { await resetPassword(email.trim(), code, fresh); rememberSide('owner'); over('/admin/dashboard') } catch { setError('authInvalidCode'); setBusy(false) }
  }
  return (
    <Shell back={sent ? () => { setSent(false); setError('') } : '/admin/login'} icon="lock" title="authResetTitle" onSubmit={() => void (sent ? reset() : send())}
      sub={sent ? t(lang, 'authResetCodeSent').replace('{email}', ltr(email.trim())) : t(lang, 'authEnterAccountEmail')}>
      {sent ? (
        <>
          <CodeField lang={lang} value={code} onChange={setCode} />
          <Password fresh label={t(lang, 'authNewPassword')} value={fresh} onChange={setFresh} />
          <Password fresh label={t(lang, 'authConfirmNewPassword')} value={again} onChange={setAgain} />
        </>
      ) : <Field label={t(lang, 'authEmail')} kind="email" ltr required autoFocus autoComplete="email" value={email} onChange={setEmail} />}
      <Err>{error && t(lang, error)}</Err>
      <Submit disabled={busy || (sent && code.length < 6)}>{busy ? '…' : t(lang, sent ? 'authResetPassword' : 'authSendResetCode')}</Submit>
      {sent && <B c="a-btn link" disabled={busy} onPress={() => void send()}>{t(lang, 'authResendCode')}</B>}
    </Shell>
  )
}

// The first sign-in with a temporary password.
export function SetPassword() {
  const { changePassword, logout } = useAuth()
  const { lang } = useAppLang('owner')
  const over = useStartOver()
  const [now, setNow] = useState(''), [fresh, setFresh] = useState(''), [again, setAgain] = useState('')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  async function submit() {
    const wrong: TKey | null = fresh.length < 6 ? 'authPasswordTooShort' : fresh !== again ? 'authPasswordsMismatch' : fresh === now ? 'authSamePassword' : null
    setError(wrong ? t(lang, wrong) : '')
    if (wrong) return
    setBusy(true)
    try { await changePassword(now, fresh); over('/admin/dashboard') } catch (err) {
      const r = failure(err)
      setError(r?.data?.currentPasswordIncorrect ? t(lang, 'authTempPasswordWrong') : r?.data?.samePassword ? t(lang, 'authSamePassword') : r?.status === 429 ? r.data?.error ?? t(lang, 'authTooManyAttempts') : t(lang, 'authSetPasswordFailed'))
      setBusy(false)
    }
  }
  return (
    <Shell icon="lock" title="authSetPasswordTitle" sub={t(lang, 'authSetPasswordIntro')} onSubmit={() => void submit()}>
      <Password label={t(lang, 'authTempPassword')} value={now} onChange={setNow} />
      <Password fresh label={t(lang, 'authNewPassword')} value={fresh} onChange={setFresh} />
      <Password fresh label={t(lang, 'authConfirmNewPassword')} value={again} onChange={setAgain} />
      <Err>{error}</Err>
      <Submit disabled={busy}>{busy ? '…' : t(lang, 'authSetPasswordContinue')}</Submit>
      <B c="a-btn link" onPress={() => { rememberSide(null); over('/admin/login', logout) }}>{t(lang, 'signOut')}</B>
    </Shell>
  )
}

const ENGLISH = /^[A-Za-z][A-Za-z '-]*$/

// The website's account request, asked in three short steps instead of one long form.
export function RequestAccount() {
  const { lang } = useAppLang('owner')
  const go = useGo(), C = useColors()
  const [step, setStep] = useState(1)
  const [v, setV] = useState({ first: '', family: '', email: '', code: '', phone: '', business: '', typeId: '', about: '', needs: '' })
  const [sentTo, setSentTo] = useState(''), [agreed, setAgreed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const { data: types } = useQuery<BusinessType[]>({ queryKey: ['business-types'], queryFn: () => api.get('/business-types').then((r) => r.data) })
  const bind = (k: keyof typeof v) => ({ value: v[k], onChange: (x: string) => { setV((now) => ({ ...now, [k]: x })); setError('') } })
  const email = v.email.trim(), waiting = !!sentTo && sentTo === email

  async function sendCode() {
    setBusy(true); setError('')
    try {
      const { data } = await api.post<{ devCode?: string }>('/business-owner-requests/send-email-code', { email })
      setSentTo(email); setV((now) => ({ ...now, code: data.devCode ?? '' }))
    } catch (err) {
      const r = failure(err)
      setError(r?.status === 429 ? tr(lang, 'reqWaitForCode') : r?.data?.error ?? tr(lang, 'reqSendCodeFailed'))
    } finally { setBusy(false) }
  }
  // What is still wrong on this step, in the order it is asked.
  function problem(): AnyKey | null {
    if (step === 1) {
      const digits = toAsciiDigits(v.phone).replace(/\D/g, '').length
      if (!ENGLISH.test(v.first.trim()) || !ENGLISH.test(v.family.trim())) return 'reqNamesEnglish'
      if (!waiting) return 'reqVerifyEmailFirst'
      if (v.code.length !== 6) return 'reqEnterCode'
      if (digits < 7 || digits > 15) return 'reqPhoneInvalid'
    }
    if (step === 2 && !v.typeId) return 'reqChooseType'
    if (step === 3 && !agreed) return 'consentRequired'
    return null
  }
  async function next() {
    const p = problem()
    if (p) { setError(tr(lang, p)); return }
    setError('')
    if (step < 3) { setStep(step + 1); return }
    setBusy(true)
    try {
      await api.post('/business-owner-requests', {
        businessName: v.business, ownerFirstName: v.first.trim(), ownerFamilyName: v.family.trim(), email, phone: v.phone, businessTypeId: v.typeId,
        businessDescription: v.about || null, systemNeeds: v.needs || null, code: v.code, acceptedTerms: agreed,
      })
      setStep(4)
    } catch (err) {
      const r = failure(err)
      setError(r?.status === 409 ? tr(lang, 'reqAlreadyPending') : r?.data?.error ?? tr(lang, 'reqSubmitFailed'))
    } finally { setBusy(false) }
  }
  if (step === 4) return (
    <Shell back="/" icon="check" title="reqSubmittedTitle" sub={tr(lang, 'reqSubmittedBody')} onSubmit={() => go('/admin/login', true)}>
      <Submit>{tr(lang, 'authSignIn')}</Submit>
    </Shell>
  )
  return (
    <Form key={step} lang={lang} onSubmit={() => void next()}>
      <Screen key={step} head={<Head lang={lang} back={step > 1 ? () => { setStep(step - 1); setError('') } : '/admin/login'} title={tr(lang, step === 1 ? 'reqOwner' : step === 2 ? 'reqBusiness' : 'reqTitle')} right={<T c="a-mu">{ltr(`${step} / 3`)}</T>} />}>
        <View accessible aria-label={tr(lang, 'step').replace('{a}', String(step)).replace('{b}', '3')} style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingBottom: 16 }}>{[1, 2, 3].map((n) => <View key={n} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: n <= step ? C.accent : C.up }} />)}</View>
        <Body>
          {step === 1 && <>
            <Grid n={2} gap={10}>
              <Field label={tr(lang, 'reqFirstName')} required ltr autoComplete="given-name" {...bind('first')} />
              <Field label={tr(lang, 'reqFamilyName')} required ltr autoComplete="family-name" {...bind('family')} />
            </Grid>
            <T c="a-mu px-1">{tr(lang, 'reqEnglishNamesHint')}</T>
            <Field label={tr(lang, 'reqEmail')} kind="email" ltr required autoComplete="email" {...bind('email')} />
            <B c="a-btn soft" disabled={busy || !/^\S+@\S+\.\S+$/.test(email)} onPress={() => void sendCode()}>{tr(lang, waiting ? 'reqResend' : 'reqSendCode')}</B>
            {waiting && <><CodeField lang={lang} {...bind('code')} /><T c="a-mu px-1">{tr(lang, 'reqCheckSpam')}</T></>}
            <Field label={tr(lang, 'reqPhone')} kind="tel" ltr required autoComplete="tel" {...bind('phone')} />
          </>}
          {step === 2 && <>
            <Field label={tr(lang, 'reqBusinessName')} required {...bind('business')} />
            <Select label={tr(lang, 'category')} prompt={tr(lang, 'authBusinessType')} required options={(types ?? []).map((x) => ({ value: x.id, label: typeLabel(types, x.key, lang) ?? x.key }))} {...bind('typeId')} />
            <Area label={tr(lang, 'reqDescription')} {...bind('about')} />
          </>}
          {step === 3 && <>
            <Area label={tr(lang, 'reqSystemNeeds')} {...bind('needs')} />
            <V c="a-card"><Tick label={tr(lang, 'consentRequired')} on={agreed} onChange={(on) => { setAgreed(on); setError('') }}><T c="text-[15px]"><Consent lang={lang} agree /></T></Tick></V>
          </>}
          <Err>{error}</Err>
          <Submit disabled={busy}>{busy ? '…' : tr(lang, step < 3 ? 'cont' : 'reqSubmit')}</Submit>
        </Body>
      </Screen>
    </Form>
  )
}
