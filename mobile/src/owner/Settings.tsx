import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { dateLocale } from '../lib/dateLocale'
import { isIPhoneApp, openExternal } from '../lib/native'
import { Area, Avatar, B, Body, DarkRow, Err, Field, Form as Checked, H2, Head, Icon, LangSeg, LoadFailed, Loading, ltr, Row, Screen, Submit, T, toast, Toggle, useColors, useGo, useStartOver, useUnsaved, V } from '../kit/ui'
import { useFilePick } from '../shared/files'
import { tr, type AnyKey } from '../strings'
import { rememberSide } from '../util'
import { whereAmI, type Point } from '../where'
import ContactCode from './ContactCode'
import { useSettings, type Settings } from './data'
import { useLogo, useOwnerLanguage, useSaveSettings } from './saving'

const today = () => format(new Date(), 'yyyy-MM-dd')
// True for the plans planLabel() calls ended.
const planEnded = (s: Settings) => s.paidUntil && s.paidUntil.slice(0, 10) < today() ? true
  : s.subscriptionStatus !== 'ACTIVE' && !(s.subscriptionStatus === 'TRIAL' && parseISO(s.trialEndsAt) > new Date())
function planLabel(s: Settings, lang: string) {
  const day = (iso: string) => format(parseISO(iso), 'd MMM yyyy', { locale: dateLocale(lang) })
  const trial = parseISO(s.trialEndsAt)
  if (s.paidUntil && s.paidUntil.slice(0, 10) < today()) return tr(lang, 'paidOver').replace('{date}', day(s.paidUntil))
  if (s.subscriptionStatus === 'ACTIVE') return s.paidUntil ? tr(lang, 'subscriptionPaidUntil').replace('{date}', day(s.paidUntil)) : tr(lang, 'subscriptionActive')
  if (s.subscriptionStatus === 'TRIAL' && trial > new Date()) return tr(lang, 'subscriptionTrial').replace('{days}', String(Math.ceil((trial.getTime() - Date.now()) / 86_400_000))).replace('{date}', day(s.trialEndsAt))
  return tr(lang, 'planOver')
}

export function SettingsMenu() {
  const { language: lang, logout } = useAuth()
  const go = useGo(), over = useStartOver(), C = useColors()
  const { data: s } = useSettings()
  const language = useOwnerLanguage()
  const ended = !!s && planEnded(s)
  function signOut() { rememberSide(null); over('/', logout) }
  return (
    <Screen head={<Head lang={lang} back="/admin/business" title={tr(lang, 'settings')} />}>
      <Body>
        <V c="a-card flex items-center gap-3.5"><Avatar name={s?.name ?? ' '} url={s?.logo} s={54} /><V c="flex-1"><T c="text-lg font-semibold">{s?.name}</T><T c="a-mu">{s?.ownerEmail}</T></V></V>
        <V c="a-rows">
          <Row icon="shop" title={tr(lang, 'businessInfo')} sub={tr(lang, 'setBizS')} onPress={() => go('/admin/settings/info')} />
          <Row icon="cal" tile={C.blue} title={tr(lang, 'setBook')} sub={tr(lang, 'setBookS')} onPress={() => go('/admin/settings/booking')} />
          <Row icon="chat" tile={C.green} title={tr(lang, 'chatSet')} sub={tr(lang, 'chatSetS')} onPress={() => go('/admin/settings/chat')} />
          <Row icon="bell" tile={C.pink} title={tr(lang, 'setAl')} sub={tr(lang, 'cancelsBy')} onPress={() => go('/admin/settings/alerts')} />
          <Row icon={ended ? 'x' : 'check'} tile={ended ? C.red : C.green} title={tr(lang, 'subscription')} sub={s && planLabel(s, lang)} onPress={() => go('/admin/settings/plan')} />
        </V>
        <V c="a-card"><V c="flex items-center gap-3.5 mb-3"><Icon n="globe" c="a-ac" /><T>{tr(lang, 'language')}</T></V><LangSeg value={lang} onChange={(l) => void language(l)} /></V>
        <V c="a-rows"><DarkRow lang={lang} /></V>
        <V c="a-rows">
          <Row icon="help" tile={C.blue} title={tr(lang, 'navSupport')} sub={tr(lang, 'subSup')} onPress={() => go('/admin/support')} />
          <Row icon="doc" title={tr(lang, 'legalTerms')} sub={tr(lang, 'subTerms')} onPress={() => go(`/terms?lang=${lang}`)} />
          <Row icon="lock" tile={C.pink} title={tr(lang, 'legalPrivacy')} sub={tr(lang, 'subPriv')} onPress={() => go(`/privacy?lang=${lang}`)} />
          <Row icon="help" tile={C.gold} title={tr(lang, 'legalAccessibility')} sub={tr(lang, 'subAcc')} onPress={() => go(`/accessibility?lang=${lang}`)} />
          <Row icon="out" tile={C.red} title={tr(lang, 'signOut')} sub={tr(lang, 'subOut')} onPress={signOut} />
        </V>
      </Body>
    </Screen>
  )
}

// One settings screen: edits stay on the phone until Save, and leaving with edits asks first.
function Form({ title, children }: { title: AnyKey; children: (v: Settings, set: (c: Partial<Settings>) => void, lang: string, saved: Settings) => ReactNode }) {
  const { language: lang } = useAuth()
  const { data, isLoading, refetch } = useSettings()
  const save = useSaveSettings()
  const [edits, setEdits] = useState<Partial<Settings>>({}), [busy, setBusy] = useState(false)
  const dirty = !!data && (Object.keys(edits) as (keyof Settings)[]).some((k) => (edits[k] ?? '') !== (data[k] ?? ''))
  const guard = useUnsaved(dirty, lang)
  async function submit() {
    setBusy(true)
    if (await save(edits)) { setEdits({}); toast(tr(lang, 'savedT')) }
    setBusy(false)
  }
  return (
    <Checked lang={lang} onSubmit={() => { if (dirty && !busy) void submit() }}>
      <Screen head={<Head lang={lang} back="/admin/settings" title={tr(lang, title)} />} bar={dirty && <View style={{ flex: 1 }}><Submit disabled={busy}>{tr(lang, busy ? 'saving' : 'saveChanges')}</Submit></View>}>
        {!data ? (isLoading ? <Loading pad lang={lang} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />) : <Body>{children({ ...data, ...edits }, (c) => setEdits((e) => ({ ...e, ...c })), lang, data)}</Body>}
        {guard}
      </Screen>
    </Checked>
  )
}

export function InfoSettings() {
  const { language } = useAuth()
  const { save: logo, busy } = useLogo(language)
  const [pick, picker] = useFilePick(language, (f) => void logo(f))
  return (
    <Form title="businessInfo">{(v, set, lang) => (
      <>
        <V c="a-card flex items-center gap-4">
          <Avatar name={v.name} url={v.logo} s={64} />
          <B c="a-btn soft flex-1" disabled={busy} onPress={pick}><Icon n="cam" s={18} />{tr(lang, busy ? 'uploading' : 'uploadPhoto')}</B>{picker}
        </V>
        <V c="a-card gap-3.5">
          <Field label={tr(lang, 'businessName')} required value={v.name} onChange={(name) => set({ name })} />
          <Field label={tr(lang, 'phone')} kind="tel" ltr value={v.phone ?? ''} onChange={(phone) => set({ phone })} />
          <Area label={tr(lang, 'description')} value={v.description ?? ''} placeholder={tr(lang, 'descriptionPlaceholder')} onChange={(description) => set({ description })} />
        </V>
        <H2>{tr(lang, 'locationT')}</H2>
        <V c="a-card gap-3.5">
          <Field label={tr(lang, 'city')} value={v.city ?? ''} placeholder={tr(lang, 'cityPlaceholder')} onChange={(city) => set({ city })} />
          <Field label={tr(lang, 'addressLine')} value={v.addressLine ?? ''} onChange={(addressLine) => set({ addressLine })} />
          <Field label={tr(lang, 'mapUrl')} kind="url" ltr value={v.mapUrl ?? ''} placeholder={tr(lang, 'mapUrlPlaceholder')} onChange={(mapUrl) => set({ mapUrl })} />
        </V>
        {v.latitude !== undefined && <V c="a-card"><Spot set={v.latitude !== null} lang={lang} onSet={(at) => set({ latitude: at?.lat ?? null, longitude: at?.lng ?? null })} /></V>}
        {v.instagram !== undefined && (
          <>
            <H2>{tr(lang, 'buttonsT')}</H2>
            <V c="a-card gap-3.5">
              <Field label={tr(lang, 'waPublic')} hint={tr(lang, 'waPublicH')} kind="tel" ltr value={v.publicWhatsApp ?? ''} onChange={(publicWhatsApp) => set({ publicWhatsApp })} />
              <Field label={tr(lang, 'instaName')} ltr autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder="my.business" value={v.instagram ?? ''} onChange={(instagram) => set({ instagram })} />
            </V>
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
    <V c="gap-3">
      <V c="flex items-center gap-3"><Icon n={set ? 'check' : 'pin'} c="a-ac" /><T c="flex-1 font-semibold">{tr(lang, set ? 'spotSet' : 'spot')}</T></V>
      <T c="a-mu">{tr(lang, 'spotH')}</T>
      <B c="a-btn soft" disabled={busy} onPress={() => void here()}>{tr(lang, busy ? 'nearWait' : 'spotUse')}</B>
      {set && <B c="a-btn link" onPress={() => onSet(null)}>{tr(lang, 'spotDel')}</B>}
    </V>
  )
}

function Switch({ title, sub, on, onChange }: { title: string; sub?: string; on: boolean; onChange: (v: boolean) => void }) {
  return <V c="a-card flex items-center gap-4"><V c="flex-1"><T>{title}</T>{sub && <T c="a-mu mt-0.5">{sub}</T>}</V><Toggle label={title} on={on} onChange={onChange} /></V>
}

function Stepper({ label, value, lang, onChange }: { label: string; value: number | null; lang: string; onChange: (v: number | null) => void }) {
  return (
    <V c="flex items-center gap-3">
      <T c="flex-1">{label}</T>
      <B c="a-ic a-step" label={`${label}: ${tr(lang, 'less')}`} disabled={!value} onPress={() => onChange(value && value > 1 ? value - 1 : null)}>−</B>
      <T c="text-center font-semibold" s={{ minWidth: 76 }} aria-live="polite">{value ?? tr(lang, 'unlimited')}</T>
      <B c="a-ic a-step" label={`${label}: ${tr(lang, 'more')}`} onPress={() => onChange((value ?? 0) + 1)}>+</B>
    </V>
  )
}

export function BookingSettings() {
  const C = useColors()
  return (
    <Form title="setBook">{(v, set, lang) => (
      <>
        <H2>{tr(lang, 'bookingLimits')}</H2>
        <V c="a-card gap-3">
          <T c="a-mu">{tr(lang, 'limHint')}</T>
          <Stepper label={tr(lang, 'perDay')} value={v.maxBookingsPerDay} lang={lang} onChange={(n) => set({ maxBookingsPerDay: n })} />
          <Stepper label={tr(lang, 'perWeek')} value={v.maxBookingsPerWeek} lang={lang} onChange={(n) => set({ maxBookingsPerWeek: n })} />
        </V>
        <Switch title={tr(lang, 'waitlistEnabledLabel')} sub={tr(lang, 'waitHint')} on={v.waitlistEnabled} onChange={(on) => set({ waitlistEnabled: on })} />
        <H2>{tr(lang, 'customerCancelPolicyTitle')}</H2>
        {([[false, 'customerCancelAutoLabel', 'customerCancelAutoHint'], [true, 'customerCancelApprovalLabel', 'customerCancelApprovalHint']] as const).map(([ask, title, hint]) => {
          const on = v.requireApprovalOnCustomerCancel === ask
          return (
            <B key={title} role="radio" aria-checked={on} c="a-card flex items-start gap-3.5" onPress={() => set({ requireApprovalOnCustomerCancel: ask })}>
              <View style={{ width: 24, height: 24, marginTop: 2, borderRadius: 12, flexShrink: 0, borderWidth: on ? 7 : 2, borderColor: on ? C.accent : C.off }} />
              <V c="flex-1"><T c="font-medium">{tr(lang, title)}</T><T c="a-mu mt-0.5">{tr(lang, hint)}</T></V>
            </B>
          )
        })}
      </>
    )}</Form>
  )
}

// Where one kind of news reaches the owner besides the app: their WhatsApp, their email.
type Way = 'cancelApproval' | 'inquiry'
function Ways({ way, v, set, lang, saved }: { way: Way; v: Settings; set: (c: Partial<Settings>) => void; lang: string; saved: Settings }) {
  const other: Way = way === 'inquiry' ? 'cancelApproval' : 'inquiry'
  const viaWa = `${way}NotifyViaWhatsApp` as const, wa = `${way}WhatsAppNumber` as const, viaMail = `${way}NotifyViaEmail` as const, mail = `${way}Email` as const
  return (
    <>
      <Switch title={tr(lang, 'inquiryNotifyViaWhatsApp')} on={v[viaWa]} onChange={(on) => set({ [viaWa]: on })} />
      {v[viaWa] && (
        <V c="a-card">
          <Field label={tr(lang, 'myWa')} kind="tel" ltr placeholder={v.phone ?? ''} value={v[wa] ?? ''} onChange={(x) => set({ [wa]: x })} />
          {v.contactCodes && <ContactCode lang={lang} kind="phone" value={v[wa] || v.phone} known={[saved[wa], saved[`${other}WhatsAppNumber`], saved[viaWa] && !saved[wa] ? saved.phone : null]} />}
        </V>
      )}
      <Switch title={tr(lang, 'inquiryNotifyViaEmail')} on={v[viaMail]} onChange={(on) => set({ [viaMail]: on })} />
      {v[viaMail] && (
        <V c="a-card">
          <Field label={tr(lang, 'authEmail')} kind="email" ltr placeholder={v.ownerEmail} value={v[mail] ?? ''} onChange={(x) => set({ [mail]: x })} />
          {v.contactCodes && <ContactCode lang={lang} kind="email" value={v[mail]} known={[saved[mail], saved[`${other}Email`], saved.ownerEmail]} />}
        </V>
      )}
      <T c="a-mu">{tr(lang, 'fallbackN')}</T>
    </>
  )
}

export function AlertSettings() {
  return (
    <Form title="setAl">{(v, set, lang, saved) => (
      <>
        <T c="a-mu">{tr(lang, 'cancelAsk')}</T>
        <Ways way="cancelApproval" v={v} set={set} lang={lang} saved={saved} />
        {v.whatsAppNumber && <V c="a-card"><T>{tr(lang, 'whatsappSetup')}</T><T c="a-mu mt-0.5">{ltr(v.whatsAppNumber)}</T></V>}
        {!v.requireApprovalOnCustomerCancel && <T c="a-mu">{tr(lang, 'onlyAsk')}</T>}
        {v.requireApprovalOnCustomerCancel && !v.cancelApprovalNotifyViaWhatsApp && !v.cancelApprovalNotifyViaEmail && <Err>{tr(lang, 'cancelApprovalNoChannel')}</Err>}
      </>
    )}</Form>
  )
}

// May customers ask to talk, and where the owner hears of it: the website's Chats settings.
export function ChatSettings() {
  return (
    <Form title="chatSet">{(v, set, lang, saved) => (
      <>
        <Switch title={tr(lang, 'chatOn')} sub={tr(lang, v.chatbotInquiryEnabled ? 'chatOnS' : 'chatOffS')} on={v.chatbotInquiryEnabled} onChange={(on) => set({ chatbotInquiryEnabled: on })} />
        {v.chatbotInquiryEnabled && <><H2>{tr(lang, 'chatTell')}</H2><Ways way="inquiry" v={v} set={set} lang={lang} saved={saved} /></>}
      </>
    )}</Form>
  )
}

export function PlanSettings() {
  const { language: lang } = useAuth()
  const go = useGo()
  const { data: s, isLoading, refetch } = useSettings()
  const [busy, setBusy] = useState(false)
  async function pay() {
    setBusy(true)
    try {
      const { data } = await api.post<{ url: string }>('/billing/checkout-session')
      await openExternal(data.url)
      void refetch()
    } catch (err) { toast(apiError(err) ?? tr(lang, 'billingNotConfigured')) } finally { setBusy(false) }
  }
  return (
    <Screen head={<Head lang={lang} back="/admin/settings" title={tr(lang, 'subscription')} />}>
      {!s ? (isLoading ? <Loading pad lang={lang} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />) : (
        <Body>
          <V c="a-card"><T c="text-lg font-semibold">{planLabel(s, lang)}</T></V>
          {/* Apple allows no other way to pay, nor a hint of one, inside an iPhone app. */}
          {s.subscriptionStatus !== 'ACTIVE' && !isIPhoneApp() && <><B c="a-btn lg" disabled={busy} onPress={() => void pay()}>{busy ? '…' : tr(lang, 'billingSubscribeNow')}</B><T c="a-mu text-center">{tr(lang, 'subNote')}</T></>}
          <V c="a-rows"><Row icon="help" title={tr(lang, 'navSupport')} sub={tr(lang, 'subHelp')} onPress={() => go('/admin/support')} /></V>
        </Body>
      )}
    </Screen>
  )
}
