import { useEffect, useState, useRef } from 'react'
import { formatPrice } from '../../lib/price'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { imageTooLarge } from '../../lib/imageFile'
import { format, addDays } from 'date-fns'
import { ar, he, enUS } from 'date-fns/locale'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import { t, itemName } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import BackButton from '../BackButton'
import LanguageSwitcher from '../customer/LanguageSwitcher'
import ThemeToggle from '../ThemeToggle'
import SlotBookedModal from './SlotBookedModal'
import BookingSuccessModal from './BookingSuccessModal'
import AppointmentCard, { type Appointment } from '../customer/AppointmentCard'
import { useEscapeKey } from '../useEscapeKey'
import { formatDay } from '../../lib/dateLocale'
import { ConsentNotice } from '../LegalConsent'

type GalleryPhoto = { id: string; url: string }
type Item = {
  id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null
  photoMode: 'None' | 'OwnerGallery' | 'CustomerUpload' | 'Both'; isBookable: boolean; galleryPhotos: GalleryPhoto[]
}
type BusinessInfo = {
  slug: string; name: string; language: string; isRTL: boolean; activeDays: number[]; openDates?: string[]; items: Item[]
  waitlistEnabled: boolean
}
type Slot = { start: string; end: string; available: boolean; appointmentId?: string }
type Step = 1 | 2 | 3 | 4

// yyyy-MM-dd naming a day that exists (new Date rolls 2026-02-30 over to March 2).
function isRealDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00`)
  return !isNaN(d.getTime()) && format(d, 'yyyy-MM-dd') === s
}

export default function BookingWizard({ business }: { business: BusinessInfo }) {
  const { user, isAuthenticated, language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  // A WhatsApp-issued link (booking link or waitlist notification) always carries ?itemId= --
  // the service (and sometimes date/time) was already chosen there, so this session gets no way
  // back to reconsider it, on this page or via the browser. A customer who opened the site
  // directly always starts at step 1 with no itemId param, so they keep normal back navigation.
  const [isFromLink] = useState(() => !!searchParams.get('itemId'))

  // Can't truly disable the browser/OS's own back gesture, but this is the standard best-effort
  // trap: re-push the current entry whenever the user navigates back to it, so leaving via browser
  // back isn't a real escape hatch either -- only the "Booking Confirmed" modal's close button
  // (or manually retyping a URL) gets them off this page once they've arrived via a WhatsApp link.
  useEffect(() => {
    if (!isFromLink) return
    window.history.pushState(null, '', window.location.href)
    const onPopState = () => window.history.pushState(null, '', window.location.href)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [isFromLink])

  const [step, setStep] = useState<Step>(1)
  const [item, setItem] = useState<Item | null>(null)
  const bookableItems = business.items.filter((s) => s.isBookable)
  const [date, setDate] = useState('')
  const [slot, setSlot] = useState<Slot | null>(null)
  const prefillName = () => user?.name ?? ''
  const prefillFamilyName = () => user?.familyName ?? ''
  const prefillPhone = () => user?.phone ?? ''
  const [name, setName] = useState(prefillName)
  const [familyName, setFamilyName] = useState(prefillFamilyName)
  const [phone, setPhone] = useState(prefillPhone)
  const [notes, setNotes] = useState('')
  const [slots, setSlots] = useState<Slot[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [confirmLoading, setConfirmLoading] = useState(false)
  const [error, setError] = useState('')
  const [bookingSuccess, setBookingSuccess] = useState(false)
  const [selectedGalleryPhotoId, setSelectedGalleryPhotoId] = useState<string | null>(null)
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null)
  const [photoUploading, setPhotoUploading] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [bookedSlot, setBookedSlot] = useState<Slot | null>(null)
  const [waitlistError, setWaitlistError] = useState('')
  const [slotsError, setSlotsError] = useState(false)
  const [slotTakenNotice, setSlotTakenNotice] = useState(false)
  const [joiningWaitlist, setJoiningWaitlist] = useState(false)
  const [joinedWaitlist, setJoinedWaitlist] = useState(false)
  const [blockedReason, setBlockedReason] = useState<string | null>(null)
  const [isBlocked, setIsBlocked] = useState(false)
  // The customer's own upcoming bookings here -- a booked slot that's theirs opens their
  // appointment (note / change time / cancel) instead of the waitlist modal.
  const [myAppointments, setMyAppointments] = useState<Appointment[]>([])
  const [myOpenAppointment, setMyOpenAppointment] = useState<Appointment | null>(null)

  // The customer's own language choice drives the UI everywhere, overriding this specific
  // business's configured storefront language.
  const dir = lang === 'AR' || lang === 'HE' ? 'rtl' : 'ltr'
  const dateLocale = lang === 'AR' ? ar : lang === 'HE' ? he : enUS

  const slotsRequest = useRef(0)
  // Returns the slots, or null when the request failed (or a newer one replaced it).
  async function fetchSlots(d: string, it: Item): Promise<Slot[] | null> {
    // Only the latest request's answer is shown: switching dates fast could show the earlier
    // date's times under the later one (QA run 7).
    const request = ++slotsRequest.current
    const stale = () => request !== slotsRequest.current
    setSlotsLoading(true); setSlotsError(false); setSlots([]); setIsBlocked(false); setBlockedReason(null)
    try {
    const [{ data }, mine] = await Promise.all([
      customerApi.get(`/${business.slug}/availability/full?date=${d}&itemId=${it.id}`),
      isAuthenticated
        ? customerApi.get(`/customer/appointments?filter=upcoming&businessSlug=${business.slug}`)
          .then((r) => (Array.isArray(r.data) ? r.data as Appointment[] : []))
          .catch(() => [] as Appointment[])
        : Promise.resolve([] as Appointment[]),
    ])
    if (stale()) return null
    setMyAppointments(mine.filter((a) => a.status === 'CONFIRMED'))
    setSlots(data.slots ?? [])
    setIsBlocked(!!data.isBlocked)
    setBlockedReason(data.blockedReason ?? null)
    return data.slots ?? []
    } catch {
      // A failed request used to leave "Loading times..." on screen for good (QA run 2).
      if (!stale()) setSlotsError(true)
      return null
    } finally { if (!stale()) setSlotsLoading(false) }
  }

  function pickDate(d: string) {
    setDate(d); setSlot(null); setSlotTakenNotice(false)
    if (item) fetchSlots(d, item)
    setStep(3)
  }

  function myAppointmentAt(s: Slot) {
    return s.available || !s.appointmentId ? undefined : myAppointments.find((a) => a.id === s.appointmentId)
  }

  function pickSlot(s: Slot) {
    if (s.available) { setSlot(s); setSlotTakenNotice(false); setStep(4); return }
    const mine = myAppointmentAt(s)
    if (mine) { setMyOpenAppointment(mine); return }
    setJoinedWaitlist(false); setWaitlistError('')
    setBookedSlot(s)
  }

  async function joinWaitlist() {
    if (!bookedSlot?.appointmentId) return
    setJoiningWaitlist(true); setWaitlistError('')
    try {
      // The slot as this page shows it, so a booking that moved since gets a 409, not a place in
      // the queue for its new time.
      await customerApi.post(`/${business.slug}/waitlist/${bookedSlot.appointmentId}`, null,
        { params: { date, startTime: bookedSlot.start, itemId: item?.id } })
      setJoinedWaitlist(true)
    } catch (err: unknown) {
      const data = (err as { response?: { data?: { error?: string; slotChanged?: boolean } } })?.response?.data
      if (data?.slotChanged && item) fetchSlots(date, item)
      const msg = data?.error
      setWaitlistError(msg ?? t(lang, 'waitlistJoinFailed'))
    } finally { setJoiningWaitlist(false) }
  }

  useEscapeKey(() => setMyOpenAppointment(null), !!myOpenAppointment)

  // Deep-link prefill from a WhatsApp notification or booking link (?itemId=&date=&time=):
  // jump straight past whichever steps are already decided instead of making the customer re-pick
  // from scratch.
  // - itemId + date (+ time): a waitlist "slot opened up" notification -- jump to that slot; if
  //   it's already gone by the time they arrive (someone beat them to it), they land on step 3
  //   seeing the real current state, no special-case error needed.
  // - itemId only: the WhatsApp chatbot booking link (WhatsAppLandingPage) -- the customer
  //   already picked their item in the chat, so skip step 1 entirely and land on date
  //   selection (step 2), with no sign-up/item-selection step in between.
  useEffect(() => {
    const prefillItemId = searchParams.get('itemId')
    const prefillDate = searchParams.get('date')
    const prefillTime = searchParams.get('time')
    if (!prefillItemId) return

    // Bookable items only: a showcase item's times can't load (the API refuses it).
    const it = bookableItems.find((s) => s.id === prefillItemId)
    if (!it) return

    setItem(it)
    // A date that doesn't exist (2026-02-30) showed as the next real day plus a load error that no
    // retry could fix (QA run 4); let them pick a date instead.
    if (!prefillDate || !isRealDate(prefillDate)) { setStep(2); return }

    setDate(prefillDate)
    setStep(3)
    // The same fetch as picking a date by hand, so the customer's own booking shows as theirs (it
    // showed as just "Booked", QA run 3) and a bad date shows the load error instead of throwing.
    fetchSlots(prefillDate, it).then((fetchedSlots) => {
      const match = prefillTime && fetchedSlots?.find((s) => s.start === prefillTime && s.available)
      if (match) { setSlot(match); setStep(4) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function uploadPhoto(file: File) {
    if (imageTooLarge(file)) { setPhotoError(t(lang, 'photoUploadError')); return }
    setPhotoUploading(true); setPhotoError('')
    try {
      const formData = new FormData()
      formData.append('file', file)
      const { data } = await customerApi.post(`/${business.slug}/appointments/photo`, formData)
      setUploadedPhotoUrl(data.url)
      // Both-mode items send whichever of these is set -- the backend prefers a gallery pick over
      // an upload, so an upload has to clear any earlier gallery selection or it'd be silently
      // ignored (the actual bug: a customer picks a gallery photo, then uploads their own instead,
      // but the gallery pick still wins).
      setSelectedGalleryPhotoId(null)
    } catch {
      setPhotoError(t(lang, 'photoUploadError'))
    } finally { setPhotoUploading(false) }
  }

  const photoSatisfied =
    item?.photoMode === 'OwnerGallery' ? !!selectedGalleryPhotoId
      : item?.photoMode === 'CustomerUpload' ? !!uploadedPhotoUrl
      : item?.photoMode === 'Both' ? !!selectedGalleryPhotoId || !!uploadedPhotoUrl
      : true

  async function confirm() {
    if (!item || !date || !slot || !photoSatisfied) return
    setConfirmLoading(true); setError('')
    try {
      await customerApi.post(`/${business.slug}/appointments`, {
        itemId: item.id, date, startTime: slot.start,
        customerName: name, customerFamilyName: familyName, customerPhone: phone, notes: notes || undefined,
        galleryPhotoId: selectedGalleryPhotoId ?? undefined,
        customerPhotoUrl: uploadedPhotoUrl ?? undefined,
      })
      setBookingSuccess(true)
    } catch (err: unknown) {
      const data = (err as { response?: { data?: { error?: string; slotTaken?: boolean } } })?.response?.data
      if (data?.slotTaken) {
        // Someone else got there first: back to the times, refreshed, without the stale pick.
        setSlot(null); setStep(3); setSlotTakenNotice(true)
        fetchSlots(date, item)
        return
      }
      setError(data?.error ?? t(lang, 'bookingFailed'))
    } finally { setConfirmLoading(false) }
  }

  const today = new Date()
  const calDays = Array.from({ length: 60 }, (_, i) => addDays(today, i))
  // openDates already accounts for scheduled preset ranges (e.g. a holiday schedule opening a
  // normally-closed weekday); activeDays is the weekday-only fallback for an older API response.
  const availableDays = calDays.filter((d) => business.openDates
    ? business.openDates.includes(format(d, 'yyyy-MM-dd'))
    : business.activeDays.includes(d.getDay()))

  return (
    <div className="min-h-screen bg-cream text-ink" dir={dir}>
      <div className="max-w-lg mx-auto px-4 py-10">
        <div className="flex items-center gap-2 mb-8">
          {step > (isFromLink ? 2 : 1) ? (
            <button onClick={() => setStep((s) => (s - 1) as Step)} className="text-muted hover:text-ink text-sm whitespace-nowrap">
              {lang === 'AR' || lang === 'HE' ? '→' : '←'} {t(lang, 'back')}
            </button>
          ) : isFromLink ? (
            <div />
          ) : (
            <BackButton lang={lang} />
          )}
          {/* min-w-0 + shrinking bars: at 360 px in English the row was 5 px too wide (QA run 3). */}
          <div className="flex gap-1 mx-auto min-w-0">
            {[1, 2, 3, 4].map((s) => (
              <div key={s} className={`h-1.5 w-3 min-[400px]:w-5 sm:w-8 shrink rounded-full transition-colors ${s <= step ? 'bg-coral' : 'bg-line'}`} />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeToggle lang={lang} />
          </div>
        </div>

        <h1 className="text-2xl font-bold mb-2 wrap-anywhere">{business.name}</h1>

        {isFromLink && step > 1 && item && (
          <button onClick={() => setStep(1)} className="text-sm text-muted hover:text-ink mb-6 -mt-1 block wrap-anywhere text-start">
            {itemName(item, lang)} · <span className="text-coral-dark">{t(lang, 'changeService')}</span>
          </button>
        )}

        {step === 1 && (
          <div>
            <p className="text-muted mb-6">{t(lang, 'selectService')}</p>
            <div className="space-y-3">
              {bookableItems.map((s) => (
                <button key={s.id} onClick={() => {
                  setItem(s); setSelectedGalleryPhotoId(null); setUploadedPhotoUrl(null); setPhotoError(''); setStep(2)
                }}
                  className="w-full bg-surface hover:bg-cream border border-line hover:border-coral rounded-xl px-5 py-4 flex justify-between items-center gap-3 transition-colors text-start">
                  <div className="min-w-0">
                    <div className="font-medium wrap-anywhere">{itemName(s, lang)}</div>
                    <div className="text-muted text-sm mt-0.5">{s.durationMinutes} {t(lang, 'min')}</div>
                  </div>
                  <div className="text-coral-dark font-semibold">{s.price !== null ? formatPrice(s.price) : ''}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <p className="text-muted mb-6">{t(lang, 'selectDate')}</p>
            <div className="grid grid-cols-4 gap-2">
              {availableDays.slice(0, 28).map((d) => {
                const str = format(d, 'yyyy-MM-dd')
                return (
                  <button key={str} onClick={() => pickDate(str)}
                    className={`bg-surface hover:bg-coral hover:text-on-coral border border-line hover:border-coral-dark rounded-xl p-3 text-center transition-colors ${date === str ? 'bg-coral text-on-coral border-coral-dark' : ''}`}>
                    <div className="text-xs text-muted">{format(d, 'EEE', { locale: dateLocale })}</div>
                    <div className="text-ink font-medium mt-0.5">{format(d, 'd')}</div>
                    <div className="text-xs text-muted">{format(d, 'MMM', { locale: dateLocale })}</div>
                  </button>
                )
              })}
            </div>
            {isAuthenticated && (
              <Link to="/account/bookings"
                className="block text-center text-muted hover:text-ink text-sm mt-6 transition-colors">
                {t(lang, 'viewMyAppointments')}
              </Link>
            )}
          </div>
        )}

        {step === 3 && (
          <div>
            <p className="text-muted mb-1">{t(lang, 'selectTime')}</p>
            <p className="text-sm text-muted mb-5">{date && formatDay(new Date(`${date}T00:00:00`), lang, 'long')}</p>
            {slotTakenNotice && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800/50 dark:text-amber-300 text-sm rounded-lg px-4 py-3 mb-4">{t(lang, 'slotJustTaken')}</div>
            )}
            {slotsLoading ? (
              <div className="text-muted text-center py-8">{t(lang, 'loadingTimes')}</div>
            ) : slotsError ? (
              <div className="text-muted text-center py-8">
                <p className="mb-3">{t(lang, 'timesLoadFailed')}</p>
                <button type="button" onClick={() => date && item && fetchSlots(date, item)}
                  className="bg-coral hover:bg-coral-dark text-on-coral text-sm font-medium px-4 py-2 rounded-lg transition-colors">
                  {t(lang, 'retry')}
                </button>
              </div>
            ) : slots.length === 0 ? (
              <div className="text-muted text-center py-8">
                <p>{isBlocked ? t(lang, 'closedByOwner') : t(lang, 'noTimes')}</p>
                {isBlocked && blockedReason && <p className="text-sm mt-1">{blockedReason}</p>}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {slots.map((s) => {
                  const mine = !!myAppointmentAt(s)
                  return (
                    <button key={s.start} onClick={() => pickSlot(s)}
                      className={`rounded-xl py-3 text-center text-sm font-medium transition-colors border ${
                        s.available
                          ? `bg-surface hover:bg-coral hover:text-on-coral border-line hover:border-coral-dark ${slot?.start === s.start ? 'bg-coral text-on-coral border-coral-dark' : ''}`
                          : mine
                            ? 'bg-teal-tint border-teal text-ink'
                            : 'bg-cream border-line text-muted'
                      }`}>
                      {s.start}
                      {!s.available && (
                        <div className={`text-[10px] uppercase tracking-wide mt-0.5 ${mine ? 'text-teal font-semibold' : 'text-muted'}`}>
                          {t(lang, mine ? 'mySlot' : 'booked')}
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div>
            <p className="text-muted mb-6">{t(lang, 'yourDetails')}</p>
            {error && <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3 mb-4">{error}</div>}
            <div className="space-y-4">
              <div>
                <label htmlFor="booking-name" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'fullName')}</label>
                <input id="booking-name" type="text" required value={name} onChange={(e) => setName(e.target.value)}
                  className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
              </div>
              <div>
                <label htmlFor="booking-family-name" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'familyName')}</label>
                <input id="booking-family-name" type="text" required value={familyName} onChange={(e) => setFamilyName(e.target.value)}
                  className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
              </div>
              <div>
                <label htmlFor="booking-phone" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'phoneNumber')}</label>
                <input id="booking-phone" type="tel" dir="ltr" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1234567890"
                  disabled={isAuthenticated}
                  className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral disabled:opacity-60" />
              </div>
              <div>
                <label htmlFor="booking-notes" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'notes')}</label>
                <textarea id="booking-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
                  placeholder={t(lang, 'notesPlaceholder')}
                  className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral resize-none" />
              </div>
              {(item?.photoMode === 'OwnerGallery' || item?.photoMode === 'Both') && (
                <div>
                  <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'choosePhoto')}</label>
                  <p className="text-muted text-xs mb-2">{t(lang, 'choosePhotoHint')}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {item.galleryPhotos.map((p) => (
                      <button key={p.id} type="button" onClick={() => { setSelectedGalleryPhotoId(p.id); setUploadedPhotoUrl(null) }}
                        className={`aspect-square rounded-lg overflow-hidden border-2 transition-colors ${
                          selectedGalleryPhotoId === p.id ? 'border-coral' : 'border-line hover:border-muted'
                        }`}>
                        <img src={mediaUrl(p.url)} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(item?.photoMode === 'CustomerUpload' || item?.photoMode === 'Both') && (
                <div>
                  <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'uploadYourPhoto')}</label>
                  <p className="text-muted text-xs mb-2">{t(lang, 'uploadYourPhotoHint')}</p>
                  {uploadedPhotoUrl ? (
                    <div className="relative w-24 h-24">
                      <img src={mediaUrl(uploadedPhotoUrl)} alt="" className="w-24 h-24 object-cover rounded-lg border border-line" />
                      <button type="button" onClick={() => setUploadedPhotoUrl(null)}
                        className="absolute -top-2 -right-2 bg-red-600 hover:bg-red-700 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center">
                        ✕
                      </button>
                    </div>
                  ) : (
                    <label className="inline-block cursor-pointer bg-surface border border-line hover:border-coral rounded-xl px-4 py-3 text-sm text-ink">
                      {photoUploading ? t(lang, 'uploading') : t(lang, 'uploadYourPhoto')}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={photoUploading}
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadPhoto(f) }} />
                    </label>
                  )}
                  {photoError && <p className="text-red-600 dark:text-red-400 text-xs mt-1">{photoError}</p>}
                </div>
              )}

              {item && slot && (
                <div className="bg-surface border border-line rounded-xl p-4 text-sm space-y-1">
                  <div className="flex justify-between gap-3"><span className="text-muted shrink-0">{t(lang, 'service')}</span><span className="text-ink min-w-0 wrap-anywhere text-end">{itemName(item, lang)}</span></div>
                  <div className="flex justify-between"><span className="text-muted">{t(lang, 'date')}</span><span className="text-ink">{date && formatDay(new Date(`${date}T00:00:00`), lang, 'shortYear')}</span></div>
                  <div className="flex justify-between"><span className="text-muted">{t(lang, 'time')}</span><bdi dir="ltr" className="text-ink">{slot.start} – {slot.end}</bdi></div>
                </div>
              )}
              <button onClick={confirm} disabled={!name || !familyName || !phone || !photoSatisfied || confirmLoading}
                className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-bold py-4 rounded-2xl transition-colors">
                {confirmLoading ? '...' : t(lang, 'confirm')}
              </button>
              <ConsentNotice lang={lang} />
            </div>
          </div>
        )}
      </div>

      {bookedSlot && (
        <SlotBookedModal
          lang={lang}
          dir={dir}
          waitlistEnabled={business.waitlistEnabled}
          joining={joiningWaitlist}
          joined={joinedWaitlist}
          error={waitlistError}
          onJoinWaitlist={joinWaitlist}
          onClose={() => setBookedSlot(null)}
        />
      )}

      {myOpenAppointment && (
        <div onClick={() => setMyOpenAppointment(null)} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" dir={dir}>
          <div onClick={(e) => e.stopPropagation()} className="bg-surface rounded-2xl p-5 max-w-md w-full border border-line space-y-3">
            <h2 className="text-ink font-semibold text-lg">{t(lang, 'mySlot')}</h2>
            <p className="text-muted text-sm">{t(lang, 'mySlotHint')}</p>
            <AppointmentCard appt={myOpenAppointment} lang={lang} showBusinessName={false}
              onChanged={() => { setMyOpenAppointment(null); if (item) fetchSlots(date, item) }} />
            <button type="button" onClick={() => setMyOpenAppointment(null)}
              className="w-full bg-teal-tint hover:bg-teal-tint/70 text-ink font-semibold py-2.5 rounded-xl transition-colors">
              {t(lang, 'close')}
            </button>
          </div>
        </div>
      )}

      {bookingSuccess && (
        <BookingSuccessModal lang={lang} dir={dir} onClose={() => navigate(`/${business.slug}`)} />
      )}
    </div>
  )
}
