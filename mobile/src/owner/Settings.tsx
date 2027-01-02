import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { dateLocale } from '../lib/dateLocale'
import { isIPhoneApp, openExternal } from '../lib/native'
import { Avatar, B, Body, DarkRow, Err, Field, Form as Checked, H2, Head, Icon, LangSeg, LoadFailed, Loading, ltr, Row, Screen, Submit, T, toast, Toggle, useColors, useGo, useStartOver, useUnsaved, V } from '../kit/ui'
import { useFilePick } from '../shared/files'
import { tr, type AnyKey } from '../strings'
import { CUTS, cutText, rememberSide } from '../util'
import { forgetPush } from '../lib/push'
import { PushSwitch } from '../shared/Push'
import ContactCode from './ContactCode'
import { useSettings, type Settings } from './data'
import { useLogo, useOwnerLanguage, useSaveSettings } from './saving'

const today = () => format(new Date(), 'yyyy-MM-dd')
// A trial that is over while subscriptions aren't open yet: everything works, free (the server's BillingTerms).
const freeNow = (s: Settings) => s.billing === null && s.subscriptionStatus === 'TRIAL' && !s.paidUntil && parseISO(s.trialEndsAt) <= new Date()
// True for the plans planLabel() calls ended.
const planEnded = (s: Settings) => s.paidUntil && s.paidUntil.slice(0, 10) < today() ? true
  : !freeNow(s) && s.subscriptionStatus !== 'ACTIVE' && !(s.subscriptionStatus === 'TRIAL' && parseISO(s.trialEndsAt) > new Date())
function planLabel(s: Settings, lang: string) {
  const day = (iso: string) => format(parseISO(iso), 'd MMM yyyy', { locale: dateLocale(lang) })
  const trial = parseISO(s.trialEndsAt)
  if (s.paidUntil && s.paidUntil.slice(0, 10) < today()) return tr(lang, 'paidOver').replace('{date}', day(s.paidUntil))
  if (s.subscriptionStatus === 'ACTIVE') return s.paidUntil ? tr(lang, 'subscriptionPaidUntil').replace('{date}', day(s.paidUntil)) : tr(lang, 'subscriptionActive')
  if (s.subscriptionStatus === 'TRIAL' && trial > new Date()) return tr(lang, 'subscriptionTrial').replace('{days}', String(Math.ceil((trial.getTime() - Date.now()) / 86_400_000))).replace('{date}', day(s.trialEndsAt))
  return tr(lang, freeNow(s) ? 'planFree' : 'planOver')
}

export function SettingsMenu() {
  const { language: lang, logout } = useAuth()
  const go = useGo(), over = useStartOver(), C = useColors()
  const { data: s } = useSettings()
  const language = useOwnerLanguage()
  const ended = !!s && planEnded(s)
  async function signOut() { await forgetPush('owner'); rememberSide(null); over('/', logout) }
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
          <Row icon="doc" title={tr(lang, 'legalT')} onPress={() => go('/admin/settings/legal')} />
          <Row icon="out" tile={C.red} title={tr(lang, 'signOut')} sub={tr(lang, 'subOut')} onPress={() => void signOut()} />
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
  const { language } = useAuth(), go = useGo()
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
        </V>
        <Switch title={tr(lang, 'listInDirectory')} sub={tr(lang, 'listInDirectoryHint')} on={v.isListed} onChange={(isListed) => set({ isListed })} />
        {/* Everything else of the page is changed in one place, by tapping it there. */}
        <Row icon="shop" title={tr(lang, 'restT')} sub={tr(lang, 'restS')} onPress={() => go('/admin/business')} />
      </>
    )}</Form>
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
        {v.cancelHoursBefore !== undefined && (
          <V c="a-card gap-3">
            <View><T c="font-medium">{tr(lang, 'cutT')}</T><T c="a-mu mt-0.5">{tr(lang, 'cutS')}</T></View>
            <V c="a-tags">{[null, ...CUTS].map((h) => <B key={h ?? 0} c="a-tag" on={v.cancelHoursBefore === h} onPress={() => set({ cancelHoursBefore: h })}>{h === null ? tr(lang, 'cutNone') : cutText(h, lang)}</B>)}</V>
          </V>
        )}
      </>
    )}</Form>
  )
}

// Where news reaches the owner outside the app: one WhatsApp number and one email for everything, and a switch for each kind of
// news. The server keeps a number and an email for each kind, so both are written together.
type Way = 'cancelApproval' | 'inquiry'
type Part = { v: Settings; set: (c: Partial<Settings>) => void; lang: string }
function Ways({ way, v, set, lang }: Part & { way: Way }) {
  const viaWa = `${way}NotifyViaWhatsApp` as const, viaMail = `${way}NotifyViaEmail` as const
  return (
    <>
      <Switch title={tr(lang, 'inquiryNotifyViaWhatsApp')} on={v[viaWa]} onChange={(on) => set({ [viaWa]: on })} />
      <Switch title={tr(lang, 'inquiryNotifyViaEmail')} on={v[viaMail]} onChange={(on) => set({ [viaMail]: on })} />
    </>
  )
}
function Contacts({ v, set, lang, saved }: Part & { saved: Settings }) {
  const wa = v.cancelApprovalWhatsAppNumber || v.inquiryWhatsAppNumber || '', mail = v.cancelApprovalEmail || v.inquiryEmail || ''
  const onWa = (s: Settings) => s.cancelApprovalNotifyViaWhatsApp || s.inquiryNotifyViaWhatsApp
  // Two different ones from before there was one place for both: the second one is told until a new one is typed.
  const second = (a: string | null, b: string | null, usual: string | null) => (a || '') !== (b || '') && <T c="a-mu mt-2">{tr(lang, 'alsoTo')} {ltr((a && b) || usual || '')}</T>
  return (
    <>
      <V c="a-card gap-3.5">
        <View>
          <Field label={tr(lang, 'myWa')} kind="tel" ltr placeholder={v.phone ?? ''} value={wa} onChange={(x) => set({ cancelApprovalWhatsAppNumber: x, inquiryWhatsAppNumber: x })} />
          {second(v.cancelApprovalWhatsAppNumber, v.inquiryWhatsAppNumber, v.phone)}
          {v.contactCodes && <ContactCode lang={lang} kind="phone" value={wa || (onWa(v) ? v.phone : '')} known={[saved.cancelApprovalWhatsAppNumber, saved.inquiryWhatsAppNumber, onWa(saved) ? saved.phone : null]} />}
        </View>
        <View>
          <Field label={tr(lang, 'authEmail')} kind="email" ltr placeholder={v.ownerEmail} value={mail} onChange={(x) => set({ cancelApprovalEmail: x, inquiryEmail: x })} />
          {second(v.cancelApprovalEmail, v.inquiryEmail, v.ownerEmail)}
          {v.contactCodes && <ContactCode lang={lang} kind="email" value={mail} known={[saved.cancelApprovalEmail, saved.inquiryEmail, saved.ownerEmail]} />}
        </View>
      </V>
      <T c="a-mu">{tr(lang, 'fallbackN')}</T>
      {v.contactCodes && <V c="flex items-start gap-3"><Icon n="lock" s={20} c="a-ac" /><T c="a-mu flex-1">{tr(lang, 'codeFirst')}</T></V>}
    </>
  )
}

export function AlertSettings() {
  return (
    <Form title="setAl">{(v, set, lang, saved) => (
      <>
        <PushSwitch side="owner" lang={lang} />
        <T c="a-mu">{tr(lang, 'alsoOut')}</T>
        <H2>{tr(lang, 'whenCancel')}</H2>
        <Ways way="cancelApproval" v={v} set={set} lang={lang} />
        {!v.requireApprovalOnCustomerCancel && <T c="a-mu">{tr(lang, 'onlyAsk')}</T>}
        {v.requireApprovalOnCustomerCancel && !v.cancelApprovalNotifyViaWhatsApp && !v.cancelApprovalNotifyViaEmail && <Err>{tr(lang, 'cancelApprovalNoChannel')}</Err>}
        {v.chatbotInquiryEnabled && <><H2>{tr(lang, 'chatTell')}</H2><Ways way="inquiry" v={v} set={set} lang={lang} /></>}
        <H2>{tr(lang, 'whereTo')}</H2>
        <Contacts v={v} set={set} lang={lang} saved={saved} />
        {v.whatsAppNumber && <V c="a-card"><T>{tr(lang, 'whatsappSetup')}</T><T c="a-mu mt-0.5">{ltr(v.whatsAppNumber)}</T></V>}
      </>
    )}</Form>
  )
}

// May customers write. Where the owner hears of it is with all the other alerts.
export function ChatSettings() {
  const go = useGo()
  return (
    <Form title="chatSet">{(v, set, lang) => (
      <>
        <Switch title={tr(lang, 'chatOn')} sub={tr(lang, v.chatbotInquiryEnabled ? 'chatOnS' : 'chatOffS')} on={v.chatbotInquiryEnabled} onChange={(on) => set({ chatbotInquiryEnabled: on })} />
        {v.chatbotInquiryEnabled && <Row icon="bell" title={tr(lang, 'setAl')} sub={tr(lang, 'cancelsBy')} onPress={() => go('/admin/settings/alerts')} />}
      </>
    )}</Form>
  )
}

export function PlanSettings() {
  const { language: lang } = useAuth()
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
        </Body>
      )}
    </Screen>
  )
}
