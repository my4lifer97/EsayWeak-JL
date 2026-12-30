import { Fragment, useState } from 'react'
import { View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { formatDay } from '../lib/dateLocale'
import { itemName } from '../lib/i18n'
import { localToday } from '../lib/localDate'
import { Avatar, B, Body, H2, Hello, Icon, LoadFailed, Loading, ltr, Row, Screen, T, toast, useColors, useGo, V } from '../kit/ui'
import { useShare } from '../kit/pickers'
import { TalkAnswer, type ChatRow } from '../shared/Chat'
import { tr } from '../strings'
import { when } from '../customer/parts'
import { Reach } from '../customer/Storefront'
import { Dot } from '../customer/Visit'
import { NewAppointment } from './BookingSheets'
import { fullName, useComing, useOwnerChats, useSchedule, useServices, useSettings, type OwnerAppt } from './data'
import { MessageBtn, websiteUrl } from './parts'
import { useOwnerLanguage } from './saving'

export default function Today() {
  const { user, language: lang } = useAuth()
  const go = useGo(), C = useColors()
  const [share, shareMenu] = useShare(lang)
  const [adding, setAdding] = useState(false), [allAsks, setAllAsks] = useState(false)
  const setLang = useOwnerLanguage()
  const { data: s } = useSettings()
  const name = s?.name ?? user?.name ?? ''
  const first = s?.ownerFirstName || name
  const person = s?.ownerFirstName ? `${first} ${s.ownerFamilyName ?? ''}`.trim() : name
  const { data = [], isLoading, isLoadingError, isSuccess, dataUpdatedAt, refetch } = useComing()
  const known = isSuccess || dataUpdatedAt > 0
  const asks = data.filter((a) => a.pendingCancellationApproval && a.status === 'CONFIRMED')
  const talks = (useOwnerChats().data ?? []).filter((c) => c.talk === 'asked')
  const today = data.filter((a) => a.date.slice(0, 10) === localToday())
  // With nothing left today, the day is not empty of news: show what comes next.
  const later = today.some((a) => a.status === 'CONFIRMED') ? [] : data.filter((a) => a.date.slice(0, 10) > localToday()).slice(0, 3)
  const clock = format(new Date(), 'HH:mm')
  const passed = today.filter((a) => a.startTime <= clock).length
  return (
    <Screen tabbed head={(low) => <Hello low={low} lang={lang} onLang={(l) => void setLang(l)} name={person} first={first} mark={<Avatar name={name} url={s?.logo} s={36} />} />}>
      <V c="items-center px-5">
        <T role="heading" c="text-[25px] leading-tight font-bold text-center">{formatDay(new Date(), lang, 'long')}</T>
        {known && <T c="a-mu mt-1">{today.length === 1 ? tr(lang, 'oneToday') : `${today.length} ${tr(lang, 'apptsToday')}`}</T>}
        <V c="flex justify-center gap-2 mt-4">
          <Reach icon="plus" label={tr(lang, 'qNew')} onPress={() => setAdding(true)} />
          <Reach icon="clock" label={tr(lang, 'hoursT')} onPress={() => go('/admin/schedule')} />
          <Reach icon="list" label={tr(lang, 'appointments')} onPress={() => go('/admin/appointments')} />
          <Reach icon="share" label={tr(lang, 'qShare')} onPress={(at) => share(at, websiteUrl(user?.slug), name)} />
        </V>
      </V>
      <Body pt={20}>
        <Start lang={lang} />
        {!known || (talks.length > 0 && asks.length === 0) ? null : asks.length === 0 ? <V c="flex items-center gap-2"><Icon n="check" s={18} c="a-ac" /><T c="a-mu flex-1">{tr(lang, 'noAsk')}</T></V> : (allAsks ? asks : asks.slice(0, 2)).map((a) => (
          <V key={a.id} c="a-ask">
            <T c="text-sm font-semibold text-ask">{tr(lang, 'asksCancel')}</T>
            <T c="mt-0.5 text-[20px] font-semibold">{fullName(a.customer)}</T>
            <T c="a-mu mb-3">{when(a.date, a.startTime, lang)} · {itemName(a.item, lang)}</T>
            <V c="flex gap-2"><B c="a-btn flex-1" onPress={() => go(`/admin/appointments/${a.id}?decide=1`)}>{tr(lang, 'decide')}</B><MessageBtn customer={a.customer} lang={lang} c="a-btn soft flex-1" /></V>
          </V>
        ))}
        {/* The first ones only: the day itself must stay in sight. */}
        {!allAsks && asks.length > 2 && <B c="a-btn soft" onPress={() => setAllAsks(true)}>{asks.length === 3 ? tr(lang, 'oneCancel') : `${asks.length - 2} ${tr(lang, 'moreCancels')}`}</B>}
        {known && talks.slice(0, 2).map((c) => <TalkCard key={c.id} c={c} lang={lang} />)}
        {known && talks.length > 2 && <B c="a-btn soft" onPress={() => go('/admin/chats')}>{talks.length === 3 ? tr(lang, 'oneAsk') : `${talks.length - 2} ${tr(lang, 'moreAsks')}`}</B>}
        <H2>{tr(lang, 'today')}</H2>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : today.length === 0 ? <V c="a-card"><T c="a-mu">{tr(lang, 'freeDay')}</T></V>
          : (
            <View>
              <View style={{ position: 'absolute', top: 24, bottom: 24, start: 6, width: 1.5, backgroundColor: C.rule }} />
              {today.map((a, i) => <Fragment key={a.id}>{i === passed && <Now lang={lang} clock={clock} />}<TodayRow a={a} lang={lang} onPress={() => go(`/admin/appointments/${a.id}`)} /></Fragment>)}
              {passed === today.length && <Now lang={lang} clock={clock} />}
            </View>
          )}
        {later.length > 0 && <H2>{tr(lang, 'upcoming')}</H2>}
        {later.map((a) => (
          <B key={a.id} c="a-card flex items-center gap-3" onPress={() => go(`/admin/appointments/${a.id}`)}>
            <Avatar name={fullName(a.customer)} s={46} />
            <V c="flex-1"><T c="font-semibold">{fullName(a.customer)}</T><T c="a-mu">{itemName(a.item, lang)}</T>{a.pendingCancellationApproval && <T c="text-[13px] font-medium text-ask">{tr(lang, 'asksCancel')}</T>}</V>
            <T c="text-[15px] font-medium text-end" s={{ maxWidth: 110 }}>{when(a.date, a.startTime, lang)}</T>
          </B>
        ))}
      </Body>
      {adding && <NewAppointment lang={lang} defaultDate={localToday()} onClose={() => setAdding(false)} />}
      {shareMenu}
    </Screen>
  )
}

// Without services and hours nobody can book, so a new owner is led there first.
function Start({ lang }: { lang: string }) {
  const go = useGo(), C = useColors()
  const { data: services } = useServices()
  const { data: schedule } = useSchedule()
  if (!services || !schedule) return null
  const steps = [[services.some((x) => x.isBookable), 'st1', '/admin/services'], [schedule.workingHours.some((h) => h.isActive), 'st2', '/admin/schedule']] as const
  if (steps.every(([ok]) => ok)) return null
  return (
    <V c="gap-3"><H2>{tr(lang, 'startHere')}</H2>
      <V c="a-rows">{steps.map(([ok, label, to], i) => <Row key={to} icon={ok ? 'check' : i ? 'clock' : 'tag'} tile={ok ? C.green : undefined} title={tr(lang, label)} onPress={() => go(to)} />)}</V></V>
  )
}

// Someone who wants to talk. Approving opens the chat right away.
function TalkCard({ c, lang }: { c: ChatRow; lang: string }) {
  const go = useGo(), queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const path = `/admin/app-chats/${c.id}`
  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    try { await work() } catch (err) { toast(apiError(err) ?? tr(lang, 'loadFail')) }
    await queryClient.invalidateQueries({ queryKey: ['app-chats', 'owner'] })
    setBusy(false)
  }
  return (
    <V c="a-ask gap-3">
      <B onPress={() => go(path)}><T c="a-ac text-sm font-semibold">{tr(lang, 'tagAsk')}</T><T c="mt-0.5 text-[20px] font-semibold">{c.name}</T></B>
      <TalkAnswer http={api} base={path} lang={lang} busy={busy} run={run} onApproved={() => go(path)} />
    </V>
  )
}

function TodayRow({ a, lang, onPress }: { a: OwnerAppt; lang: string; onPress: () => void }) {
  const C = useColors()
  const over = a.status === 'COMPLETED', name = fullName(a.customer)
  const note = over ? tr(lang, 'statusCompleted') : a.pendingCancellationApproval ? tr(lang, 'asksCancel') : a.attendanceStatus ? tr(lang, a.attendanceStatus === 'CONFIRMED' ? 'attendanceConfirmed' : 'attendanceAsked') : ''
  return (
    <B c="flex items-center gap-3 py-2" s={{ minHeight: 74, paddingStart: 26 }} onPress={onPress}>
      <Dot color={over ? '#3f8a4d' : C.accent} />
      <T c={`text-[17px] font-semibold ${over ? 'text-muted' : 'a-ac'}`} s={{ width: 60 }}>{ltr(a.startTime)}</T>
      <Avatar name={name} s={46} />
      <V c="flex-1">
        <V c="flex items-center gap-1.5"><T c="font-semibold">{name}</T>{a.recurringSeriesId && <Icon n="repeat" s={15} c="a-ac" />}</V>
        <T c="a-mu">{itemName(a.item, lang)}</T>
        {!!note && <T c={`text-[13px] font-medium ${over ? 'text-muted' : a.pendingCancellationApproval ? 'text-ask' : a.attendanceStatus === 'CONFIRMED' ? 'text-ok' : 'text-muted'}`}>{note}</T>}
      </V>
    </B>
  )
}
// Where the clock stands among today's appointments.
function Now({ lang, clock }: { lang: string; clock: string }) {
  const C = useColors()
  return <V c="a-today min-h-[30px]" s={{ backgroundColor: C.bg }}><View style={{ width: 13, height: 13, borderRadius: 7, backgroundColor: C.accent }} /><T c="a-ac font-semibold">{tr(lang, 'now')}</T><T c="text-muted">{ltr(clock)}</T><View style={{ flex: 1, height: 1, backgroundColor: C.rule }} /></V>
}
