import { useEffect, useRef, useState } from 'react'
import { usePreventRemove } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { itemName } from '../lib/i18n'
import { formatPrice } from '../lib/price'
import { Area, B, Body, Err, Head, Icon, LoadFailed, Loading, ltr, Quiet, Screen, Sheet, T, useEnv, useGo, useQ, V } from '../kit/ui'
import { tr } from '../strings'
import { cutText, dots } from '../util'
import { useBookings, useBusiness, type Business, type Item } from './data'
import { DayPick, Ticket, Times, when } from './parts'
import { PhotoPick, type PhotoChoice } from './PhotoPick'
import { meta, ServiceRow } from './Storefront'
import { AddToCalendar } from './AddToCalendar'

type Slot = { start: string; end: string; available: boolean; appointmentId?: string }
const HOPS = 14 // open days looked through for a free time
type Day = { slots: Slot[]; isBlocked?: boolean; blockedReason?: string | null }

// Booking: service, then day and time, then the last details, then "confirmed".
export default function Book() {
  const slug = useQ().slug ?? ''
  const { language: lang } = useCustomerAuth()
  const { data: b, isLoading, refetch } = useBusiness(slug)
  if (!b) return <Screen head={<Head lang={lang} back={`/${slug}`} />}>{isLoading ? <Loading pad lang={lang} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}</Screen>
  if (b.acceptsBookings === false) return <Screen head={<Head lang={lang} back={`/${slug}`} title={b.name} />}><Quiet c="p-10">{tr(lang, 'bookingUnavailable')}</Quiet></Screen>
  return <Steps b={b} />
}

function Steps({ b }: { b: Business }) {
  const { user, language: lang } = useCustomerAuth()
  const go = useGo(), queryClient = useQueryClient(), { sat } = useEnv()
  // Links from a waitlist or booking message carry the service, and maybe the day and time.
  const q = useQ()
  const items = b.items.filter((i) => i.isBookable)
  const isDay = (iso: string, weekday: number) => (b.openDates ? b.openDates.includes(iso) : b.activeDays.includes(weekday))

  const [item, setItem] = useState<Item | undefined>(() => items.find((i) => i.id === q.itemId) ?? (items.length === 1 ? items[0] : undefined))
  const [date, setDate] = useState(() => (q.date && b.openDates?.includes(q.date) ? q.date : b.openDates?.[0] ?? ''))
  const [slot, setSlot] = useState<Slot>()
  const [step, setStep] = useState<'time' | 'details' | 'done'>('time')
  const [taken, setTaken] = useState<Slot>()
  const [notice, setNotice] = useState(''), [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<PhotoChoice>({})
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [bookedId, setBookedId] = useState<string>()

  // The steps are one screen, so the phone's own back (a swipe, Android's button) goes one step back too, with everything chosen kept.
  const toServices = step === 'time' && !!item && items.length > 1 && !q.itemId
  const stepBack = () => { if (step === 'details') setStep('time'); else { setItem(undefined); setSlot(undefined) } }
  usePreventRemove((step === 'details' && !busy) || toServices, stepBack)

  const day = useQuery<Day>({
    queryKey: ['book-day', b.slug, item?.id, date], enabled: !!item && !!date,
    queryFn: () => customerApi.get(`/${b.slug}/availability/full?date=${date}&itemId=${item!.id}`).then((r) => r.data),
  })
  const { data: mine = [] } = useBookings('upcoming')
  const isMine = (s: Slot) => !!s.appointmentId && mine.some((a) => a.id === s.appointmentId && a.status === 'CONFIRMED')

  // Opens on the first day that still has a free time, so nobody starts on a full one.
  const [hop, setHop] = useState(q.date ? HOPS : 0)
  const [moved, setMoved] = useState(false) // the first days were full
  useEffect(() => {
    if (!day.data || hop >= HOPS) return
    if (day.data.slots.some((s) => s.available)) { setMoved(hop > 0); setHop(HOPS); return }
    const next = b.openDates?.find((d) => d > date)
    if (next && hop < HOPS - 1) { setHop(hop + 1); setDate(next) }
    else { setHop(HOPS); setDate(b.openDates?.[0] ?? date) }
  }, [day.data])
  const went = useRef(false)
  const searching = hop < HOPS && !!day.data
  // The offered time from the link, chosen if it is still free.
  useEffect(() => {
    const s = date === q.date && q.time ? day.data?.slots.find((x) => x.start === q.time && x.available) : undefined
    if (!s) return
    setSlot((now) => now ?? s)
    // From "first free time": only the last details are left. Once, so going back shows the times.
    if (q.go && !went.current) { went.current = true; setStep('details') }
  }, [day.data])

  if (!item) {
    return <Screen head={<Head lang={lang} back={`/${b.slug}`} title={tr(lang, 'pickSvc')} />}><Body>{items.map((i, n) => <ServiceRow key={i.id} item={i} type={b.businessTypeKey} n={n} lang={lang} onPress={() => setItem(i)} />)}</Body></Screen>
  }
  // The ticket fills in as they choose.
  const ticket = (onPress?: () => void) => <Ticket date={date} time={slot?.start} title={itemName(item, lang)} sub={dots(b.name, meta(item, lang))} lang={lang} onPress={onPress} />
  const photoOk = item.photoMode === 'None' || !!photo.gallery || !!photo.upload

  async function confirm() {
    if (!item || !slot || !user) return
    setBusy(true); setError('')
    try {
      const { data } = await customerApi.post(`/${b.slug}/appointments`, {
        itemId: item.id, date, startTime: slot.start,
        customerName: user.name, customerFamilyName: user.familyName, customerPhone: user.phone, notes: notes || undefined,
        galleryPhotoId: photo.gallery, customerPhotoUrl: photo.upload,
      })
      setBookedId((data as { appointmentId?: string }).appointmentId)
      void queryClient.invalidateQueries({ queryKey: ['my-bookings'] })
      setStep('done')
    } catch (err) {
      if ((err as { response?: { data?: { slotTaken?: boolean } } }).response?.data?.slotTaken) {
        // Someone else was faster: back to the times, refreshed.
        setSlot(undefined); setNotice(tr(lang, 'slotJustTaken')); setStep('time')
        void day.refetch()
      } else setError(apiError(err) ?? tr(lang, 'bookingFailed'))
    } finally { setBusy(false) }
  }

  if (step === 'done' && slot) {
    const toBooking = () => go(bookedId ? `/account/bookings/${bookedId}` : '/account/bookings', true)
    return (
      <Screen>
        <V c="my-auto gap-4 px-5" s={{ paddingTop: 18 + sat }}>
          <Icon n="check" s={64} c="a-ac -ms-2" />
          <T c="text-[34px] font-bold leading-tight" role="heading">{tr(lang, 'bookingSuccessTitle')}</T>
          <T c="leading-snug text-muted">{tr(lang, 'doneNote')}</T>
          <V c="my-2">{ticket(toBooking)}</V>
          <B c="a-btn lg" onPress={toBooking}>{tr(lang, 'seeBooking')}</B>
          <AddToCalendar date={date} start={slot.start} end={slot.end} item={item} business={b.name} place={[b.addressLine, b.city].filter(Boolean).join(', ')} lang={lang} />
          <B c="a-btn link" onPress={() => go('/account/home', true)}>{tr(lang, 'toHome')}</B>
        </V>
      </Screen>
    )
  }
  if (step === 'details' && slot) {
    return (
      <Screen head={<Head lang={lang} back={stepBack} title={tr(lang, 'lastStep')} />} bar={<B c="a-btn lg flex-1" disabled={busy || !photoOk} onPress={() => void confirm()}>{busy ? '…' : tr(lang, 'confirm')}</B>}>
        <Body>
          {ticket()}
          {item.photoMode !== 'None' && <PhotoPick slug={b.slug} item={item} lang={lang} value={photo} onChange={setPhoto} />}
          <V c="a-card"><Area label={tr(lang, 'notes')} value={notes} maxLength={500} placeholder={tr(lang, 'notesPlaceholder')} onChange={setNotes} /></V>
          {!!b.cancelHoursBefore && <T c="a-mu px-1">{tr(lang, 'cutNote').replace('{t}', cutText(b.cancelHoursBefore, lang))}</T>}
          <Err>{error}</Err>
        </Body>
      </Screen>
    )
  }
  const slots = day.data?.slots ?? []
  return (
    <Screen head={<Head lang={lang} back={toServices ? stepBack : `/${b.slug}`} title={tr(lang, 'selectTime')} />}
      bar={<>
        <V c="flex-1">{slot ? <><T c="font-semibold">{when(date, slot.start, lang)}</T><T c="a-mu">{item.price !== null ? formatPrice(item.price) : ''}</T></> : <T c="a-mu">{tr(lang, 'pickOne')}</T>}</V>
        <B c="a-btn" disabled={!slot} onPress={() => setStep('details')}>{tr(lang, 'cont')}</B>
      </>}>
      <Body>
        {!!date && ticket()}
        <DayPick lang={lang} value={date} open={isDay} onPick={(d) => { setHop(HOPS); setMoved(false); setDate(d); setSlot(undefined); setNotice('') }} />
        {moved && <Quiet c="mt-3">{tr(lang, 'firstFree')}</Quiet>}
        <Err>{notice}</Err>
        {!date ? <Quiet c="py-8">{tr(lang, 'noTimes')}</Quiet>
          : day.isLoading || searching ? <Loading lang={lang} />
          : day.isError ? <LoadFailed lang={lang} onRetry={() => void day.refetch()} />
          : slots.length === 0 ? <V c="py-8 gap-1"><Quiet c="">{tr(lang, day.data?.isBlocked ? 'closedByOwner' : 'noTimes')}</Quiet>{day.data?.blockedReason && <Quiet c="">{day.data.blockedReason}</Quiet>}</V>
          : (
            <Times slots={slots} lang={lang}>
              {(s) => {
                const own = !s.available && isMine(s), on = slot?.start === s.start
                return <B c={`a-slot ${on ? '' : own ? 'mine' : s.available ? '' : 'taken'}`} on={on} label={s.available ? s.start : `${s.start} ${tr(lang, own ? 'mySlot' : 'booked')}`}
                  onPress={() => (s.available ? setSlot(s) : own ? go(`/account/bookings/${s.appointmentId}`) : setTaken(s))}>{ltr(s.start)}</B>
              }}
            </Times>
          )}
        {b.waitlistEnabled && slots.some((s) => !s.available) && <T c="a-mu px-1">{tr(lang, 'takenHint')}</T>}
      </Body>
      {taken && <Taken b={b} item={item} date={date} slot={taken} lang={lang} onClose={() => setTaken(undefined)} onMoved={() => void day.refetch()} />}
    </Screen>
  )
}

function Taken({ b, item, date, slot, lang, onClose, onMoved }: { b: Business; item: Item; date: string; slot: Slot; lang: string; onClose: () => void; onMoved: () => void }) {
  const [state, setState] = useState<'ask' | 'busy' | 'joined'>('ask'), [error, setError] = useState('')
  async function join() {
    setState('busy'); setError('')
    try {
      await customerApi.post(`/${b.slug}/waitlist/${slot.appointmentId}`, null, { params: { date, startTime: slot.start, itemId: item.id } })
      setState('joined')
    } catch (err) {
      if ((err as { response?: { data?: { slotChanged?: boolean } } }).response?.data?.slotChanged) onMoved()
      setError(apiError(err) ?? tr(lang, 'waitlistJoinFailed')); setState('ask')
    }
  }
  const can = b.waitlistEnabled && !!slot.appointmentId
  return (
    <Sheet title={tr(lang, 'slotBookedTitle')} onClose={onClose}>
      <T c="text-lg font-semibold">{when(date, slot.start, lang)}</T>
      <T c="a-mu" role="status">{tr(lang, state === 'joined' ? 'joined' : can ? 'slotBookedBody' : 'waitlistNotAvailable')}</T>
      <Err>{error}</Err>
      {can && state !== 'joined' && <B c="a-btn lg" disabled={state === 'busy'} onPress={() => void join()}>{tr(lang, 'joinWaitlist')}</B>}
      <B c="a-btn lg soft" onPress={onClose}>{tr(lang, state === 'joined' ? 'close' : 'chooseAnother')}</B>
    </Sheet>
  )
}
