import { useState } from 'react'
import { View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { itemName } from '../lib/i18n'
import { call } from '../lib/native'
import { Avatar, B, Body, Grid, H2, Head, Icon, LoadFailed, Loading, ltr, Nothing, Row, Screen, Search, StatusBadge, T, useGo, useQ, V } from '../kit/ui'
import { tr } from '../strings'
import { dayName, dots } from '../util'
import { NewAppointment } from './BookingSheets'
import { fullName, statusOf, useCustomers, type OwnerAppt, type OwnerCustomer } from './data'
import { useMessage } from './parts'

const visitsOf = (c: OwnerCustomer, lang: string) => (c.visits === 0 ? tr(lang, 'noVisitYet') : `${c.visits} ${tr(lang, c.visits === 1 ? 'visit1' : 'visitsW')}`)

// Everyone who booked here, the latest visitor first.
export function Customers() {
  const { language: lang } = useAuth()
  const go = useGo()
  const { data = [], isLoading, isLoadingError, refetch } = useCustomers()
  const [text, setText] = useState(''), [shown, setShown] = useState(60)
  const q = text.trim().toLowerCase(), digits = q.replace(/\D/g, '').replace(/^0/, '')
  const found = data.filter((c) => !q || fullName(c).toLowerCase().includes(q) || (digits.length > 2 && c.phone.replace(/\D/g, '').includes(digits)))
  return (
    <Screen head={<Head lang={lang} back="/admin/business?tab=tools" title={tr(lang, 'custs')} />}>
      <Body>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="user" title={tr(lang, 'custNone')} sub={tr(lang, 'custNoneS')} />
          : (
            <>
              <Search value={text} onChange={setText} label={tr(lang, 'searchPlaceholder')} lang={lang} />
              {found.length === 0 ? <Nothing icon="search" title={tr(lang, 'custNoMatch')} /> : (
                <V c="a-rows">
                  {found.slice(0, shown).map((c) => (
                    <Row key={c.id} start={<Avatar name={fullName(c)} s={46} />} title={fullName(c)} onPress={() => go(`/admin/customers/${c.id}`)}
                      sub={dots(visitsOf(c, lang), c.nextVisit ? `${tr(lang, 'nextW')} ${dayName(c.nextVisit, lang)}` : c.lastVisit && `${tr(lang, 'lastW')} ${dayName(c.lastVisit, lang)}`)} />
                  ))}
                  {found.length > shown && <B c="a-btn soft" onPress={() => setShown(shown + 60)}>{tr(lang, 'more')}</B>}
                </V>
              )}
            </>
          )}
      </Body>
    </Screen>
  )
}

// One customer: reach them, book for them, and everything they had here.
export function CustomerCard() {
  const id = useQ().id
  const { language: lang } = useAuth()
  const { data, isLoading, refetch } = useCustomers()
  const c = data?.find((x) => x.id === id)
  return (
    <Screen head={<Head lang={lang} back="/admin/customers" title={tr(lang, 'custT')} />}>
      {c ? <Card c={c} lang={lang} /> : isLoading ? <Loading pad lang={lang} /> : data ? <Nothing icon="user" title={tr(lang, 'custNoMatch')} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
    </Screen>
  )
}

function Card({ c, lang }: { c: OwnerCustomer; lang: string }) {
  const go = useGo(), [adding, setAdding] = useState(false)
  const message = useMessage(c, lang)
  const list = useQuery({
    queryKey: ['appointments', 'customer', c.id],
    queryFn: () => api.get<OwnerAppt[]>('/admin/appointments', { params: { filter: 'all', customerId: c.id, take: 200 } }).then((r) => r.data),
  })
  const at = (a: OwnerAppt) => a.date + a.startTime
  const coming = (list.data ?? []).filter((a) => a.status === 'CONFIRMED').sort((a, b) => at(a).localeCompare(at(b)))
  const over = (list.data ?? []).filter((a) => a.status !== 'CONFIRMED').sort((a, b) => at(b).localeCompare(at(a)))
  const rows = (title: string, all: OwnerAppt[]) => all.length > 0 && (
    <View>
      <H2 c="mb-3">{title}</H2>
      <V c="a-rows">
        {all.map((a) => <Row key={a.id} titleC="font-medium" title={itemName(a.item, lang)} sub={`${dayName(a.date, lang)}, ${ltr(a.startTime)}`}
          end={a.status === 'COMPLETED' ? undefined : <StatusBadge lang={lang} status={statusOf(a)} />} onPress={() => go(`/admin/appointments/${a.id}`)} />)}
      </V>
    </View>
  )
  return (
    <Body>
      <V c="items-center">
        <V c="a-ring"><Avatar name={fullName(c)} s={84} /></V>
        <T role="heading" c="mt-3 text-[22px] leading-tight font-bold text-center">{fullName(c)}</T>
        <T c="a-mu mt-1 text-center">{dots(visitsOf(c, lang), c.lastVisit && `${tr(lang, 'lastW')} ${dayName(c.lastVisit, lang)}`)}</T>
      </V>
      <B c="a-btn lg" onPress={() => setAdding(true)}><Icon n="plus" s={20} />{tr(lang, 'newAppointment')}</B>
      <Grid n={2} gap={12}>
        <B c="a-btn soft" onPress={() => void message.open()}><Icon n="chat" s={18} />{tr(lang, 'message')}</B>
        <B c="a-btn soft" onPress={() => call(c.phone)}><Icon n="phone" s={18} />{tr(lang, 'call')}</B>
      </Grid>
      {list.isLoading ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
        : <>{rows(tr(lang, 'comingW'), coming)}{rows(tr(lang, 'before'), over)}</>}
      {message.sheet}
      {adding && <NewAppointment lang={lang} initialCustomer={{ customerId: c.id, label: `${fullName(c)} · ${ltr(c.phone)}` }} onClose={() => { setAdding(false); void list.refetch() }} />}
    </Body>
  )
}
