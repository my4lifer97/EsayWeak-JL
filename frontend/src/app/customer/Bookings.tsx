import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiError } from '../../lib/apiError'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import { mediaUrl } from '../../lib/media'
import Chat, { EndTalk, useChatPage, type Notice, type NoticeAction } from '../shared/Chat'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, Head, LoadFailed, Loading, Row, Sheet, toast } from '../ui'
import { dayName, rememberSide } from '../util'
import { itemName } from '../../lib/i18n'
import { hasPlace, Hours, meta, openMap, Place } from './Business'
import { PhotoPick } from './Book'
import { isOpen, useBookings, useBusiness, useFollowed, type Appointment } from './data'
import { BookingCard, BookingHead, BusinessCard, DayStrip, Empty, When } from './parts'

export function Bookings() {
  const { language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming')
  const { data = [], isLoading, isLoadingError, refetch } = useBookings('all')
  // A booking earlier today is over: it belongs under Past.
  const rows = tab === 'upcoming'
    ? data.filter(isOpen).sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
    : data.filter((a) => !isOpen(a)).sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))
  return (
    <div className="a-screen">
      <Head lang={lang} back="/account/home" title={tr(lang, 'myBookingsTitle')} />
      <div className="a-body">
        <div className="a-seg">
          {(['upcoming', 'past'] as const).map((k) => <button key={k} type="button" className={`a-chip ${tab === k ? 'on' : ''}`} aria-pressed={tab === k} onClick={() => setTab(k)}>{tr(lang, k)}</button>)}
        </div>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : rows.length === 0 ? <Empty title={tr(lang, tab === 'past' ? 'noPastBookings' : 'freeDay')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse')}>{tr(lang, 'findPlace')}</button>} />
          : rows.map((a) => <BookingCard key={a.id} appt={a} lang={lang} />)}
      </div>
    </div>
  )
}

export function Booking() {
  const { id } = useParams()
  const { language: lang } = useCustomerAuth()
  const { data, isLoading, refetch } = useBookings('all')
  const appt = data?.find((a) => a.id === id)
  return (
    <div className="a-screen">
      <Head lang={lang} back="/account/bookings" title={tr(lang, 'yourAppointment')} />
      {appt ? <Detail key={appt.id} appt={appt} lang={lang} /> : isLoading ? <Loading lang={lang} />
        : data ? <p className="a-mu text-center py-10">{tr(lang, 'appointmentNotFound')}</p> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
    </div>
  )
}

// Moving and cancelling a booking, from its own page and from the chat.
function useBookingChange(appt: Appointment | undefined, lang: string) {
  const queryClient = useQueryClient()
  const { data: b } = useBusiness(appt?.businessSlug ?? '', !!appt)
  const [sheet, setSheet] = useState<'move' | 'cancel' | null>(null)
  const [busy, setBusy] = useState(false)
  const url = `/customer/appointments/${appt?.id}`

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      await Promise.all([['my-bookings'], ['app-chat', 'customer'], ['app-chats', 'customer']].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
      setSheet(null)
      toast(done)
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }

  async function cancel() {
    await run(() => customerApi.post(`${url}/cancel`), tr(lang, 'savedT'))
    // With owner approval on it is only a request; the refreshed booking says which.
    const now = queryClient.getQueryData<Appointment[]>(['my-bookings', 'all'])?.find((a) => a.id === appt?.id)
    if (now?.status === 'CANCELLATION_PENDING') toast(tr(lang, 'didAsk'))
    else if (now?.status === 'CANCELLED') toast(tr(lang, 'didCancel'))
  }

  const sheets = appt && (
    <>
      {sheet === 'cancel' && (
        <Sheet title={tr(lang, 'cancelConfirm')} onClose={() => setSheet(null)}>
          <button type="button" className="a-btn lg" style={{ background: '#b3362a', color: '#fff' }} disabled={busy} onClick={() => void cancel()}>{tr(lang, 'confirmCancelYes')}</button>
          <button type="button" className="a-btn lg soft" onClick={() => setSheet(null)}>{tr(lang, 'confirmCancelNo')}</button>
        </Sheet>
      )}
      {sheet === 'move' && <Move appt={appt} lang={lang} busy={busy} open={(iso) => b?.openDates?.includes(iso) ?? true} onClose={() => setSheet(null)}
        onPick={(date, startTime) => void run(() => customerApi.patch(`${url}/reschedule`, { date, startTime }), tr(lang, 'didMove'))} />}
    </>
  )
  return { b, url, busy, run, open: setSheet, sheets }
}

function Detail({ appt, lang }: { appt: Appointment; lang: string }) {
  const navigate = useNavigate()
  const [note, setNote] = useState(appt.notes ?? '')
  const { b, url, busy, run, open: setSheet, sheets } = useBookingChange(appt, lang)
  const confirmed = appt.status === 'CONFIRMED'

  const actions = [
    ...(confirmed ? [['cal', 'rescheduleAppointment', () => setSheet('move')] as const] : []),
    ['chat', 'message', () => navigate(`/account/chats/${appt.businessSlug}`)] as const,
    ...(b && hasPlace(b) ? [['pin', 'directions', () => openMap(b)] as const] : []),
  ]
  return (
    <div className="a-body">
      <div className="a-card">
        <BookingHead appt={appt} lang={lang} />
        <When date={appt.date} time={appt.startTime} lang={lang} className="text-[22px] font-bold mt-3.5" />
        <div className="a-mu mt-1">{meta(appt.item, lang)}</div>
      </div>
      <div className="flex gap-2.5">
        {actions.map(([icon, label, go]) => (
          <button key={label} type="button" onClick={go} className="a-card flex-1 flex flex-col items-center gap-2 text-center" style={{ padding: '14px 6px' }}><Icon n={icon} className="a-ac" /><span className="text-sm font-medium">{tr(lang, label)}</span></button>
        ))}
      </div>
      {confirmed ? (
        <form className="a-card" onSubmit={(e) => { e.preventDefault(); void run(() => customerApi.patch(`${url}/notes`, { notes: note }), tr(lang, 'noteSaved')) }}>
          <label className="a-label" htmlFor="b-note">{tr(lang, 'notesLabel')}</label>
          <textarea id="b-note" rows={2} className="a-input resize-none" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          {note !== (appt.notes ?? '') && <button type="submit" className="a-btn link" disabled={busy}>{tr(lang, 'saveNote')}</button>}
        </form>
      ) : appt.notes && <div className="a-card"><span className="a-mu block">{tr(lang, 'notesLabel')}</span><span className="wrap-anywhere">{appt.notes}</span></div>}
      {appt.photoUrl && (
        <div className="a-card"><div className="font-semibold mb-3">{tr(lang, 'referencePhoto')}</div><img src={mediaUrl(appt.photoUrl)} alt={tr(lang, 'referencePhoto')} className="w-full max-h-[50vh] rounded-[20px] object-contain" /></div>
      )}
      {confirmed && appt.item.photoMode && appt.item.photoMode !== 'None' && (
        <PhotoPick slug={appt.businessSlug} item={appt.item} lang={lang} title={tr(lang, 'changePhoto')} value={{ gallery: appt.item.galleryPhotos?.find((p) => p.url === appt.photoUrl)?.id }}
          onChange={(v) => void run(() => customerApi.patch(`${url}/photo`, v.gallery ? { galleryPhotoId: v.gallery } : { customerPhotoUrl: v.upload }), tr(lang, 'photoAdded'))} />
      )}
      {confirmed && <button type="button" className="a-btn danger lg" onClick={() => setSheet('cancel')}>{tr(lang, 'cancelAppointment')}</button>}
      {appt.status === 'COMPLETED' && <button type="button" className="a-btn lg" onClick={() => navigate(`/${appt.businessSlug}#reviews`)}>{tr(lang, 'leaveReview')}</button>}
      {!isOpen(appt) && <button type="button" className="a-btn lg soft" onClick={() => navigate(`/${appt.businessSlug}/book?itemId=${appt.item.id}`)}>{tr(lang, 'again')}</button>}

      {sheets}
    </div>
  )
}

function Move({ appt, lang, busy, open, onClose, onPick }: {
  appt: Appointment; lang: string; busy: boolean; open: (iso: string) => boolean; onClose: () => void; onPick: (date: string, time: string) => void
}) {
  const [date, setDate] = useState(appt.date.slice(0, 10))
  const [time, setTime] = useState('')
  const { data, isLoading, isError, refetch } = useQuery<{ slots: { start: string }[]; isBlocked?: boolean }>({
    queryKey: ['reschedule-slots', appt.id, date],
    // Without this booking itself, so it doesn't block the times next to it.
    queryFn: () => customerApi.get(`/${appt.businessSlug}/availability?date=${date}&itemId=${appt.item.id}&excludeAppointmentId=${appt.id}&token=${appt.cancelToken}`).then((r) => r.data),
  })
  const slots = data?.slots ?? []
  return (
    <Sheet title={tr(lang, 'rescheduleAppointment')} onClose={onClose}>
      <DayStrip days={60} lang={lang} value={date} open={open} onPick={(d) => { setDate(d); setTime('') }} />
      {isLoading ? <Loading lang={lang} /> : isError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
        : slots.length === 0 ? <p className="a-mu text-center py-6">{tr(lang, data?.isBlocked ? 'closedByOwner' : 'noTimes')}</p>
        : <div className="a-slots">{slots.map((s) => <button key={s.start} type="button" dir="ltr" className={`a-slot ${time === s.start ? 'on' : ''}`} aria-pressed={time === s.start} onClick={() => setTime(s.start)}>{s.start}</button>)}</div>}
      <button type="button" className="a-btn lg" disabled={!time || busy} onClick={() => onPick(date, time)}>{time ? <>{tr(lang, 'rescheduleAppointment')}: {dayName(date, lang)}, <bdi dir="ltr">{time}</bdi></> : tr(lang, 'pickOne')}</button>
    </Sheet>
  )
}

export function Following() {
  const { language: lang } = useCustomerAuth()
  const { data = [], isLoading, isLoadingError, refetch } = useFollowed()
  return (
    <div className="a-screen">
      <Head lang={lang} back="/account/me" title={tr(lang, 'followedBusinesses')} />
      <div className="a-body">
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Empty title={tr(lang, 'noFollowedYet')} /> : data.map((b) => <BusinessCard key={b.slug} b={{ ...b, isFollowed: true }} lang={lang} />)}
      </div>
    </div>
  )
}

// What was typed but not sent, per chat, so leaving the screen doesn't lose it.
const drafts = new Map<string, string>()

export function Thread() {
  const { slug = '' } = useParams()
  const { user, language: lang } = useCustomerAuth()
  const draftKey = `${user?.id} ${slug}`
  const navigate = useNavigate()
  const { data: b } = useBusiness(slug)
  const { data: all = [] } = useBookings('all')
  const mine = all.filter((a) => a.businessSlug === slug && isOpen(a)).sort((x, y) => (x.date + x.startTime).localeCompare(y.date + y.startTime))
  const next = mine[0]
  const queryClient = useQueryClient()
  const [about, setAbout] = useState<string>()
  const change = useBookingChange(all.find((a) => a.id === about), lang)
  const [menu, setMenu] = useState<'mine' | 'prices' | 'place' | 'end' | null>(null)
  const services = b?.items ?? []

  async function onNotice(n: Notice, action: NoticeAction | null) {
    if (action === 'coming') await change.run(() => customerApi.post(`/customer/appointments/${n.appointmentId}/attendance`), tr(lang, 'comingT'))
    else if (action === 'move' || action === 'cancel') {
      // The booking may be newer than this list.
      if (!all.some((a) => a.id === n.appointmentId)) await queryClient.refetchQueries({ queryKey: ['my-bookings', 'all'] })
      setAbout(n.appointmentId!)
      change.open(action)
    } else if (n.url) navigate(n.url)
    else if (n.appointmentId) navigate(`/account/bookings/${n.appointmentId}`)
  }
  const [draft, setDraft] = useState(() => drafts.get(draftKey) ?? '')
  const base = `/customer/chats/${slug}`
  const talk = useChatPage(customerApi, 'customer', base).data?.talk
  return (
    <div className="a-screen" style={{ paddingBottom: 0 }}>
      <Head lang={lang} back="/account/chats" title={
        <button type="button" className="flex items-center gap-3 text-start" onClick={() => navigate(`/${slug}`)}>
          <Avatar name={b?.name ?? ' '} url={b?.logo} s={44} /><span className="min-w-0"><span className="block text-[17px] font-semibold wrap-anywhere">{b?.name}</span><span className="block a-mu font-normal">{tr(lang, 'owner')}</span></span>
        </button>} />
      <Chat http={customerApi} base={base} files="/customer/chats/attachments" side="customer" name={b?.name ?? ''} lang={lang} quick={['cq1', 'cq2', 'cq3']} onNotice={onNotice}
        tools={[
          ...(b?.acceptsBookings !== false ? [{ icon: 'plus', label: 'mBook', onClick: () => navigate(`/${slug}/book`) } as const] : []),
          { icon: 'cal', label: 'mMine', onClick: () => setMenu('mine') },
          { icon: 'list', label: 'mPrices', onClick: () => setMenu('prices') },
          { icon: 'pin', label: 'mPlace', onClick: () => setMenu('place') },
          ...(talk === 'open' ? [{ icon: 'x', label: 'endTalk', onClick: () => setMenu('end') } as const] : []),
        ]}
        draft={draft} onDraft={(v) => { setDraft(v); drafts.set(draftKey, v) }}
        top={next && <Attached date={next.date} time={next.startTime} sub={itemName(next.item, lang)} lang={lang} onClick={() => navigate(`/account/bookings/${next.id}`)} />} />
      {change.sheets}
      {menu === 'end' && <EndTalk http={customerApi} base={base} side="customer" lang={lang} onClose={() => setMenu(null)} />}
      {menu === 'mine' && (
        <Sheet title={tr(lang, 'mMine')} onClose={() => setMenu(null)}>
          {mine.length === 0 ? <p className="a-mu m-0">{tr(lang, 'noneHere')}</p> : mine.map((a) => <BookingCard key={a.id} appt={a} lang={lang} />)}
        </Sheet>
      )}
      {menu === 'prices' && (
        <Sheet title={tr(lang, 'mPrices')} onClose={() => setMenu(null)}>
          <div className="-mx-4">
            {services.map((s) => <Row key={s.id} title={itemName(s, lang)} sub={meta(s, lang)} onClick={s.isBookable && b?.acceptsBookings !== false ? () => navigate(`/${slug}/book?itemId=${s.id}`) : undefined} />)}
          </div>
        </Sheet>
      )}
      {menu === 'place' && b && (
        <Sheet title={tr(lang, 'mPlace')} onClose={() => setMenu(null)}>
          <Hours b={b} lang={lang} />
          <Place b={b} lang={lang} />
        </Sheet>
      )}
    </div>
  )
}

export function Attached({ date, time, sub, lang, onClick }: { date: string; time: string; sub: string; lang: string; onClick: () => void }) {
  return (
    <button type="button" className="a-hero rounded-[22px] flex items-center gap-3 px-4 py-3 text-start mb-1.5 w-full" onClick={onClick}>
      <Icon n="cal" className="text-[#ff9a62]" />
      <span className="flex-1 min-w-0"><span className="block font-semibold">{dayName(date, lang)}, <bdi dir="ltr">{time}</bdi></span><span className="block text-sm wrap-anywhere" style={{ color: '#c9dedc' }}>{sub}</span></span>
      <Icon n="next" s={18} flip />
    </button>
  )
}

export function DeleteAccount() {
  const { language: lang, isAuthenticated, logout } = useCustomerAuth()
  const navigate = useNavigate()
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  async function remove() {
    setBusy(true)
    try {
      await customerApi.delete('/customer/account')
      rememberSide(null)
      toast(tr(lang, 'deleteAccountDone'))
      void navigate('/', { replace: true, flushSync: true })
      logout()
    } catch (err) { toast(apiError(err) ?? tr(lang, 'deleteAccountFailed')) } finally { setBusy(false) }
  }
  return (
    <div className="a-screen">
      <Head lang={lang} back="/account/me" title={tr(lang, 'deleteAccountTitle')} />
      <div className="a-body">
        <div className="a-card leading-normal"><p className="m-0 mb-3">{tr(lang, 'deleteAccountWhatGoes')}</p><p className="m-0 a-mu">{tr(lang, 'deleteAccountWhatStays')}</p></div>
        {isAuthenticated ? <button type="button" className="a-btn danger lg" onClick={() => setAsk(true)}>{tr(lang, 'deleteAccountButton')}</button>
          : <button type="button" className="a-btn lg" onClick={() => navigate('/login?next=/account/delete')}>{tr(lang, 'deleteAccountSignIn')}</button>}
      </div>
      {ask && (
        <Sheet title={tr(lang, 'deleteAccountConfirm')} onClose={() => setAsk(false)}>
          <button type="button" className="a-btn lg" style={{ background: '#b3362a', color: '#fff' }} disabled={busy} onClick={() => void remove()}>{tr(lang, 'deleteAccountYes')}</button>
          <button type="button" className="a-btn lg soft" onClick={() => setAsk(false)}>{tr(lang, 'confirmCancelNo')}</button>
        </Sheet>
      )}
    </div>
  )
}
