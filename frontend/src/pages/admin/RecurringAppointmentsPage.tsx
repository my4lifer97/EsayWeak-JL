import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useConfirmDialog } from '../../components/ConfirmDialog'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format, parseISO } from 'date-fns'
import { formatDay, formatIsoDate } from '../../lib/dateLocale'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { t, itemName, type TKey } from '../../lib/i18n'
import CustomerPicker, { type CustomerSelection } from '../../components/admin/CustomerPicker'

type CustomerSummary = { id: string; name: string; familyName: string; phone: string }
type ItemSummary = { id: string; nameEn: string; nameAr: string; nameHe: string }
type RecurringSkip = { date: string; reason: string }
type RecurringSeries = {
  id: string; customer: CustomerSummary; item: ItemSummary
  dayOfWeek: number; startTime: string; notes: string | null; isActive: boolean
  startDate: string; endDate: string | null; nextOccurrenceDate: string | null
  recentSkips: RecurringSkip[]
}
type Item = { id: string; nameEn: string; nameAr: string; nameHe: string; isBookable: boolean }
type Slot = { start: string; end: string }

const DAY_KEYS: TKey[] = ['daySun', 'dayMon', 'dayTue', 'dayWed', 'dayThu', 'dayFri', 'daySat']

// The nearest upcoming date that falls on the given weekday -- used both as the series'
// StartDate and as the concrete date to query real availability for (breaks/blocked days/
// existing bookings all depend on an actual calendar date, not just a day-of-week).
function nextDateForWeekday(dayOfWeek: number): string {
  const today = new Date()
  const daysUntil = (dayOfWeek - today.getDay() + 7) % 7
  return format(addDays(today, daysUntil), 'yyyy-MM-dd')
}

// The phone app gives its own `empty` view, with the button that opens the form.
export default function RecurringAppointmentsPage({ empty }: { empty?: (add: () => void) => ReactNode }) {
  const { language: lang } = useAuth()
  const [ask, confirmDialog] = useConfirmDialog(lang)
  const queryClient = useQueryClient()
  // Opened from a chat ("Add to recurring appointments"): the form starts open on that customer.
  const location = useLocation()
  const navigate = useNavigate()
  const fromChat = (location.state as { customer?: CustomerSelection } | null)?.customer
  const [showForm, setShowForm] = useState(!!fromChat)
  const [serviceId, setServiceId] = useState('')
  const [customer, setCustomer] = useState<CustomerSelection | null>(fromChat ?? null)
  // Once: a reload or Back shouldn't reopen it.
  useEffect(() => {
    if (fromChat) navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [dayOfWeek, setDayOfWeek] = useState<number | null>(null)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [showCustomTime, setShowCustomTime] = useState(false)
  const [customTime, setCustomTime] = useState('')
  const [forceBook, setForceBook] = useState(false)
  const [notes, setNotes] = useState('')
  const [notifyCustomer, setNotifyCustomer] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const effectiveDate = dayOfWeek === null ? '' : nextDateForWeekday(dayOfWeek)

  const { data: settings } = useQuery<{ whatsAppNumber: string | null }>({
    queryKey: ['settings'],
    queryFn: () => api.get('/admin/settings').then((r) => r.data),
  })
  const { data: allItems = [] } = useQuery<Item[]>({
    queryKey: ['services'],
    queryFn: () => api.get('/admin/items').then((r) => r.data),
  })
  const services = allItems.filter((s) => s.isBookable)

  const { data: series = [], isSuccess } = useQuery<RecurringSeries[]>({
    queryKey: ['recurring-series'],
    queryFn: () => api.get('/admin/recurring').then((r) => r.data),
  })

  const { data: slots = [], isFetching: slotsLoading } = useQuery<Slot[]>({
    queryKey: ['admin-availability', effectiveDate, serviceId, 'recurring'],
    queryFn: () => api.get(`/admin/appointments/availability?date=${effectiveDate}&itemId=${serviceId}&recurring=true`).then((r) => r.data.slots),
    enabled: !!effectiveDate && !!serviceId && !showCustomTime,
  })

  const startTime = showCustomTime ? customTime : slot?.start ?? ''
  const canSubmit = !!serviceId && !!customer && dayOfWeek !== null && !!startTime && (!showCustomTime || forceBook)

  function resetForm() {
    setServiceId(''); setCustomer(null); setDayOfWeek(null); setSlot(null)
    setShowCustomTime(false); setCustomTime(''); setForceBook(false)
    setNotes(''); setNotifyCustomer(true); setError('')
  }

  async function submit() {
    if (!canSubmit || !customer || dayOfWeek === null) return
    setSubmitting(true); setError('')
    try {
      await api.post('/admin/recurring', {
        ...('customerId' in customer ? { customerId: customer.customerId }
          : 'customerName' in customer ? { customerName: customer.customerName, customerFamilyName: customer.customerFamilyName, customerPhone: customer.customerPhone }
          : {}),
        itemId: serviceId, dayOfWeek, startTime, notes: notes || undefined,
        startDate: effectiveDate, force: showCustomTime ? forceBook : false,
        notifyCustomer: !!settings?.whatsAppNumber && notifyCustomer,
      })
      queryClient.invalidateQueries({ queryKey: ['recurring-series'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['appointments'] })
      setShowForm(false)
      resetForm()
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(msg ?? t(lang, 'failedCreateSeries'))
    } finally { setSubmitting(false) }
  }

  const [actionError, setActionError] = useState('')
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null)

  async function handleDelete(id: string) {
    let notifyCustomer = true
    // Only offered when the business has a WhatsApp number to send from.
    const checkbox = settings?.whatsAppNumber
      ? { label: t(lang, 'notifyCustomerWhatsApp'), onChange: (checked: boolean) => { notifyCustomer = checked } }
      : undefined
    if (!(await ask(t(lang, 'deleteSeriesConfirm'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo'), checkbox }))) return
    setActionLoadingId(id); setActionError('')
    try {
      await api.delete(`/admin/recurring/${id}?notifyCustomer=${notifyCustomer}`)
      queryClient.invalidateQueries({ queryKey: ['recurring-series'] })
      // Deleting cancels the series' upcoming appointments server-side -- refresh the
      // calendar/table views too so those cancellations show up immediately.
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['appointments'] })
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setActionError(msg ?? t(lang, 'failedDeleteSeries'))
    } finally { setActionLoadingId(null) }
  }

  return (
    <div>
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <h1 className="text-2xl font-bold text-ink">{t(lang, 'recurringAppointments')}</h1>
        {!(empty && series.length === 0) && <button onClick={() => setShowForm(true)}
            className="bg-coral hover:bg-coral-dark text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors">
            {t(lang, 'newRecurringSeries')}
          </button>}
      </div>

      {actionError && (
        <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3 mb-4">{actionError}</div>
      )}

      {series.length === 0 ? (empty && (isSuccess ? empty(() => setShowForm(true)) : <div />)) ?? (
        <div className="text-center text-muted py-16">{t(lang, 'noSeriesYet')}</div>
      ) : (
        <div className="grid gap-3">
          {series.map((s) => (
            <div key={s.id} className="bg-surface border border-line rounded-xl px-5 py-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-ink font-medium">{s.customer.name} {s.customer.familyName} · <bdi dir="ltr">{s.customer.phone}</bdi></div>
                  <div className="text-muted text-sm mt-0.5">{itemName(s.item, lang)}</div>
                  <div className="text-muted text-xs mt-1">
                    {t(lang, 'everyWeekAt')} {t(lang, DAY_KEYS[s.dayOfWeek])} {t(lang, 'atTime')} {s.startTime}
                    {s.nextOccurrenceDate && ` · ${t(lang, 'nextOccurrence')}: ${formatDay(parseISO(s.nextOccurrenceDate), lang, 'short')}`}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${s.isActive ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400' : 'bg-gray-100 text-gray-500 dark:bg-gray-800/60 dark:text-gray-400'}`}>
                    {t(lang, s.isActive ? 'activeSeries' : 'pausedSeries')}
                  </span>
                  <button onClick={() => handleDelete(s.id)} disabled={actionLoadingId === s.id}
                    className="text-sm text-red-600 hover:text-red-500 disabled:opacity-50">{t(lang, 'delete')}</button>
                </div>
              </div>
              {s.recentSkips.length > 0 && (
                <div className="mt-2 text-amber-700 dark:text-amber-400 text-xs">
                  {t(lang, 'missedOccurrence')}: {formatIsoDate(s.recentSkips[0].date, lang)} — {t(lang, 'slotUnavailableReason')}
                  {s.recentSkips.length > 1 && ` (+${s.recentSkips.length - 1})`}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div onClick={() => { setShowForm(false); resetForm() }} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div onClick={(e) => e.stopPropagation()} className="bg-surface rounded-2xl p-6 w-full max-w-md border border-line max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-ink font-semibold text-lg">{t(lang, 'newRecurringSeries')}</h2>
              <button onClick={() => { setShowForm(false); resetForm() }} aria-label={t(lang, 'close')}
                className="text-muted hover:text-ink w-11 h-11 -m-2 flex items-center justify-center rounded-lg hover:bg-cream text-2xl leading-none transition-colors">✕</button>
            </div>
            {error && <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3 mb-4">{error}</div>}
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'service')}</label>
                <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}
                  className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral">
                  <option value="">—</option>
                  {services.map((s) => <option key={s.id} value={s.id}>{itemName(s, lang)}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'customerName')}</label>
                <CustomerPicker lang={lang} value={customer} onChange={setCustomer} />
              </div>

              <div>
                <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'dayOfWeekLabel')}</label>
                <div className="flex flex-wrap gap-2">
                  {DAY_KEYS.map((key, i) => (
                    <button key={key} type="button" onClick={() => { setDayOfWeek(i); setSlot(null) }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        dayOfWeek === i
                          ? 'bg-coral border-coral-dark text-white'
                          : 'bg-cream border-line text-ink hover:bg-coral hover:border-coral-dark hover:text-white'
                      }`}>
                      {t(lang, key)}
                    </button>
                  ))}
                </div>
              </div>

              {dayOfWeek !== null && serviceId && !showCustomTime && (
                <div>
                  <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'time')}</label>
                  {slotsLoading ? (
                    <div className="text-muted text-sm py-2">{t(lang, 'loadingTimes')}</div>
                  ) : slots.length === 0 ? (
                    <div className="text-muted text-sm py-2">{t(lang, 'noTimes')}</div>
                  ) : (
                    <div className="grid grid-cols-4 gap-2">
                      {slots.map((s) => (
                        <button key={s.start} type="button" onClick={() => setSlot(s)}
                          className={`rounded-lg py-2 text-center text-sm font-medium border transition-colors ${
                            slot?.start === s.start
                              ? 'bg-coral border-coral-dark text-white'
                              : 'bg-cream border-line hover:bg-coral hover:border-coral-dark hover:text-white'
                          }`}>
                          {s.start}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {dayOfWeek !== null && (
                <button type="button" onClick={() => { setShowCustomTime((v) => !v); setForceBook(false); setSlot(null) }}
                  className="text-sm text-coral-dark hover:text-coral">
                  {showCustomTime ? `← ${t(lang, 'back')}` : t(lang, 'enterCustomTime')}
                </button>
              )}

              {showCustomTime && (
                <div className="space-y-2">
                  <input type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)}
                    className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input type="checkbox" checked={forceBook} onChange={(e) => setForceBook(e.target.checked)} className="mt-0.5" />
                    <span>{t(lang, 'forceBookLabel')}</span>
                  </label>
                  <p className="text-muted text-xs">{t(lang, 'forceBookHint')}</p>
                  <p className="text-muted text-xs">{t(lang, 'forceBookRecurringHint')}</p>
                </div>
              )}

              {dayOfWeek !== null && startTime && (
                <p className="text-muted text-xs">
                  {t(lang, 'everyWeekAt')} {t(lang, DAY_KEYS[dayOfWeek])} {t(lang, 'atTime')} {startTime}
                </p>
              )}

              <div>
                <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'notes')}</label>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
                  className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral resize-none" />
              </div>
              {settings?.whatsAppNumber && (
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input type="checkbox" checked={notifyCustomer} onChange={(e) => setNotifyCustomer(e.target.checked)}
                    className="w-4 h-4 accent-coral" />
                  {t(lang, 'notifyCustomerWhatsApp')}
                </label>
              )}
              <button type="button" onClick={submit} disabled={!canSubmit || submitting}
                className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition-colors mt-2">
                {submitting ? t(lang, 'saving') : t(lang, 'createAppointment')}
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmDialog}
    </div>
  )
}
