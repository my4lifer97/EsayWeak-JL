import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { addMonths, format, parseISO, setDay } from 'date-fns'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateLocale } from '../lib/dateLocale'
import { localToday } from '../lib/localDate'
import { B, Body, Head, Icon, LoadFailed, Loading, Quiet, Row, Screen, T, V } from '../kit/ui'
import { tr } from '../strings'

type Summary = { month: string; visits: number; cancelled: number; noShows: number; newCustomers: number; busiestDay: number | null; previousVisits: number }

// One month in numbers, the present one first.
export default function Month() {
  const { language: lang } = useAuth()
  const now = localToday().slice(0, 7), [month, setMonth] = useState(now)
  const first = parseISO(`${month}-01`), move = (n: number) => setMonth(format(addMonths(first, n), 'yyyy-MM'))
  const { data: s, isLoading, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: ['month', month], placeholderData: keepPreviousData,
    queryFn: () => api.get<Summary>('/admin/summary', { params: { month } }).then((r) => r.data),
  })
  const nothing = s && !s.visits && !s.cancelled && !s.noShows && !s.newCustomers
  return (
    <Screen head={<Head lang={lang} back="/admin/business?tab=tools" title={tr(lang, 'sumT')} />}>
      <Body>
        <V c="flex items-center gap-2">
          <B c="a-ic" label={tr(lang, 'monthPrev')} onPress={() => move(-1)}><Icon n="back" flip /></B>
          <T role="heading" c="flex-1 text-center text-lg font-semibold" aria-live="polite">{format(first, 'LLLL yyyy', { locale: dateLocale(lang) })}</T>
          <B c="a-ic" label={tr(lang, 'monthNext')} disabled={month >= now} s={{ opacity: month >= now ? 0.3 : 1 }} onPress={() => move(1)}><Icon n="next" flip /></B>
        </V>
        {isLoading ? <Loading lang={lang} /> : isError || !s ? <LoadFailed lang={lang} onRetry={() => void refetch()} /> : (
          <V c="a-rows" s={{ opacity: isPlaceholderData ? 0.5 : 1 }}>
            <Row icon="check" title={tr(lang, 'sumVisits')} sub={tr(lang, 'sumBefore').replace('{n}', String(s.previousVisits))} end={<Big n={s.visits} />} />
            <Row icon="user" title={tr(lang, 'sumNew')} end={<Big n={s.newCustomers} />} />
            <Row icon="x" title={tr(lang, 'sumCancel')} end={<Big n={s.cancelled} />} />
            <Row icon="wait" title={tr(lang, 'noShow')} end={<Big n={s.noShows} />} />
            {s.busiestDay !== null && <Row icon="cal" title={tr(lang, 'sumBusy')} end={format(setDay(first, s.busiestDay), 'EEEE', { locale: dateLocale(lang) })} />}
          </V>
        )}
        {nothing && !isPlaceholderData && <Quiet>{tr(lang, 'sumNone')}</Quiet>}
      </Body>
    </Screen>
  )
}

const Big = ({ n }: { n: number }) => <T c="text-[20px] font-bold tabular-nums">{n}</T>
