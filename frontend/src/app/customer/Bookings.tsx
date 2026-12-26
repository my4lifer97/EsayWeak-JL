import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiError } from '../../lib/apiError'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import { mediaUrl } from '../../lib/media'
import Chat, { EndTalk, useChatPage, type Notice, type NoticeAction } from '../shared/Chat'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, Head, LoadFailed, Loading, Row, Sheet, StatusBadge, toast } from '../ui'
import { dayName, dots, rememberSide } from '../util'
import { formatDay } from '../../lib/dateLocale'
import { itemName } from '../../lib/i18n'
import { formatPrice } from '../../lib/price'
import { Hours, meta, Place } from './Business'
import { hasPlace, openMap } from './place'
import { ItemArt } from './Storefront'
import { PhotoPick } from './Book'
import { isOpen, useBookings, useBusiness, useFollowed, type Appointment } from './data'
import { BookingTicket, BusinessTile, DayPick, Nothing, Ticket, Times } from './parts'

const FILTERS = [['all', 'all'], ['upcoming', 'fUpcoming'], ['waiting', 'fWaiting'], ['cancelled', 'fCancelled'], ['done', 'fDone']] as const
type Filter = (typeof FILTERS)[number][0]

export function Bookings() {
  const { language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  // In the address, so Back from a booking returns to the same list.
  const [params, setParams] = useSearchParams()
  const filter = (FILTERS.find(([k]) => k === params.get('show'))?.[0] ?? 'all') as Filter
  const [past, setPast] = useState(false)
  const { data = [], isLoading, isLoadingError, refetch } = useBookings('all')
  const at = (a: Appointment) => a.date + a.startTime
  // A booking earlier today is over: it belongs with the past visits.
  const coming = data.filter(isOpen).sort((a, b) => at(a).localeCompare(at(b)))
  const over = data.filter((a) => !isOpen(a)).sort((a, b) => at(b).localeCompare(at(a)))
  const rows = filter === 'cancelled' ? over.filter((a) => a.status === 'CANCELLED') : filter === 'done' ? over.filter((a) => a.status === 'COMPLETED')
    : filter === 'waiting' ? coming.filter((a) => a.status === 'CANCELLATION_PENDING') : coming
  const list = (some: Appointment[]) => <ul className="a-visits">{some.map((a) => <Visit key={a.id} a={a} lang={lang} />)}</ul>
  return (
    <div className="a-screen tabbed">
      <Head lang={lang} mid title={tr(lang, 'myBookingsTitle')} />
      <div className="a-body">
        <div className="a-chips">
          {FILTERS.map(([k, label]) => <button key={k} type="button" className={`a-chip ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setParams(k === 'all' ? {} : { show: k }, { replace: true })}>{tr(lang, label)}</button>)}
        </div>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} /> : (
          <>
            {filter === 'all' && over.length > 0 && (
              <button type="button" className="a-fold" aria-expanded={past} onClick={() => setPast(!past)}><Icon n="next" s={16} className={past ? 'open' : ''} />{tr(lang, 'before')}<span className="a-count">{over.length}</span></button>
            )}
            {filter === 'all' && past && list([...over].reverse())}
            {filter === 'all' && <div className="a-today"><b className="a-ac font-semibold">{tr(lang, 'today')}</b><span className="text-muted">{formatDay(new Date(), lang, 'short')}</span></div>}
            {rows.length > 0 ? list(rows)
              : filter === 'cancelled' || filter === 'done' ? <Nothing icon="cal" title={tr(lang, 'noneThere')} />
              : filter === 'waiting' ? <Nothing icon="wait" title={tr(lang, 'noneWait')} sub={tr(lang, 'noneWaitSub')} />
              : <Nothing icon="cal" title={tr(lang, 'noneUp')} sub={tr(lang, 'noneUpSub')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse')}><Icon n="plus" s={20} />{tr(lang, 'bookNow')}</button>} />}
          </>
        )}
      </div>
    </div>
  )
}

// One booking on the line of visits: when, a picture, what and where (`here`: on that business's own page).
export function Visit({ a, lang, here }: { a: Appointment; lang: string; here?: boolean }) {
  const navigate = useNavigate()
  const { data: b } = useBusiness(a.businessSlug)
  const off = a.status === 'CANCELLED'
  return (
    <li className={off ? 'off' : a.status === 'COMPLETED' ? 'done' : ''}>
      <button type="button" onClick={() => navigate(`/account/bookings/${a.id}`)}>
        <span className="when"><span>{dayName(a.date, lang).split(/[,،]/)[0]}</span><bdi dir="ltr" className="font-semibold">{a.date.slice(8, 10)}/{a.date.slice(5, 7)}</bdi><bdi dir="ltr" className="a-ac">{a.startTime}</bdi></span>
        <span className="a-thumb"><ItemArt item={{ galleryPhotos: a.item.galleryPhotos ?? [] }} type={b?.businessTypeKey} n={a.item.id.charCodeAt(0)} mark={26} /></span>
        <span className="flex-1 min-w-0"><span className={`block font-semibold wrap-anywhere ${off ? 'line-through' : ''}`}>{itemName(a.item, lang)}</span>{!here && <span className="block a-mu wrap-anywhere">{a.businessName}</span>}
          {a.status !== 'COMPLETED' && <span className="block mt-1"><StatusBadge lang={lang} status={a.status} /></span>}</span>
        {a.item.price !== null && <bdi className="a-ac font-semibold">{formatPrice(a.item.price)}</bdi>}
      </button>
    </li>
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
          <button type="button" className="a-btn lg" style={{ background: 'var(--danger)', color: '#fff' }} disabled={busy} onClick={() => void cancel()}>{tr(lang, 'confirmCancelYes')}</button>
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
      <Ticket date={appt.date} time={appt.startTime} title={appt.businessName} sub={dots(itemName(appt.item, lang), meta(appt.item, lang))} status={appt.status} off={!isOpen(appt)} lang={lang} />
      <div className="a-rows">{actions.map(([icon, label, go]) => <Row key={label} icon={icon} title={tr(lang, label)} onClick={go} />)}</div>
      {confirmed ? (
        <form className="a-card" onSubmit={(e) => { e.preventDefault(); void run(() => customerApi.patch(`${url}/notes`, { notes: note }), tr(lang, 'noteSaved')) }}>
          <label className="a-label" htmlFor="b-note">{tr(lang, 'notesLabel')}</label>
          <textarea id="b-note" rows={2} className="a-input resize-none" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          {note !== (appt.notes ?? '') && <button type="submit" className="a-btn link" disabled={busy}>{tr(lang, 'saveNote')}</button>}
        </form>
      ) : appt.notes && <div className="a-card"><span className="a-mu block">{tr(lang, 'notesLabel')}</span><span className="wrap-anywhere">{appt.notes}</span></div>}
      {appt.photoUrl && (
        <div className="a-card"><div className="font-semibold mb-3">{tr(lang, 'referencePhoto')}</div><img src={mediaUrl(appt.photoUrl)} alt={tr(lang, 'referencePhoto')} className="w-full max-h-[50vh] rounded-[var(--r)] object-contain" /></div>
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
      <DayPick lang={lang} value={date} open={open} onPick={(d) => { setDate(d); setTime('') }} />
      {isLoading ? <Loading lang={lang} /> : isError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
        : slots.length === 0 ? <p className="a-mu text-center py-6">{tr(lang, data?.isBlocked ? 'closedByOwner' : 'noTimes')}</p>
        : <Times slots={slots} lang={lang}>{(s) => <button key={s.start} type="button" dir="ltr" className={`a-slot ${time === s.start ? 'on' : ''}`} aria-pressed={time === s.start} onClick={() => setTime(s.start)}>{s.start}</button>}</Times>}
      <div className="a-stick"><button type="button" className="a-btn lg" disabled={!time || busy} onClick={() => onPick(date, time)}>{time ? <>{tr(lang, 'rescheduleAppointment')}: {dayName(date, lang)}, <bdi dir="ltr">{time}</bdi></> : tr(lang, 'pickOne')}</button></div>
    </Sheet>
  )
}

export function Following() {
  const { language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  const { data = [], isLoading, isLoadingError, refetch } = useFollowed()
  return (
    <div className="a-screen">
      <Head lang={lang} back="/account/me" title={tr(lang, 'followedBusinesses')} />
      <div className="a-body">
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="heart" title={tr(lang, 'noFollowedYet')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse')}>{tr(lang, 'findPlace')}</button>} /> : <div className="a-grid">{data.map((b, i) => <BusinessTile key={b.slug} b={{ ...b, isFollowed: true }} n={i} lang={lang} />)}</div>}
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
        <button type="button" className="flex items-center gap-3 text-start max-w-full" onClick={() => navigate(`/${slug}`)}>
          <Avatar name={b?.name ?? ' '} url={b?.logo} s={44} /><span className="min-w-0"><span className="block text-[17px] font-semibold truncate">{b?.name}</span><span className="block a-mu font-normal">{tr(lang, 'owner')}</span></span>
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
          {mine.length === 0 ? <p className="a-mu m-0">{tr(lang, 'noneHere')}</p> : mine.map((a) => <BookingTicket key={a.id} appt={a} lang={lang} />)}
        </Sheet>
      )}
      {menu === 'prices' && (
        <Sheet title={tr(lang, 'mPrices')} onClose={() => setMenu(null)}>
          <div>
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
    <button type="button" className="a-ask flex items-center gap-3 text-start mb-1.5 w-full min-h-[48px]" onClick={onClick}>
      <span className="flex-1 min-w-0"><span className="block font-semibold">{dayName(date, lang)}, <bdi dir="ltr">{time}</bdi></span><span className="block a-mu wrap-anywhere">{sub}</span></span>
      <Icon n="next" s={18} flip className="opacity-60" />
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
          <button type="button" className="a-btn lg" style={{ background: 'var(--danger)', color: '#fff' }} disabled={busy} onClick={() => void remove()}>{tr(lang, 'deleteAccountYes')}</button>
          <button type="button" className="a-btn lg soft" onClick={() => setAsk(false)}>{tr(lang, 'confirmCancelNo')}</button>
        </Sheet>
      )}
    </div>
  )
}
