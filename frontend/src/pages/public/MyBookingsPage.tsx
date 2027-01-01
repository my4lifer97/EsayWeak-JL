import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCustomerAuth } from '../../lib/customerAuth'
import { customerApi } from '../../lib/customerApi'
import { t, type TKey } from '../../lib/i18n'
import CustomerAccountNav from '../../components/customer/CustomerAccountNav'
import BackButton from '../../components/BackButton'
import AppointmentCard, { type Appointment } from '../../components/customer/AppointmentCard'

const FILTERS: { value: string; key: TKey }[] = [
  { value: 'upcoming', key: 'upcoming' },
  { value: 'today', key: 'today' },
  { value: 'past', key: 'past' },
  { value: 'all', key: 'all' },
]

export default function MyBookingsPage() {
  const { language: lang } = useCustomerAuth()
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState('upcoming')

  const { data: appointments = [], isLoading, isError, refetch } = useQuery<Appointment[]>({
    queryKey: ['my-bookings', filter],
    queryFn: () => customerApi.get(`/customer/appointments?filter=${filter}`).then((r) => r.data),
  })

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['my-bookings'] })
  }

  const emptyKey: TKey =
    filter === 'past' ? 'noPastBookings' : filter === 'today' ? 'noBookingsToday' : filter === 'all' ? 'noBookings' : 'noUpcomingBookings'

  return (
    <div className="min-h-screen bg-cream text-ink" dir={lang === 'AR' || lang === 'HE' ? 'rtl' : 'ltr'}>
      <CustomerAccountNav />
      <div className="max-w-2xl mx-auto px-4 py-8">
        <BackButton lang={lang} />
        <h1 className="text-2xl font-bold text-ink mb-6 mt-3">{t(lang, 'myBookingsTitle')}</h1>

        <div className="flex flex-wrap gap-1 bg-surface rounded-xl p-1 border border-line mb-6 w-fit max-w-full">
          {FILTERS.map((f) => (
            <button key={f.value} onClick={() => setFilter(f.value)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                filter === f.value ? 'bg-coral text-on-coral' : 'text-muted hover:text-ink'
              }`}>{t(lang, f.key)}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="text-center text-muted py-12">{t(lang, 'loading')}</div>
        ) : isError ? (
          <div className="text-center text-muted py-12">
            <p className="mb-2">{t(lang, 'bookingsLoadFailed')}</p>
            <button type="button" onClick={() => refetch()} className="text-coral-dark hover:text-coral font-medium">{t(lang, 'retry')}</button>
          </div>
        ) : appointments.length === 0 ? (
          <div className="text-center text-muted py-12">{t(lang, emptyKey)}</div>
        ) : (
          <div className="space-y-3">
            {appointments.map((appt) => (
              <AppointmentCard key={appt.id} appt={appt} lang={lang} onChanged={invalidate} />
            ))}
          </div>
        )}

        <div className="mt-12 text-center">
          <Link to="/account/delete" className="text-xs text-muted hover:text-red-600 underline">{t(lang, 'deleteAccountLink')}</Link>
        </div>
      </div>
    </div>
  )
}
