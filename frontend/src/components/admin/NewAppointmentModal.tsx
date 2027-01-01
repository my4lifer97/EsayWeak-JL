import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { t, itemName } from '../../lib/i18n'
import CustomerPicker, { type CustomerSelection } from './CustomerPicker'

type Item = { id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number; isBookable: boolean }
type Slot = { start: string; end: string }

export default function NewAppointmentModal({
  lang, defaultDate, defaultTime, initialCustomer, onClose,
}: {
  lang: string
  defaultDate?: string
  // Clicked on the dashboard calendar: preselect this HH:mm slot once its times load.
  defaultTime?: string
  // Booking from a chat: the customer is filled in.
  initialCustomer?: CustomerSelection
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [serviceId, setServiceId] = useState('')
  const [customer, setCustomer] = useState<CustomerSelection | null>(initialCustomer ?? null)
  const [date, setDate] = useState(defaultDate ?? '')
  const [slot, setSlot] = useState<Slot | null>(null)
  const [showCustomTime, setShowCustomTime] = useState(false)
  // The clicked calendar time, ready for a walk-in booking outside the free times.
  const [customTime, setCustomTime] = useState(defaultTime ?? '')
  const [forceBook, setForceBook] = useState(false)
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const { data: allItems = [], isSuccess: allItemsLoaded } = useQuery<Item[]>({
    queryKey: ['services'],
    queryFn: () => api.get('/admin/items').then((r) => r.data),
  })
  const services = allItems.filter((s) => s.isBookable)

  const { data: slots = [], isFetching: slotsLoading } = useQuery<Slot[]>({
    // Not the recurring form's key: that one asks for the 30-minute grid only (QA run 6).
    queryKey: ['admin-availability', date, serviceId, 'one-off'],
    queryFn: () => api.get(`/admin/appointments/availability?date=${date}&itemId=${serviceId}`).then((r) => r.data.slots),
    enabled: !!date && !!serviceId && !showCustomTime,
  })

  // The clicked time is preselected for whichever service the owner picks, as long as they
  // haven't changed the date. A calendar cell is half an hour, so the first free time starting
  // inside it counts: with opening at 09:15, or a gap time like 10:45, the exact cell time never
  // matched (QA run 6). If none is free for that service, say so instead. Only while the owner
  // hasn't picked a time themselves: a refetch used to replace their choice.
  const wantedTime = defaultTime && date === defaultDate && !showCustomTime ? defaultTime : null
  const wantedSlot = wantedTime ? slots.find((s) => s.start >= wantedTime && s.start < addMinutes(wantedTime, 30)) : undefined
  const wantedFree = !!wantedSlot
  useEffect(() => {
    if (!wantedSlot || slotsLoading) return
    setSlot((current) => current ?? wantedSlot)
  }, [wantedSlot, slotsLoading])

  const startTime = showCustomTime ? customTime : slot?.start ?? ''
  const canSubmit = !!serviceId && !!customer && !!date && !!startTime && (!showCustomTime || forceBook)

  async function submit() {
    if (!canSubmit || !customer) return
    setSubmitting(true); setError('')
    try {
      await api.post('/admin/appointments', {
        ...('customerId' in customer ? { customerId: customer.customerId }
          : 'customerName' in customer ? { customerName: customer.customerName, customerFamilyName: customer.customerFamilyName, customerPhone: customer.customerPhone }
          : {}),
        itemId: serviceId, date, startTime, notes: notes || undefined, force: showCustomTime ? forceBook : false,
      })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['appointments'] })
      onClose()
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(msg ?? t(lang, 'failedCreateAppointment'))
    } finally { setSubmitting(false) }
  }

  return (
    <div onClick={onClose} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div onClick={(e) => e.stopPropagation()} className="bg-surface rounded-2xl p-6 w-full max-w-md border border-line max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-5">
          <h2 className="text-ink font-semibold text-lg">{t(lang, 'newAppointment')}</h2>
          <button onClick={onClose} aria-label={t(lang, 'close')}
            className="text-muted hover:text-ink w-11 h-11 -m-2 flex items-center justify-center rounded-lg hover:bg-cream text-2xl leading-none transition-colors">✕</button>
        </div>
        {error && <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3 mb-4">{error}</div>}

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'service')}</label>
            <select value={serviceId} onChange={(e) => { setServiceId(e.target.value); setSlot(null) }}
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral">
              <option value="">—</option>
              {services.map((s) => <option key={s.id} value={s.id}>{itemName(s, lang)}</option>)}
            </select>
            {allItemsLoaded && services.length === 0 && <p className="text-muted text-sm mt-1.5">{t(lang, 'noServicesYet')} {t(lang, 'addFirstService')}</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'customerName')}</label>
            <CustomerPicker lang={lang} value={customer} onChange={setCustomer} />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'date')}</label>
            <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setSlot(null) }}
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
          </div>

          {date && serviceId && !showCustomTime && (
            <div>
              <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'time')}</label>
              {slotsLoading ? (
                <div className="text-muted text-sm py-2">{t(lang, 'loadingTimes')}</div>
              ) : slots.length === 0 ? (
                <div className="text-muted text-sm py-2">{t(lang, 'noTimes')}</div>
              ) : (
                <>
                {wantedTime && !wantedFree && (
                  <div className="text-amber-700 dark:text-amber-400 text-sm mb-2">
                    {(() => {
                      const [before, after = ''] = t(lang, 'pickedTimeUnavailable').split('{time}')
                      return <>{before}<bdi dir="ltr">{wantedTime}</bdi>{after}</>
                    })()}
                  </div>
                )}
                <div className="grid grid-cols-4 gap-2">
                  {slots.map((s) => (
                    <button key={s.start} type="button" onClick={() => setSlot(s)}
                      className={`rounded-lg py-2 text-center text-sm font-medium border transition-colors ${
                        slot?.start === s.start
                          ? 'bg-coral border-coral-dark text-on-coral'
                          : 'bg-cream border-line hover:bg-coral hover:border-coral-dark hover:text-on-coral'
                      }`}>
                      {s.start}
                    </button>
                  ))}
                </div>
                </>
              )}
            </div>
          )}

          {wantedTime && !serviceId && (
            <div className="text-muted text-sm">{t(lang, 'time')}: <bdi dir="ltr">{wantedTime}</bdi></div>
          )}

          <button type="button" onClick={() => { setShowCustomTime((v) => !v); setForceBook(false); setSlot(null) }}
            className="text-sm text-coral-dark hover:text-coral">
            {showCustomTime ? `← ${t(lang, 'back')}` : t(lang, 'enterCustomTime')}
          </button>

          {showCustomTime && (
            <div className="space-y-2">
              <input type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)}
                className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
              <label className="flex items-start gap-2 text-sm text-ink">
                <input type="checkbox" checked={forceBook} onChange={(e) => setForceBook(e.target.checked)} className="mt-0.5" />
                <span>{t(lang, 'forceBookLabel')}</span>
              </label>
              <p className="text-muted text-xs">{t(lang, 'forceBookHint')}</p>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'notes')}</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral resize-none" />
          </div>

          <button type="button" onClick={submit} disabled={!canSubmit || submitting}
            className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-semibold py-2.5 rounded-lg transition-colors mt-2">
            {submitting ? t(lang, 'saving') : t(lang, 'createAppointment')}
          </button>
        </div>
      </div>
    </div>
  )
}

// "HH:mm" plus minutes, as "HH:mm" (past midnight stays above "23:59", so comparisons still work).
function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number)
  const total = h * 60 + m + minutes
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
