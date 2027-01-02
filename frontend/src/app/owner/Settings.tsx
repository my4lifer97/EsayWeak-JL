import { useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import ContactCode from '../../components/admin/ContactCode'
import { useUnsavedChangesGuard } from '../../components/admin/useUnsavedChangesGuard'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { dateLocale } from '../../lib/dateLocale'
import { imageTooLarge } from '../../lib/imageFile'
import { openExternal } from '../../lib/native'
import Icon from '../icons'
import { forgetPush } from '../push'
import { PushSwitch } from '../PushOffer'
import { tr, type AnyKey } from '../strings'
import { Area, Avatar, DarkRow, Field, Head, LangSeg, LoadFailed, Loading, Row, Toggle, toast, useAppLang } from '../ui'
import { rememberSide } from '../util'
import { whereAmI, type Point } from '../where'
import { smallerPhoto } from './postFile'
import { useSettings, type Settings } from './data'

const EDITABLE = ['name', 'phone', 'description', 'language', 'maxBookingsPerDay', 'maxBookingsPerWeek', 'waitlistEnabled', 'requireApprovalOnCustomerCancel',
  'cancelApprovalNotifyViaWhatsApp', 'cancelApprovalWhatsAppNumber', 'cancelApprovalNotifyViaEmail', 'cancelApprovalEmail', 'city', 'addressLine', 'mapUrl', 'isListed',
  'chatbotInquiryEnabled', 'inquiryNotifyViaWhatsApp', 'inquiryWhatsAppNumber', 'inquiryNotifyViaEmail', 'inquiryEmail',
  'instagram', 'publicWhatsApp', 'latitude', 'longitude'] as const

// Saves settings the way the website's form does: every editable value, with the changes on top.
export function useSaveSettings() {
  const queryClient = useQueryClient()
  const { updateUserName, language: lang } = useAuth()
  const { data: current } = useSettings()
  async function save(changes: Partial<Settings>) {
    if (!current) return false
    const next = { ...current, ...changes }
    try {
      await api.patch('/admin/settings', Object.fromEntries(EDITABLE.filter((k) => next[k] !== undefined).map((k) => [k, next[k] === '' && k !== 'phone' && k !== 'description' && k !== 'name' ? null : next[k] ?? (k === 'phone' || k === 'description' ? '' : null)])))
      queryClient.setQueryData(['settings'], next)
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      void queryClient.invalidateQueries({ queryKey: ['business'] })
      if (changes.name) updateUserName(changes.name)
      return true
    } catch (err) {
      toast(apiError(err) ?? tr(lang, 'failedToSave'))
      return false
    }
  }
  return save
}

// The owner's language is also the business's own one, as on the website. The screen changes at the
// tap: waiting for the server, or for the settings to load first, looked like a dead button.
export function useOwnerLanguage() {
  const queryClient = useQueryClient()
  const { language: lang } = useAuth()
  const { setLang } = useAppLang('owner')
  const last = useRef<Promise<unknown>>(Promise.resolve())
  const tap = useRef(0)
  const waiting = useRef(0)
  const saved = useRef(lang)
  return async (l: string) => {
    if (l === lang) return
    const mine = ++tap.current
    if (!waiting.current++) saved.current = lang
    setLang(l)
    // One at a time, so the last tap is also the last one saved.
    const request = last.current.then(() => api.patch('/admin/settings', { language: l }))
    last.current = request.catch(() => {})
    try {
      await request
      saved.current = l
      queryClient.setQueryData<Settings>(['settings'], (s) => s && { ...s, language: l as Settings['language'] })
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      if (mine === tap.current) toast(tr(l, 'savedT'))
    } catch (err) {
      if (mine !== tap.current) return
      setLang(saved.current)
      toast(apiError(err) ?? tr(saved.current, 'failedToSave'))
    } finally { waiting.current-- }
  }
}

const today = () => format(new Date(), 'yyyy-MM-dd')

// A trial that is over while subscriptions aren't open yet: everything works, free (the server's BillingTerms).
const freeNow = (s: Settings) => s.billing === null && s.subscriptionStatus === 'TRIAL' && !s.paidUntil && parseISO(s.trialEndsAt) <= new Date()
// True for the plans planLabel() calls ended.
const planEnded = (s: Settings) => s.paidUntil && s.paidUntil.slice(0, 10) < today() ? true
  : !freeNow(s) && s.subscriptionStatus !== 'ACTIVE' && !(s.subscriptionStatus === 'TRIAL' && parseISO(s.trialEndsAt) > new Date())

export function planLabel(s: Settings, lang: string) {
  const day = (iso: string) => format(parseISO(iso), 'd MMM yyyy', { locale: dateLocale(lang) })
  const trial = parseISO(s.trialEndsAt)
  if (s.paidUntil && s.paidUntil.slice(0, 10) < today()) return tr(lang, 'paidOver').replace('{date}', day(s.paidUntil))
  if (s.subscriptionStatus === 'ACTIVE') return s.paidUntil ? tr(lang, 'subscriptionPaidUntil').replace('{date}', day(s.paidUntil)) : tr(lang, 'subscriptionActive')
  if (s.subscriptionStatus === 'TRIAL' && trial > new Date()) return tr(lang, 'subscriptionTrial').replace('{days}', String(Math.ceil((trial.getTime() - Date.now()) / 86_400_000))).replace('{date}', day(s.trialEndsAt))
  return tr(lang, freeNow(s) ? 'planFree' : 'planOver')
}

export function SettingsMenu() {
  const { language: lang, logout } = useAuth()
  const navigate = useNavigate()
  const { data: s } = useSettings()
  const language = useOwnerLanguage()
  const ended = !!s && planEnded(s)
  async function signOut() { await forgetPush('owner'); rememberSide(null); void navigate('/', { replace: true, flushSync: true }); logout() }
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/business" title={tr(lang, 'settings')} />
      <div className="a-body">
        <div className="a-card flex items-center gap-3.5"><Avatar name={s?.name ?? ' '} url={s?.logo} s={54} /><span className="min-w-0"><b className="block text-lg font-semibold wrap-anywhere">{s?.name}</b><span className="a-mu wrap-anywhere">{s?.ownerEmail}</span></span></div>
        <div className="a-rows">
          <Row icon="shop" title={tr(lang, 'businessInfo')} sub={tr(lang, 'setBizS')} onClick={() => navigate('/admin/settings/info')} />
          <Row icon="cal" tile="var(--t-blue)" title={tr(lang, 'setBook')} sub={tr(lang, 'setBookS')} onClick={() => navigate('/admin/settings/booking')} />
          <Row icon="chat" tile="var(--t-green)" title={tr(lang, 'chatSet')} sub={tr(lang, 'chatSetS')} onClick={() => navigate('/admin/settings/chat')} />
          <Row icon="bell" tile="var(--t-pink)" title={tr(lang, 'setAl')} sub={tr(lang, 'cancelsBy')} onClick={() => navigate('/admin/settings/alerts')} />
          <Row icon={ended ? 'x' : 'check'} tile={ended ? 'var(--red)' : 'var(--t-green)'} title={tr(lang, 'subscription')} sub={s && planLabel(s, lang)} onClick={() => navigate('/admin/settings/plan')} />
        </div>
        <div className="a-card"><div className="flex items-center gap-3.5 mb-3"><Icon n="globe" className="a-ac" />{tr(lang, 'language')}</div><LangSeg value={lang} onChange={(l) => void language(l)} /></div>
        <div className="a-rows"><DarkRow lang={lang} /></div>
        <div className="a-rows">
          <Row icon="help" tile="var(--t-blue)" title={tr(lang, 'navSupport')} sub={tr(lang, 'subSup')} onClick={() => navigate('/admin/support')} />
          <Row icon="doc" title={tr(lang, 'legalTerms')} sub={tr(lang, 'subTerms')} onClick={() => navigate(`/terms?lang=${lang}`)} />
          <Row icon="lock" tile="var(--t-pink)" title={tr(lang, 'legalPrivacy')} sub={tr(lang, 'subPriv')} onClick={() => navigate(`/privacy?lang=${lang}`)} />
          <Row icon="help" tile="var(--t-gold)" title={tr(lang, 'legalAccessibility')} sub={tr(lang, 'subAcc')} onClick={() => navigate(`/accessibility?lang=${lang}`)} />
          <Row icon="out" tile="var(--red)" title={tr(lang, 'signOut')} sub={tr(lang, 'subOut')} onClick={() => void signOut()} />
        </div>
      </div>
    </div>
  )
}

// One settings screen: edits stay on the phone until Save, and leaving with edits asks first.
function Form({ title, children }: { title: AnyKey; children: (v: Settings, set: (c: Partial<Settings>) => void, lang: string, saved: Settings) => ReactNode }) {
  const { language: lang } = useAuth()
  const { data, isLoading, refetch } = useSettings()
  const save = useSaveSettings()
  const [edits, setEdits] = useState<Partial<Settings>>({})
  const [busy, setBusy] = useState(false)
  const dirty = !!data && (Object.keys(edits) as (keyof Settings)[]).some((k) => (edits[k] ?? '') !== (data[k] ?? ''))
  const guard = useUnsavedChangesGuard(dirty, lang)
  async function submit() {
    setBusy(true)
    if (await save(edits)) { setEdits({}); toast(tr(lang, 'savedT')) }
    setBusy(false)
  }
  return (
    <div className={`a-screen ${dirty ? 'barred' : ''}`}>
      {guard}
      <Head lang={lang} back="/admin/settings" title={tr(lang, title)} />
      {!data ? (isLoading ? <Loading lang={lang} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />) : (
        <form className="a-body" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          {children({ ...data, ...edits }, (c) => setEdits((e) => ({ ...e, ...c })), lang, data)}
          {dirty && <div className="a-bar"><button type="submit" className="a-btn lg" disabled={busy}>{tr(lang, busy ? 'saving' : 'saveChanges')}</button></div>}
        </form>
      )}
    </div>
  )
}

// A new logo is saved at once, not with the rest of the form.
export function useLogo(lang: string) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  async function save(file: File) {
    setBusy(true)
    try {
      const form = new FormData()
      // A photo from the phone's camera is over the server's limit as it is.
      if (imageTooLarge(file)) form.append('file', await smallerPhoto(file), 'logo.jpg')
      else form.append('file', file)
      await api.post('/admin/settings/logo', form)
      void queryClient.invalidateQueries({ queryKey: ['business'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
      toast(tr(lang, 'photoAdded'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'photoUploadError')) } finally { setBusy(false) }
  }
  return { save, busy }
}

export function LogoInput({ busy, onPick }: { busy: boolean; onPick: (f: File) => void }) {
  return <input type="file" className="sr-only" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f) }} />
}

export function InfoSettings() {
  const { language } = useAuth()
  const { save: logo, busy } = useLogo(language)
  return (
    <Form title="businessInfo">{(v, set, lang) => (
      <>
        <div className="a-card flex items-center gap-4">
          <Avatar name={v.name} url={v.logo} s={64} />
          <label className="a-btn soft flex-1 cursor-pointer"><Icon n="cam" s={18} />{busy ? tr(lang, 'uploading') : tr(lang, 'uploadPhoto')}<LogoInput busy={busy} onPick={(f) => void logo(f)} /></label>
        </div>
        <div className="a-card flex flex-col gap-3.5">
          <Field label={tr(lang, 'businessName')} required value={v.name} onChange={(e) => set({ name: e.target.value })} />
          <Field label={tr(lang, 'phone')} type="tel" dir="ltr" value={v.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />
          <Area label={tr(lang, 'description')} value={v.description ?? ''} placeholder={tr(lang, 'descriptionPlaceholder')} onChange={(e) => set({ description: e.target.value })} />
        </div>
        <h2 className="a-h2">{tr(lang, 'locationT')}</h2>
        <div className="a-card flex flex-col gap-3.5">
          <Field label={tr(lang, 'city')} value={v.city ?? ''} placeholder={tr(lang, 'cityPlaceholder')} onChange={(e) => set({ city: e.target.value })} />
          <Field label={tr(lang, 'addressLine')} value={v.addressLine ?? ''} onChange={(e) => set({ addressLine: e.target.value })} />
          <Field label={tr(lang, 'mapUrl')} type="url" dir="ltr" value={v.mapUrl ?? ''} placeholder={tr(lang, 'mapUrlPlaceholder')} onChange={(e) => set({ mapUrl: e.target.value })} />
        </div>
        {v.latitude !== undefined && <Spot set={v.latitude !== null} lang={lang} onSet={(at) => set({ latitude: at?.lat ?? null, longitude: at?.lng ?? null })} />}
        {v.instagram !== undefined && (
          <>
            <h2 className="a-h2">{tr(lang, 'buttonsT')}</h2>
            <div className="a-card flex flex-col gap-3.5">
              <Field label={tr(lang, 'waPublic')} hint={tr(lang, 'waPublicH')} type="tel" dir="ltr" value={v.publicWhatsApp ?? ''} onChange={(e) => set({ publicWhatsApp: e.target.value })} />
              <Field label={tr(lang, 'instaName')} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="my.business" value={v.instagram ?? ''} onChange={(e) => set({ instagram: e.target.value })} />
            </div>
          </>
        )}
        <Switch title={tr(lang, 'listInDirectory')} sub={tr(lang, 'listInDirectoryHint')} on={v.isListed} onChange={(isListed) => set({ isListed })} />
      </>
    )}</Form>
  )
}

// The business's exact place, so customers close by find it. Saved with the rest of the form.
export function Spot({ set, lang, onSet }: { set: boolean; lang: string; onSet: (at: Point | null) => void }) {
  const [busy, setBusy] = useState(false)
  async function here() {
    setBusy(true)
    try { onSet(await whereAmI(true)) } catch { toast(tr(lang, 'spotFail')) } finally { setBusy(false) }
  }
  return (
    <div className="a-card flex flex-col gap-3">
      <span className="flex items-center gap-3 font-semibold"><Icon n={set ? 'check' : 'pin'} className="a-ac" />{tr(lang, set ? 'spotSet' : 'spot')}</span>
      <span className="a-mu">{tr(lang, 'spotH')}</span>
      <button type="button" className="a-btn soft" disabled={busy} onClick={() => void here()}>{tr(lang, busy ? 'nearWait' : 'spotUse')}</button>
      {set && <button type="button" className="a-btn link" onClick={() => onSet(null)}>{tr(lang, 'spotDel')}</button>}
    </div>
  )
}

function Switch({ title, sub, on, onChange }: { title: string; sub?: string; on: boolean; onChange: (v: boolean) => void }) {
  return <div className="a-card flex items-center gap-4"><span className="flex-1"><span className="block">{title}</span>{sub && <span className="block a-mu mt-0.5">{sub}</span>}</span><Toggle label={title} on={on} onChange={onChange} /></div>
}

function Stepper({ label, value, lang, onChange }: { label: string; value: number | null; lang: string; onChange: (v: number | null) => void }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex-1">{label}</span>
      <button type="button" className="a-ic text-xl" aria-label={`${label}: ${tr(lang, 'less')}`} disabled={!value} onClick={() => onChange(value && value > 1 ? value - 1 : null)}>−</button>
      <span className="min-w-[76px] text-center font-semibold" aria-live="polite">{value ?? tr(lang, 'unlimited')}</span>
      <button type="button" className="a-ic text-xl" aria-label={`${label}: ${tr(lang, 'more')}`} onClick={() => onChange((value ?? 0) + 1)}>+</button>
    </div>
  )
}

export function BookingSettings() {
  return (
    <Form title="setBook">{(v, set, lang) => (
      <>
        <h2 className="a-h2">{tr(lang, 'bookingLimits')}</h2>
        <div className="a-card flex flex-col gap-3">
          <span className="a-mu">{tr(lang, 'limHint')}</span>
          <Stepper label={tr(lang, 'perDay')} value={v.maxBookingsPerDay} lang={lang} onChange={(n) => set({ maxBookingsPerDay: n })} />
          <Stepper label={tr(lang, 'perWeek')} value={v.maxBookingsPerWeek} lang={lang} onChange={(n) => set({ maxBookingsPerWeek: n })} />
        </div>
        <Switch title={tr(lang, 'waitlistEnabledLabel')} sub={tr(lang, 'waitHint')} on={v.waitlistEnabled} onChange={(on) => set({ waitlistEnabled: on })} />
        <h2 className="a-h2">{tr(lang, 'customerCancelPolicyTitle')}</h2>
        {([[false, 'customerCancelAutoLabel', 'customerCancelAutoHint'], [true, 'customerCancelApprovalLabel', 'customerCancelApprovalHint']] as const).map(([ask, title, hint]) => {
          const on = v.requireApprovalOnCustomerCancel === ask
          return (
            <button key={title} type="button" role="radio" aria-checked={on} className="a-card flex items-start gap-3.5" onClick={() => set({ requireApprovalOnCustomerCancel: ask })}>
              <span className="w-6 h-6 mt-0.5 rounded-full shrink-0" style={{ border: on ? '7px solid var(--accent)' : '2px solid var(--off)' }} />
              <span><span className="block font-medium">{tr(lang, title)}</span><span className="block a-mu mt-0.5">{tr(lang, hint)}</span></span>
            </button>
          )
        })}
      </>
    )}</Form>
  )
}

export function AlertSettings() {
  return (
    <Form title="setAl">{(v, set, lang, saved) => (
      <>
        <PushSwitch side="owner" lang={lang} />
        <p className="a-mu m-0">{tr(lang, 'cancelAsk')}</p>
        <Switch title={tr(lang, 'inquiryNotifyViaWhatsApp')} on={v.cancelApprovalNotifyViaWhatsApp} onChange={(on) => set({ cancelApprovalNotifyViaWhatsApp: on })} />
        {v.cancelApprovalNotifyViaWhatsApp && <div className="a-card"><Field label={tr(lang, 'myWa')} type="tel" dir="ltr" placeholder={v.phone ?? ''} value={v.cancelApprovalWhatsAppNumber ?? ''} onChange={(e) => set({ cancelApprovalWhatsAppNumber: e.target.value })} />{v.contactCodes && <ContactCode app lang={lang} kind="phone" value={v.cancelApprovalWhatsAppNumber || v.phone} known={[saved.cancelApprovalWhatsAppNumber, saved.inquiryWhatsAppNumber, saved.cancelApprovalNotifyViaWhatsApp && !saved.cancelApprovalWhatsAppNumber ? saved.phone : null]} />}</div>}
        <Switch title={tr(lang, 'inquiryNotifyViaEmail')} on={v.cancelApprovalNotifyViaEmail} onChange={(on) => set({ cancelApprovalNotifyViaEmail: on })} />
        {v.cancelApprovalNotifyViaEmail && <div className="a-card"><Field label={tr(lang, 'authEmail')} type="email" dir="ltr" placeholder={v.ownerEmail} value={v.cancelApprovalEmail ?? ''} onChange={(e) => set({ cancelApprovalEmail: e.target.value })} />{v.contactCodes && <ContactCode app lang={lang} kind="email" value={v.cancelApprovalEmail} known={[saved.cancelApprovalEmail, saved.inquiryEmail, saved.ownerEmail]} />}</div>}
        <p className="a-mu m-0">{tr(lang, 'fallbackN')}</p>
        {v.whatsAppNumber && <div className="a-card"><span className="block">{tr(lang, 'whatsappSetup')}</span><span className="block a-mu mt-0.5"><bdi dir="ltr">{v.whatsAppNumber}</bdi></span></div>}
        {!v.requireApprovalOnCustomerCancel && <p className="a-mu m-0">{tr(lang, 'onlyAsk')}</p>}
        {v.requireApprovalOnCustomerCancel && !v.cancelApprovalNotifyViaWhatsApp && !v.cancelApprovalNotifyViaEmail && <p className="a-err m-0">{tr(lang, 'cancelApprovalNoChannel')}</p>}
      </>
    )}</Form>
  )
}

// May customers write, and where the owner hears of it: the website's Chats settings.
export function ChatSettings() {
  return (
    <Form title="chatSet">{(v, set, lang, saved) => (
      <>
        <Switch title={tr(lang, 'chatOn')} sub={tr(lang, v.chatbotInquiryEnabled ? 'chatOnS' : 'chatOffS')} on={v.chatbotInquiryEnabled} onChange={(on) => set({ chatbotInquiryEnabled: on })} />
        {v.chatbotInquiryEnabled && (
          <>
            <h2 className="a-h2">{tr(lang, 'chatTell')}</h2>
            <Switch title={tr(lang, 'inquiryNotifyViaWhatsApp')} on={v.inquiryNotifyViaWhatsApp} onChange={(on) => set({ inquiryNotifyViaWhatsApp: on })} />
            {v.inquiryNotifyViaWhatsApp && <div className="a-card"><Field label={tr(lang, 'myWa')} type="tel" dir="ltr" placeholder={v.phone ?? ''} value={v.inquiryWhatsAppNumber ?? ''} onChange={(e) => set({ inquiryWhatsAppNumber: e.target.value })} />{v.contactCodes && <ContactCode app lang={lang} kind="phone" value={v.inquiryWhatsAppNumber || v.phone} known={[saved.inquiryWhatsAppNumber, saved.cancelApprovalWhatsAppNumber, saved.inquiryNotifyViaWhatsApp && !saved.inquiryWhatsAppNumber ? saved.phone : null]} />}</div>}
            <Switch title={tr(lang, 'inquiryNotifyViaEmail')} on={v.inquiryNotifyViaEmail} onChange={(on) => set({ inquiryNotifyViaEmail: on })} />
            {v.inquiryNotifyViaEmail && <div className="a-card"><Field label={tr(lang, 'authEmail')} type="email" dir="ltr" placeholder={v.ownerEmail} value={v.inquiryEmail ?? ''} onChange={(e) => set({ inquiryEmail: e.target.value })} />{v.contactCodes && <ContactCode app lang={lang} kind="email" value={v.inquiryEmail} known={[saved.inquiryEmail, saved.cancelApprovalEmail, saved.ownerEmail]} />}</div>}
            <p className="a-mu m-0">{tr(lang, 'fallbackN')}</p>
          </>
        )}
      </>
    )}</Form>
  )
}

export function PlanSettings() {
  const { language: lang } = useAuth()
  const navigate = useNavigate()
  const { data: s, isLoading, refetch } = useSettings()
  const [busy, setBusy] = useState(false)
  async function pay() {
    setBusy(true)
    try {
      const { data } = await api.post<{ url: string }>('/billing/checkout-session')
      await openExternal(data.url)
    } catch (err) { toast(apiError(err) ?? tr(lang, 'billingNotConfigured')) } finally { setBusy(false) }
  }
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/settings" title={tr(lang, 'subscription')} />
      {!s ? (isLoading ? <Loading lang={lang} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />) : (
        <div className="a-body">
          <div className="a-card text-lg font-semibold">{planLabel(s, lang)}</div>
          {s.subscriptionStatus !== 'ACTIVE' && <><button type="button" className="a-btn lg" disabled={busy} onClick={() => void pay()}>{busy ? '…' : tr(lang, 'billingSubscribeNow')}</button><p className="a-mu text-center m-0">{tr(lang, 'subNote')}</p></>}
          <div className="a-rows"><Row icon="help" title={tr(lang, 'navSupport')} sub={tr(lang, 'subHelp')} onClick={() => navigate('/admin/support')} /></div>
        </div>
      )}
    </div>
  )
}
