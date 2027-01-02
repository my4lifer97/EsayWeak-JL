import { useEffect, useState } from 'react'
import AttendanceBadge from '../../components/admin/AttendanceBadge'
import { useLocation, useNavigate } from 'react-router-dom'
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { dateLocale } from '../../lib/dateLocale'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { t, itemName, type TKey } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import CancelOptionsModal from '../../components/admin/CancelOptionsModal'
import RescheduleModal from '../../components/admin/RescheduleModal'
import AppointmentDetailsModal from '../../components/admin/AppointmentDetailsModal'
import { fullName, refreshBookings, type Appointment } from '../../components/admin/ownerData'

type Item = { id: string; nameEn: string; nameAr: string; nameHe: string }

const FILTERS: { value: string; key: TKey }[] = [
  { value: 'upcoming', key: 'upcoming' },
  { value: 'today', key: 'today' },
  { value: 'past', key: 'past' },
  { value: 'all', key: 'all' },
]
const STATUS_BADGE: Record<string, string> = {
  CONFIRMED: 'bg-coral-tint text-coral-dark',
  COMPLETED: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400',
  CANCELLED: 'bg-gray-100 text-gray-500 dark:bg-gray-800/60 dark:text-gray-400',
}
const STATUS_OPTIONS: TKey[] = ['statusConfirmed', 'statusCompleted', 'statusCancelled']
const STATUS_VALUES = ['CONFIRMED', 'COMPLETED', 'CANCELLED']
// Rows per request; "Load more" asks for the next ones (the server pages the list, QA run 11 OWN-67).
const PAGE_SIZE = 100

export default function AppointmentsPage() {
  const { language: lang } = useAuth()
  // Opened from a chat ("His appointments"): every appointment of that phone, past and upcoming.
  const location = useLocation()
  const navigate = useNavigate()
  const fromChat = (location.state as { search?: string } | null)?.search
  const [filter, setFilter] = useState<string>(fromChat ? 'all' : 'upcoming')
  const [search, setSearch] = useState(fromChat ?? '')
  // Once: a reload or Back shouldn't bring the search back.
  useEffect(() => {
    if (fromChat) navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [serviceFilter, setServiceFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'recurring' | 'onetime'>('all')
  const [showNewAppointment, setShowNewAppointment] = useState(false)
  const [opened, setOpened] = useState<Appointment | null>(null)
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null)
  const [rescheduleTarget, setRescheduleTarget] = useState<{ id: string; itemId: string } | null>(null)
  const queryClient = useQueryClient()

  // The filters run on the server (search matches "First Last" and the phone), so a match older
  // than the loaded rows is still found.
  const [debouncedSearch, setDebouncedSearch] = useState(search)
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(id)
  }, [search])
  // Each "Load more" fetches the next PAGE_SIZE rows (skip = rows already loaded).
  const { data, isFetching, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['appointments', filter, debouncedSearch, serviceFilter, statusFilter, typeFilter],
    initialPageParam: 0,
    queryFn: ({ pageParam }): Promise<{ items: Appointment[]; total: number }> => {
      const params = new URLSearchParams({ filter, skip: String(pageParam), take: String(PAGE_SIZE) })
      if (debouncedSearch) params.set('search', debouncedSearch)
      if (serviceFilter) params.set('itemId', serviceFilter)
      if (statusFilter) params.set('status', statusFilter)
      if (typeFilter !== 'all') params.set('type', typeFilter)
      return api.get(`/admin/appointments?${params}`).then((r) => {
        const items = r.data as Appointment[]
        const total = Number(r.headers['x-total-count'])
        return { items, total: Number.isFinite(total) ? total : items.length }
      })
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0)
      return last.items.length > 0 && loaded < last.total ? loaded : undefined
    },
    placeholderData: keepPreviousData,
  })
  const appointments = data?.pages.flatMap((p) => p.items) ?? []
  const total = data?.pages[data.pages.length - 1]?.total ?? 0

  const { data: services = [] } = useQuery<Item[]>({
    queryKey: ['services'],
    queryFn: () => api.get('/admin/items').then((r) => r.data),
  })

  const { data: settings } = useQuery<{ waitlistEnabled: boolean }>({
    queryKey: ['settings'],
    queryFn: () => api.get('/admin/settings').then((r) => r.data),
  })

  const STATUS_LABEL: Record<string, TKey> = {
    CONFIRMED: 'statusConfirmed',
    COMPLETED: 'statusCompleted',
    CANCELLED: 'statusCancelled',
  }

  const hasActiveFilters = !!search || !!serviceFilter || !!statusFilter || typeFilter !== 'all'
  function clearFilters() {
    setSearch(''); setServiceFilter(''); setStatusFilter(''); setTypeFilter('all')
  }

  function onCancelFlowDone() {
    setCancelTargetId(null)
    void refreshBookings(queryClient)
  }

  function onRescheduleDone() {
    setRescheduleTarget(null)
    void refreshBookings(queryClient)
  }

  const selectClass = 'bg-surface border border-line rounded-lg px-3 py-1.5 text-ink text-sm focus:outline-none focus:ring-2 focus:ring-coral'

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-ink">{t(lang, 'appointments')}</h1>
        <button onClick={() => setShowNewAppointment(true)}
          className="bg-coral hover:bg-coral-dark text-on-coral text-sm font-medium px-4 py-2 rounded-lg transition-colors">
          {t(lang, 'newAppointment')}
        </button>
      </div>

      <div className="flex flex-wrap gap-3 mb-3 items-center">
        <div className="flex gap-1 bg-surface rounded-xl p-1 border border-line">
          {FILTERS.map((f) => (
            <button key={f.value} onClick={() => setFilter(f.value)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                filter === f.value ? 'bg-coral text-on-coral' : 'text-muted hover:text-ink'
              }`}>{t(lang, f.key)}
            </button>
          ))}
        </div>
        <input type="text" dir="auto" placeholder={t(lang, 'searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)}
          className="bg-surface border border-line rounded-lg px-3 py-1.5 text-ink text-sm placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral" />
      </div>

      <div className="flex flex-wrap gap-3 mb-4 items-center">
        <select value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)} className={selectClass}>
          <option value="">{t(lang, 'allServices')}</option>
          {services.map((s) => <option key={s.id} value={s.id}>{itemName(s, lang)}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectClass}>
          <option value="">{t(lang, 'allStatuses')}</option>
          {STATUS_OPTIONS.map((key, i) => <option key={key} value={STATUS_VALUES[i]}>{t(lang, key)}</option>)}
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} className={selectClass}>
          <option value="all">{t(lang, 'allTypes')}</option>
          <option value="recurring">{t(lang, 'recurringOnly')}</option>
          <option value="onetime">{t(lang, 'oneTimeOnly')}</option>
        </select>
        {hasActiveFilters && (
          <button onClick={clearFilters} className="text-sm text-coral-dark hover:text-coral">{t(lang, 'clearFilters')}</button>
        )}
        <span className="text-muted text-xs ms-auto"><bdi dir="ltr">{appointments.length} / {total}</bdi> {t(lang, 'appointments')}</span>
      </div>

      {appointments.length === 0 ? (
        <div className="text-center text-muted py-16">{t(lang, 'noAppointments')}</div>
      ) : (
        <div className="bg-surface rounded-2xl border border-line overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="border-b border-line text-muted text-start">
                {(['date', 'time', 'colCustomer', 'phone', 'service', 'referencePhoto', 'status', 'colActions'] as TKey[]).map((key) => (
                  <th key={key} className="px-4 py-3 font-medium text-start">{t(lang, key)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {appointments.map((a) => (
                <tr key={a.id} className="border-b border-line hover:bg-cream">
                  <td className="px-4 py-3 text-ink">{format(parseISO(a.date.slice(0, 10)), 'MMM d, yyyy', { locale: dateLocale(lang) })}</td>
                  <td className="px-4 py-3 text-muted"><bdi dir="ltr">{a.startTime}–{a.endTime}</bdi></td>
                  <td className="px-4 py-3 text-ink font-medium">
                    {a.recurringSeriesId && <span title={t(lang, 'partOfSeries')}>🔁 </span>}
                    <button onClick={() => setOpened(a)} className="text-start hover:text-coral-dark"><bdi>{fullName(a.customer)}</bdi></button>
                  </td>
                  <td className="px-4 py-3 text-muted"><bdi dir="ltr">{a.customer.phone}</bdi></td>
                  <td className="px-4 py-3 text-muted">{itemName(a.item, lang)}</td>
                  <td className="px-4 py-3">
                    {a.photoUrl && (
                      <a href={mediaUrl(a.photoUrl)} target="_blank" rel="noreferrer">
                        <img src={mediaUrl(a.photoUrl)} alt={t(lang, 'referencePhoto')} className="w-10 h-10 object-cover rounded-lg border border-line hover:border-coral transition-colors" />
                      </a>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {a.pendingCancellationApproval ? (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
                        ⚠️ {t(lang, 'cancellationRequestedBadge')}
                      </span>
                    ) : a.noShow ? (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400">{t(lang, 'noShow')}</span>
                    ) : (
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE[a.status] ?? 'bg-gray-100 text-gray-500 dark:bg-gray-800/60 dark:text-gray-400'}`}>
                        {STATUS_LABEL[a.status] ? t(lang, STATUS_LABEL[a.status]) : a.status}
                      </span>
                    )}
                    {!a.pendingCancellationApproval && (
                      <div className="mt-1"><AttendanceBadge lang={lang} attendanceStatus={a.attendanceStatus} status={a.status} /></div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {a.status === 'CONFIRMED' && (
                      <div className="flex items-center gap-3">
                        {!a.pendingCancellationApproval && (
                          <button onClick={() => setRescheduleTarget({ id: a.id, itemId: a.item.id })}
                            className="text-xs text-coral-dark hover:text-coral">
                            {t(lang, 'rescheduleAppointment')}
                          </button>
                        )}
                        <button onClick={() => setCancelTargetId(a.id)}
                          className={`text-xs ${a.pendingCancellationApproval ? 'text-amber-700 dark:text-amber-400 hover:text-amber-600 font-semibold' : 'text-red-600 hover:text-red-500'}`}>
                          {a.pendingCancellationApproval ? t(lang, 'resolveCancellationRequest') : t(lang, 'cancel')}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {hasNextPage && (
            <div className="p-3 text-center border-t border-line">
              <button onClick={() => fetchNextPage()} disabled={isFetching}
                className="text-sm text-coral-dark hover:text-coral disabled:opacity-50">
                {t(lang, 'loadMore')}
              </button>
            </div>
          )}
        </div>
      )}
      {showNewAppointment && (
        <NewAppointmentModal lang={lang} onClose={() => setShowNewAppointment(false)} />
      )}
      {opened && <AppointmentDetailsModal key={opened.id} id={opened.id} initial={opened} lang={lang} onClose={() => setOpened(null)} />}
      {cancelTargetId && (
        <CancelOptionsModal
          lang={lang}
          appointmentId={cancelTargetId}
          waitlistEnabled={settings?.waitlistEnabled ?? false}
          onClose={() => setCancelTargetId(null)}
          onDone={onCancelFlowDone}
        />
      )}
      {rescheduleTarget && (
        <RescheduleModal
          lang={lang}
          appointmentId={rescheduleTarget.id}
          itemId={rescheduleTarget.itemId}
          onClose={() => setRescheduleTarget(null)}
          onDone={onRescheduleDone}
        />
      )}
    </div>
  )
}
