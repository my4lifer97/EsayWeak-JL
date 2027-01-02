import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { addMonths, format, parseISO, setDay } from 'date-fns'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { dateLocale } from '../../lib/dateLocale'
import { t } from '../../lib/i18n'
import { localToday } from '../../lib/localDate'
import { CARD, Loaded } from '../../components/admin/ui'

type Summary = { month: string; visits: number; cancelled: number; noShows: number; newCustomers: number; busiestDay: number | null; previousVisits: number }

// One month in numbers, the present one first.
export default function SummaryPage() {
  const { language: lang } = useAuth()
  const now = localToday().slice(0, 7)
  const [month, setMonth] = useState(now)
  const first = parseISO(`${month}-01`)
  const move = (n: number) => setMonth(format(addMonths(first, n), 'yyyy-MM'))
  const query = useQuery({
    queryKey: ['month', month], placeholderData: keepPreviousData,
    queryFn: () => api.get<Summary>('/admin/summary', { params: { month } }).then((r) => r.data),
  })
  const s = query.data
  const step = 'text-muted hover:text-ink px-3 py-1.5 rounded-lg hover:bg-cream disabled:opacity-30 transition-colors'
  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-ink mb-6">{t(lang, 'sumT')}</h1>
      <section className={CARD}>
        <div className="flex items-center justify-between mb-4">
          <button onClick={() => move(-1)} className={step}>{t(lang, 'monthPrev')}</button>
          <span className="text-ink font-medium" aria-live="polite">{format(first, 'LLLL yyyy', { locale: dateLocale(lang) })}</span>
          <button onClick={() => move(1)} disabled={month >= now} className={step}>{t(lang, 'monthNext')}</button>
        </div>
        <Loaded lang={lang} query={query}>
          {s && (
            <div className={`space-y-2 ${query.isPlaceholderData ? 'opacity-50' : ''}`}>
              <Line label={t(lang, 'sumVisits')} hint={t(lang, 'sumBefore').replace('{n}', String(s.previousVisits))} value={s.visits} />
              <Line label={t(lang, 'sumNew')} value={s.newCustomers} />
              <Line label={t(lang, 'sumCancel')} value={s.cancelled} />
              <Line label={t(lang, 'noShow')} value={s.noShows} />
              {s.busiestDay !== null && <Line label={t(lang, 'sumBusy')} value={format(setDay(first, s.busiestDay), 'EEEE', { locale: dateLocale(lang) })} />}
              {!s.visits && !s.cancelled && !s.noShows && !s.newCustomers && <p className="text-muted text-sm pt-2">{t(lang, 'sumNone')}</p>}
            </div>
          )}
        </Loaded>
      </section>
    </div>
  )
}

function Line({ label, hint, value }: { label: string; hint?: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between gap-4 bg-cream rounded-lg px-4 py-2.5">
      <span className="text-ink text-sm font-medium">{label}{hint && <span className="block text-muted text-xs font-normal">{hint}</span>}</span>
      <span className="text-ink text-lg font-semibold">{value}</span>
    </div>
  )
}
