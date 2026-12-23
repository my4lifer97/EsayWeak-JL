import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiError } from '../../lib/apiError'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import { itemName } from '../../lib/i18n'
import { imageTooLarge } from '../../lib/imageFile'
import { mediaUrl } from '../../lib/media'
import { formatPrice } from '../../lib/price'
import Icon from '../icons'
import { tr } from '../strings'
import { Area, Avatar, Head, Links, LoadFailed, Loading, Sheet } from '../ui'
import { useBookings, useBusiness, type Business, type Item } from './data'
import { meta } from './Business'
import { DayStrip, When } from './parts'

type Slot = { start: string; end: string; available: boolean; appointmentId?: string }
type Day = { slots: Slot[]; isBlocked?: boolean; blockedReason?: string | null }

// Booking: service, then day and time, then the last details, then "confirmed".
export default function Book() {
  const { slug = '' } = useParams()
  const { language: lang } = useCustomerAuth()
  const { data: b, isLoading, refetch } = useBusiness(slug)
  if (!b) return <div className="a-screen"><Head lang={lang} back={`/${slug}`} />{isLoading ? <Loading lang={lang} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}</div>
  if (b.acceptsBookings === false) return <div className="a-screen"><Head lang={lang} back={`/${slug}`} title={b.name} /><p className="a-mu text-center p-10">{tr(lang, 'bookingUnavailable')}</p></div>
  return <Steps b={b} />
}

function Steps({ b }: { b: Business }) {
  const { user, language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // Links from a waitlist or booking message carry the service, and maybe the day and time.
  const [params] = useSearchParams()
  const items = b.items.filter((i) => i.isBookable)
  const isDay = (iso: string, weekday: number) => (b.openDates ? b.openDates.includes(iso) : b.activeDays.includes(weekday))

  const [item, setItem] = useState<Item | undefined>(() => items.find((i) => i.id === params.get('itemId')) ?? (items.length === 1 ? items[0] : undefined))
  const [date, setDate] = useState(() => { const d = params.get('date'); return d && b.openDates?.includes(d) ? d : b.openDates?.[0] ?? '' })
  const [slot, setSlot] = useState<Slot>()
  const [step, setStep] = useState<'time' | 'details' | 'done'>('time')
  const [taken, setTaken] = useState<Slot>()
  const [notice, setNotice] = useState('')
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<{ gallery?: string; upload?: string }>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [bookedId, setBookedId] = useState<string>()

  const day = useQuery<Day>({
    queryKey: ['book-day', b.slug, item?.id, date],
    enabled: !!item && !!date,
    queryFn: () => customerApi.get(`/${b.slug}/availability/full?date=${date}&itemId=${item!.id}`).then((r) => r.data),
  })
  const { data: mine = [] } = useBookings('upcoming')
  const isMine = (s: Slot) => !!s.appointmentId && mine.some((a) => a.id === s.appointmentId && a.status === 'CONFIRMED')

  // The offered time from the link, chosen if it is still free.
  const wanted = params.get('time')
  useEffect(() => {
    const s = date === params.get('date') && wanted ? day.data?.slots.find((x) => x.start === wanted && x.available) : undefined
    if (s) setSlot((now) => now ?? s)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day.data])

  if (!item) {
    return (
      <div className="a-screen">
        <Head lang={lang} back={`/${b.slug}`} title={tr(lang, 'pickSvc')} />
        <div className="a-body">
          {items.map((i) => (
            <button key={i.id} type="button" className="a-card flex items-center gap-3" onClick={() => setItem(i)}>
              <span className="flex-1 min-w-0"><span className="block text-[17px] font-medium wrap-anywhere">{itemName(i, lang)}</span><span className="a-mu">{meta(i, lang)}</span></span>
              <Icon n="next" s={18} flip className="opacity-60" />
            </button>
          ))}
        </div>
      </div>
    )
  }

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
      setBookedId((data as { id?: string }).id)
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
    return (
      <div className="a-hero flex flex-col min-h-[100dvh]" style={{ padding: 'calc(18px + var(--sat)) 20px calc(26px + var(--sab))' }}>
        <Links />
        <div className="mt-auto pt-24 flex flex-col gap-3.5">
          <span className="w-[68px] h-[68px] rounded-full flex items-center justify-center" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}><Icon n="check" s={34} /></span>
          <h1 className="m-0 text-[32px] font-bold leading-tight" role="status">{tr(lang, 'bookingSuccessTitle')}</h1>
          <p className="m-0 text-base leading-snug" style={{ color: '#c9dedc' }}>{tr(lang, 'doneNote')}</p>
          <button type="button" className="a-card text-ink my-1" onClick={() => navigate(bookedId ? `/account/bookings/${bookedId}` : '/account/bookings', { replace: true })}>
            <Summary b={b} item={item} lang={lang} /><When date={date} time={slot.start} lang={lang} className="text-xl font-semibold mt-3" />
          </button>
          <button type="button" className="a-btn lg" onClick={() => navigate(`/account/chats/${b.slug}`, { replace: true })}>{tr(lang, 'message')}</button>
          <button type="button" className="a-btn lg dark" onClick={() => navigate('/account/home', { replace: true })}>{tr(lang, 'toHome')}</button>
        </div>
      </div>
    )
  }

  if (step === 'details' && slot) {
    return (
      <div className="a-screen barred">
        <Head lang={lang} back={() => setStep('time')} title={tr(lang, 'lastStep')} />
        <div className="a-body">
          <div className="a-card"><Summary b={b} item={item} lang={lang} price /><When date={date} time={slot.start} lang={lang} className="text-xl font-semibold mt-3" /></div>
          {item.photoMode !== 'None' && <PhotoPick slug={b.slug} item={item} lang={lang} value={photo} onChange={setPhoto} />}
          <div className="a-card"><Area label={tr(lang, 'notes')} value={notes} maxLength={500} placeholder={tr(lang, 'notesPlaceholder')} onChange={(e) => setNotes(e.target.value)} /></div>
          {error && <p role="alert" className="a-err">{error}</p>}
        </div>
        <Bar><button type="button" className="a-btn lg" disabled={busy || !photoOk} onClick={() => void confirm()}>{busy ? '…' : tr(lang, 'confirm')}</button></Bar>
      </div>
    )
  }

  const slots = day.data?.slots ?? []
  return (
    <div className="a-screen barred">
      <Head lang={lang} back={items.length > 1 && !params.get('itemId') ? () => { setItem(undefined); setSlot(undefined) } : `/${b.slug}`} title={tr(lang, 'selectTime')} />
      <div className="a-body">
        <div className="a-card"><Summary b={b} item={item} lang={lang} price own /></div>
        <DayStrip days={60} lang={lang} value={date} open={isDay} onPick={(d) => { setDate(d); setSlot(undefined); setNotice('') }} />
        {notice && <p role="alert" className="a-err">{notice}</p>}
        {!date ? <p className="a-mu text-center py-8">{tr(lang, 'noTimes')}</p>
          : day.isLoading ? <Loading lang={lang} />
          : day.isError ? <LoadFailed lang={lang} onRetry={() => void day.refetch()} />
          : slots.length === 0 ? <p className="a-mu text-center py-8">{tr(lang, day.data?.isBlocked ? 'closedByOwner' : 'noTimes')}{day.data?.blockedReason && <span className="block mt-1">{day.data.blockedReason}</span>}</p>
          : (
            <div className="a-slots">
              {slots.map((s) => {
                const own = !s.available && isMine(s)
                return (
                  <button key={s.start} type="button" dir="ltr" aria-pressed={slot?.start === s.start} aria-label={s.available ? s.start : `${s.start} ${tr(lang, own ? 'mySlot' : 'booked')}`}
                    className={`a-slot ${slot?.start === s.start ? 'on' : own ? 'mine' : s.available ? '' : 'taken'}`}
                    onClick={() => (s.available ? setSlot(s) : own ? navigate(`/account/bookings/${s.appointmentId}`) : setTaken(s))}>{s.start}</button>
                )
              })}
            </div>
          )}
        {b.waitlistEnabled && slots.some((s) => !s.available) && <p className="a-mu px-1">{tr(lang, 'takenHint')}</p>}
      </div>
      <Bar>
        <span className="flex-1 min-w-0">{slot ? <><When date={date} time={slot.start} lang={lang} className="text-base font-semibold" /><span className="a-mu">{item.price !== null && formatPrice(item.price)}</span></> : <span className="a-mu">{tr(lang, 'pickOne')}</span>}</span>
        <button type="button" className="a-btn" disabled={!slot} onClick={() => setStep('details')}>{tr(lang, 'cont')}</button>
      </Bar>
      {taken && <Taken b={b} item={item} date={date} slot={taken} lang={lang} onClose={() => setTaken(undefined)} onMoved={() => void day.refetch()} />}
    </div>
  )
}

export function Bar({ children }: { children: ReactNode }) { return <div className="a-bar">{children}</div> }

function Summary({ b, item, lang, price, own }: { b: Business; item: Item; lang: string; price?: boolean; own?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <Avatar name={b.name} url={b.logo} s={46} />
      <span className="flex-1 min-w-0">
        <span className="block text-[17px] font-medium wrap-anywhere">{itemName(item, lang)}</span>
        <span className="a-mu">{own ? `${item.durationMinutes ?? ''} ${tr(lang, 'min')}` : b.name}</span>
      </span>
      {price && item.price !== null && <b className="font-semibold">{formatPrice(item.price)}</b>}
    </span>
  )
}

function Taken({ b, item, date, slot, lang, onClose, onMoved }: { b: Business; item: Item; date: string; slot: Slot; lang: string; onClose: () => void; onMoved: () => void }) {
  const [state, setState] = useState<'ask' | 'busy' | 'joined'>('ask')
  const [error, setError] = useState('')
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
      <When date={date} time={slot.start} lang={lang} className="text-lg font-semibold" />
      <p className="a-mu m-0" role="status">{tr(lang, state === 'joined' ? 'joined' : can ? 'slotBookedBody' : 'waitlistNotAvailable')}</p>
      {error && <p role="alert" className="a-err">{error}</p>}
      {can && state !== 'joined' && <button type="button" className="a-btn lg" disabled={state === 'busy'} onClick={() => void join()}>{tr(lang, 'joinWaitlist')}</button>}
      <button type="button" className="a-btn lg soft" onClick={onClose}>{tr(lang, state === 'joined' ? 'close' : 'chooseAnother')}</button>
    </Sheet>
  )
}

export type PhotoChoice = { gallery?: string; upload?: string }

// The owner's gallery, the customer's own photo, or both, as the service asks for.
export function PhotoPick({ slug, item, lang, value, onChange, title }: {
  slug: string; item: { photoMode?: Item['photoMode']; galleryPhotos?: Item['galleryPhotos'] | null }; lang: string
  value: PhotoChoice; onChange: (v: PhotoChoice) => void; title?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const gallery = item.photoMode === 'OwnerGallery' || item.photoMode === 'Both'
  const upload = item.photoMode === 'CustomerUpload' || item.photoMode === 'Both'
  async function send(file: File) {
    if (imageTooLarge(file)) { setError(tr(lang, 'photoUploadError')); return }
    setBusy(true); setError('')
    try {
      const form = new FormData()
      form.append('file', file)
      const { data } = await customerApi.post<{ url: string }>(`/${slug}/appointments/photo`, form)
      onChange({ upload: data.url })
    } catch (err) { setError(apiError(err) ?? tr(lang, 'photoUploadError')) } finally { setBusy(false) }
  }
  return (
    <div className="a-card flex flex-col gap-3">
      <div><div className="font-semibold">{title ?? tr(lang, gallery ? 'choosePhoto' : 'uploadYourPhoto')}</div>{!title && <div className="a-mu mt-0.5">{tr(lang, gallery ? 'choosePhotoHint' : 'uploadYourPhotoHint')}</div>}</div>
      {gallery && !!item.galleryPhotos?.length && (
        <div className="grid grid-cols-4 gap-2">
          {item.galleryPhotos.map((p, i) => (
            <button key={p.id} type="button" aria-pressed={value.gallery === p.id} aria-label={`${tr(lang, 'choosePhoto')} ${i + 1}`} onClick={() => onChange({ gallery: p.id })}
              className="aspect-square rounded-[20px] overflow-hidden" style={{ border: `3px solid ${value.gallery === p.id ? 'var(--accent)' : 'transparent'}` }}>
              <img src={mediaUrl(p.url)} alt="" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {value.upload && <img src={mediaUrl(value.upload)} alt={tr(lang, 'referencePhoto')} className="w-24 h-24 rounded-[20px] object-cover" />}
      {upload && (
        <label className="a-btn soft cursor-pointer"><Icon n="cam" s={18} />{busy ? tr(lang, 'uploading') : tr(lang, 'uploadYourPhoto')}
          <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f) }} />
        </label>
      )}
      {error && <p role="alert" className="a-err">{error}</p>}
    </div>
  )
}
