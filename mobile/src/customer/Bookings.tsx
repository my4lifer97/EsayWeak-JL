import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { formatDay } from '../lib/dateLocale'
import { itemName } from '../lib/i18n'
import { Area, B, Body, Chips, Count, Head, Icon, LoadFailed, Loading, ltr, Menu, Nothing, Photo, Quiet, Row, Screen, Search, Sheet, T, toast, useColors, useGo, usePut, useQ, V, type At } from '../kit/ui'
import { tr } from '../strings'
import { cutText, dots } from '../util'
import { AddToCalendar } from './AddToCalendar'
import { isOpen, useBookings, useBusiness, useBusinesses, type Appointment } from './data'
import { search } from './findBusiness'
import { DayPick, Ticket, Times, when } from './parts'
import { PhotoPick } from './PhotoPick'
import { hasPlace, waysTo } from './place'
import { meta } from './Storefront'
import { Visits } from './Visit'

const FILTERS = [['all', 'all'], ['upcoming', 'fUpcoming'], ['waiting', 'fWaiting'], ['cancelled', 'fCancelled'], ['done', 'fDone']] as const

// Finds bookings by the business's name, town or address. The server also knows a town's name in the other languages.
function useFind(all: Appointment[], text: string, lang: string) {
  const word = text.trim().toLowerCase()
  const [asked, setAsked] = useState('')
  useEffect(() => { const timer = setTimeout(() => setAsked(word), 300); return () => clearTimeout(timer) }, [word])
  const slugs = [...new Set(all.map((a) => a.businessSlug))]
  const infos = useBusinesses(word ? slugs : [])
  const town = useQuery({ queryKey: ['business-search', 'town', lang, asked], enabled: asked.length > 1, staleTime: 60_000, queryFn: () => search({ city: asked, lang }).then((r) => r.items.map((i) => i.business.slug)) })
  const found = new Set(slugs.filter((slug, i) => {
    const b = infos[i]?.data
    return [b?.city, b?.addressLine].some((x) => x?.toLowerCase().includes(word)) || (asked === word && town.data?.includes(slug))
  }))
  return { word, busy: !!word && (asked !== word || town.isLoading || infos.some((i) => i.isLoading)), match: (a: Appointment) => !word || a.businessName.toLowerCase().includes(word) || found.has(a.businessSlug) }
}

export function Bookings() {
  const { language: lang } = useCustomerAuth()
  const go = useGo(), q = useQ(), put = usePut(), C = useColors()
  const filter = FILTERS.find(([k]) => k === q.show)?.[0] ?? 'all'
  const [past, setPast] = useState(false), [text, setText] = useState('')
  const { data: all = [], isLoading, isLoadingError, refetch } = useBookings('all')
  const { word, busy, match } = useFind(all, text, lang)
  const data = all.filter(match)
  // What is looked for may be in a past visit, so those are open while searching.
  const showPast = past || !!word
  const at = (a: Appointment) => a.date + a.startTime
  // A booking earlier today is over: it belongs with the past visits.
  const coming = data.filter(isOpen).sort((a, b) => at(a).localeCompare(at(b)))
  const over = data.filter((a) => !isOpen(a)).sort((a, b) => at(b).localeCompare(at(a)))
  const rows = filter === 'cancelled' ? over.filter((a) => a.status === 'CANCELLED') : filter === 'done' ? over.filter((a) => a.status === 'COMPLETED')
    : filter === 'waiting' ? coming.filter((a) => a.status === 'CANCELLATION_PENDING') : coming
  return (
    <Screen tabbed head={<Head lang={lang} big title={tr(lang, 'myBookingsTitle')} />}>
      <Body>
        <Chips>{FILTERS.map(([k, label]) => <B key={k} c="a-chip" on={filter === k} aria-pressed={filter === k} onPress={() => put({ show: k === 'all' ? undefined : k })}>{tr(lang, label)}</B>)}</Chips>
        {all.length > 0 && <Search lang={lang} value={text} onChange={setText} label={tr(lang, 'findBook')} />}
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} /> : (
          <>
            {filter === 'all' && over.length > 0 && (
              <B c="a-fold" aria-expanded={showPast} disabled={!!word} onPress={() => setPast(!past)}><Icon n="next" s={16} style={{ transform: [{ rotate: showPast ? '-90deg' : '90deg' }] }} /><T>{tr(lang, 'before')}</T><Count n={over.length} /></B>
            )}
            {filter === 'all' && showPast && <Visits rows={[...over].reverse()} lang={lang} />}
            {filter === 'all' && (!word || rows.length > 0) && <V c="a-today"><View style={{ width: 13, height: 13, borderRadius: 7, backgroundColor: C.accent }} /><T c="a-ac font-semibold">{tr(lang, 'today')}</T><T c="text-muted">{formatDay(new Date(), lang, 'short')}</T><View style={{ flex: 1, height: 1, backgroundColor: C.rule }} /></V>}
            {rows.length > 0 ? <Visits rows={rows} lang={lang} />
              : word ? (filter === 'all' && over.length > 0 ? null : busy ? <Loading lang={lang} /> : <Nothing icon="search" title={tr(lang, 'findBookNone')} />)
              : filter === 'cancelled' || filter === 'done' ? <Nothing icon="cal" title={tr(lang, 'noneThere')} />
              : filter === 'waiting' ? <Nothing icon="wait" title={tr(lang, 'noneWait')} sub={tr(lang, 'noneWaitSub')} />
              : <Nothing icon="cal" title={tr(lang, 'noneUp')} sub={tr(lang, 'noneUpSub')} action={<B c="a-btn" onPress={() => go('/account/quick')}><Icon n="plus" s={20} />{tr(lang, 'bookNow')}</B>} />}
          </>
        )}
      </Body>
    </Screen>
  )
}

export function Booking() {
  const { id } = useQ()
  const { language: lang } = useCustomerAuth()
  const { data, isLoading, refetch } = useBookings('all')
  const appt = data?.find((a) => a.id === id)
  return (
    <Screen head={<Head lang={lang} back="/account/bookings" title={tr(lang, 'yourAppointment')} />}>
      {appt ? <Detail key={appt.id} appt={appt} lang={lang} /> : isLoading ? <Loading pad lang={lang} />
        : data ? <Quiet>{tr(lang, 'appointmentNotFound')}</Quiet> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
    </Screen>
  )
}

// Moving and cancelling a booking, from its own page and from Notifications.
function useBookingChange(appt: Appointment, lang: string, first: 'move' | 'cancel' | null = null, onClose?: () => void) {
  const queryClient = useQueryClient()
  const { data: b } = useBusiness(appt.businessSlug)
  const [sheet, setSheet] = useState(first), [busy, setBusy] = useState(false)
  const close = () => { setSheet(null); onClose?.() }
  const url = `/customer/appointments/${appt.id}`

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      await Promise.all([['my-bookings'], ['notifications', 'customer'], ['app-chats', 'customer']].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
      close()
      toast(done)
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  async function cancel() {
    await run(() => customerApi.post(`${url}/cancel`), tr(lang, 'savedT'))
    // With owner approval on it is only a request; the refreshed booking says which.
    const now = queryClient.getQueryData<Appointment[]>(['my-bookings', 'all'])?.find((a) => a.id === appt.id)
    if (now?.status === 'CANCELLATION_PENDING') toast(tr(lang, 'didAsk'))
    else if (now?.status === 'CANCELLED') toast(tr(lang, 'didCancel'))
  }
  const sheets = (
    <>
      {sheet === 'cancel' && (
        <Sheet title={tr(lang, 'cancelConfirm')} onClose={close}>
          <B c="a-btn lg stop" disabled={busy} onPress={() => void cancel()}>{tr(lang, 'confirmCancelYes')}</B>
          <B c="a-btn lg soft" onPress={close}>{tr(lang, 'confirmCancelNo')}</B>
        </Sheet>
      )}
      {sheet === 'move' && <Move appt={appt} lang={lang} busy={busy} open={(iso) => b?.openDates?.includes(iso) ?? true} onClose={close}
        onPick={(date, startTime) => void run(() => customerApi.patch(`${url}/reschedule`, { date, startTime }), tr(lang, 'didMove'))} />}
    </>
  )
  return { b, url, busy, run, open: setSheet, sheets }
}

// Only the move or cancel sheet of one booking.
type ChangeProps = { action: 'move' | 'cancel'; lang: string; onClose: () => void }
export function BookingChange({ id, ...rest }: ChangeProps & { id: string }) {
  const { data = [], refetch } = useBookings('all')
  const appt = data.find((a) => a.id === id)
  // The booking may be newer than this list. Asked once, when it opens.
  useEffect(() => {
    if (!appt) void refetch().then((r) => { if (!r.data?.some((a) => a.id === id)) { toast(tr(rest.lang, 'loadFail')); rest.onClose() } })
  }, [])
  return appt ? <ChangeSheet appt={appt} {...rest} /> : null
}
function ChangeSheet({ appt, action, lang, onClose }: ChangeProps & { appt: Appointment }) { return useBookingChange(appt, lang, action, onClose).sheets }

function Detail({ appt, lang }: { appt: Appointment; lang: string }) {
  const go = useGo()
  const [note, setNote] = useState(appt.notes ?? '')
  const { b, url, busy, run, open: setSheet, sheets } = useBookingChange(appt, lang)
  const [ways, setWays] = useState<At | null>(null)
  const confirmed = appt.status === 'CONFIRMED', late = confirmed && appt.canChange === false, cut = appt.cancelHoursBefore
  return (
    <Body>
      <Ticket date={appt.date} time={appt.startTime} title={appt.businessName} sub={dots(itemName(appt.item, lang), meta(appt.item, lang))} status={appt.status} off={!isOpen(appt)} lang={lang} />
      <V c="a-rows">
        {confirmed && !late && appt.canBook !== false && <Row icon="cal" title={tr(lang, 'rescheduleAppointment')} onPress={() => setSheet('move')} />}
        {appt.takesMessages !== false && <Row icon="chat" title={tr(lang, 'message')} onPress={() => go(`/account/chats/${appt.businessSlug}`)} />}
        {b && hasPlace(b) && <Row icon="pin" title={tr(lang, 'directions')} onPress={setWays} />}
        {confirmed && <AddToCalendar row date={appt.date} start={appt.startTime} end={appt.endTime} item={appt.item} business={appt.businessName} place={[b?.addressLine, b?.city].filter(Boolean).join(', ')} lang={lang} />}
      </V>
      {ways && b && <Menu at={ways} label={tr(lang, 'directions')} onClose={() => setWays(null)} items={waysTo(b)} />}
      {confirmed ? (
        <V c="a-card">
          <Area label={tr(lang, 'notesLabel')} rows={2} value={note} maxLength={500} onChange={setNote} />
          {note !== (appt.notes ?? '') && <B c="a-btn link" disabled={busy} onPress={() => void run(() => customerApi.patch(`${url}/notes`, { notes: note }), tr(lang, 'noteSaved'))}>{tr(lang, 'saveNote')}</B>}
        </V>
      ) : appt.notes && <V c="a-card"><T c="a-mu">{tr(lang, 'notesLabel')}</T><T auto>{appt.notes}</T></V>}
      {appt.photoUrl && <V c="a-card gap-3"><T c="font-semibold">{tr(lang, 'referencePhoto')}</T><Photo url={appt.photoUrl} h={320} contain label={tr(lang, 'referencePhoto')} /></V>}
      {confirmed && appt.item.photoMode && appt.item.photoMode !== 'None' && (
        <PhotoPick slug={appt.businessSlug} item={appt.item} lang={lang} title={tr(lang, 'changePhoto')} value={{ gallery: appt.item.galleryPhotos?.find((p) => p.url === appt.photoUrl)?.id }}
          onChange={(v) => void run(() => customerApi.patch(`${url}/photo`, v.gallery ? { galleryPhotoId: v.gallery } : { customerPhotoUrl: v.upload }), tr(lang, 'photoAdded'))} />
      )}
      {confirmed && !!cut && <T c="a-mu px-1">{tr(lang, late ? 'cutOver' : 'cutNote').replace('{t}', cutText(cut, lang))}</T>}
      {confirmed && !late && <B c="a-btn danger lg" onPress={() => setSheet('cancel')}>{tr(lang, 'cancelAppointment')}</B>}
      {appt.status === 'COMPLETED' && <B c="a-btn lg" onPress={() => go(`/${appt.businessSlug}#reviews`)}>{tr(lang, 'leaveReview')}</B>}
      {!isOpen(appt) && <B c="a-btn lg soft" onPress={() => go(`/${appt.businessSlug}/book?itemId=${appt.item.id}`)}>{tr(lang, 'again')}</B>}
      {sheets}
    </Body>
  )
}

function Move({ appt, lang, busy, open, onClose, onPick }: { appt: Appointment; lang: string; busy: boolean; open: (iso: string) => boolean; onClose: () => void; onPick: (date: string, time: string) => void }) {
  const [date, setDate] = useState(appt.date.slice(0, 10)), [time, setTime] = useState('')
  const { data, isLoading, isError, refetch } = useQuery<{ slots: { start: string }[]; isBlocked?: boolean }>({
    queryKey: ['reschedule-slots', appt.id, date],
    // Without this booking itself, so it doesn't block the times next to it.
    queryFn: () => customerApi.get(`/${appt.businessSlug}/availability?date=${date}&itemId=${appt.item.id}&excludeAppointmentId=${appt.id}&token=${appt.cancelToken}`).then((r) => r.data),
  })
  const slots = data?.slots ?? []
  return (
    <Sheet title={tr(lang, 'rescheduleAppointment')} onClose={onClose} foot={<B c="a-btn lg" disabled={!time || busy} onPress={() => onPick(date, time)}>{time ? `${tr(lang, 'rescheduleAppointment')}: ${when(date, time, lang)}` : tr(lang, 'pickOne')}</B>}>
      <DayPick lang={lang} value={date} open={open} onPick={(d) => { setDate(d); setTime('') }} />
      <View>
        {isLoading ? <Loading lang={lang} /> : isError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : slots.length === 0 ? <Quiet c="py-6">{tr(lang, data?.isBlocked ? 'closedByOwner' : 'noTimes')}</Quiet>
          : <Times slots={slots} lang={lang}>{(s) => <B c="a-slot" on={time === s.start} onPress={() => setTime(s.start)}>{ltr(s.start)}</B>}</Times>}
      </View>
    </Sheet>
  )
}
