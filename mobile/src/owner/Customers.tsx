import { useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { itemName } from '../lib/i18n'
import { call } from '../lib/native'
import { Area, Avatar, B, Badge, Body, Grid, H2, Head, Icon, LoadFailed, Loading, ltr, Nothing, Row, Screen, Search, Seg, StatusBadge, T, toast, useGo, useQ, useUnsaved, V } from '../kit/ui'
import { tr } from '../strings'
import { dayName, dots } from '../util'
import { NewAppointment } from './BookingSheets'
import { fullName, statusOf, useCustomers, useFollowers, type OwnerAppt, type OwnerCustomer } from './data'
import { BlockBtn, useMessage } from './parts'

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
                    <Row key={c.id} start={<Avatar name={fullName(c)} s={46} />} title={fullName(c)} onPress={() => go(`/admin/customers/${c.id}`)} end={c.blocked ? <Badge look="off">{tr(lang, 'blockedW')}</Badge> : undefined}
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

// Everyone who follows the business, the newest first. One tap blocks someone.
export function Followers() {
  const { language: lang } = useAuth()
  const go = useGo()
  const { data = [], isLoading, isLoadingError, refetch } = useFollowers()
  const [text, setText] = useState(''), [shown, setShown] = useState(60)
  const [only, setOnly] = useState('all')
  const q = text.trim().toLowerCase()
  const found = data.filter((f) => f.name.toLowerCase().includes(q) && (only === 'all' || f.blocked === (only === 'blocked')))
  return (
    <Screen head={<Head lang={lang} back="/admin/business" title={tr(lang, 'followersT')} />}>
      <Body>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="heart" title={tr(lang, 'follNone')} sub={tr(lang, 'follNoneS')} />
          : (
            <>
              <Search value={text} onChange={setText} label={tr(lang, 'follFind')} lang={lang} />
              <Seg value={only} onChange={(k) => { setOnly(k); setShown(60) }} items={[['all', tr(lang, 'all')], ['open', tr(lang, 'openF')], ['blocked', tr(lang, 'blockedF')]]} />
              {found.length === 0 ? <Nothing icon={q ? 'search' : 'user'} title={tr(lang, q ? 'custNoMatch' : only === 'blocked' ? 'noneBlocked' : 'noneThere')} /> : (
                <V c="a-rows">
                  {found.slice(0, shown).map((f) => {
                    const who = <><Avatar name={f.name} s={46} /><V c="flex-1"><T c="font-semibold">{f.name}</T>{(f.blocked || !!f.customerId) && <T c="a-mu">{tr(lang, f.blocked ? 'blockedW' : 'customer')}</T>}</V></>
                    return (
                      <V key={f.accountId} c="a-row">
                        {f.customerId ? <B c="flex-1 flex items-center gap-3" onPress={() => go(`/admin/customers/${f.customerId}`)}>{who}</B> : <V c="flex-1 flex items-center gap-3">{who}</V>}
                        <BlockBtn accountId={f.accountId} blocked={f.blocked} lang={lang} />
                      </V>
                    )
                  })}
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

// What the owner writes for themselves about a customer.
function Notes({ c, lang }: { c: OwnerCustomer; lang: string }) {
  const client = useQueryClient(), saved = c.ownerNotes ?? ''
  const [text, setText] = useState(saved), [busy, setBusy] = useState(false)
  const changed = text.trim() !== saved, leaving = useUnsaved(changed, lang)
  async function save() {
    setBusy(true)
    try {
      await api.put(`/admin/customers/${c.id}/notes`, { notes: text.trim() })
      await Promise.all([['owner-customers'], ['appointments']].map((queryKey) => client.invalidateQueries({ queryKey })))
      toast(tr(lang, 'noteSaved'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'failedToSave')) } finally { setBusy(false) }
  }
  return (
    <V c="a-card">
      <Area label={tr(lang, 'privT')} rows={2} value={text} maxLength={1000} onChange={setText} />
      <T c="a-mu mt-1.5">{tr(lang, 'privS')}</T>
      {changed && <B c="a-btn link" disabled={busy} onPress={() => void save()}>{tr(lang, 'saveNote')}</B>}
      {leaving}
    </V>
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
          end={statusOf(a) === 'COMPLETED' ? undefined : <StatusBadge lang={lang} status={statusOf(a)} />} onPress={() => go(`/admin/appointments/${a.id}`)} />)}
      </V>
    </View>
  )
  return (
    <Body>
      <V c="items-center">
        <V c="a-ring"><Avatar name={fullName(c)} s={84} /></V>
        <T role="heading" c="mt-3 text-[22px] leading-tight font-bold text-center">{fullName(c)}</T>
        <T c="a-mu mt-1 text-center">{dots(visitsOf(c, lang), c.lastVisit && `${tr(lang, 'lastW')} ${dayName(c.lastVisit, lang)}`, c.noShows ? tr(lang, 'noShowN').replace('{n}', String(c.noShows)) : null)}</T>
      </V>
      <B c="a-btn lg" onPress={() => setAdding(true)}><Icon n="plus" s={20} />{tr(lang, 'newAppointment')}</B>
      <Grid n={2} gap={12}>
        <B c="a-btn soft" onPress={() => void message.open()}><Icon n="chat" s={18} />{tr(lang, 'message')}</B>
        <B c="a-btn soft" onPress={() => call(c.phone)}><Icon n="phone" s={18} />{tr(lang, 'call')}</B>
      </Grid>
      {c.ownerNotes !== undefined && <Notes c={c} lang={lang} />}
      {c.accountId && (
        <V c="gap-2">
          {c.blocked && <T c="a-mu text-center">{tr(lang, 'blockedO')}</T>}
          <BlockBtn accountId={c.accountId} blocked={c.blocked} lang={lang} />
        </V>
      )}
      {list.isLoading ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
        : <>{rows(tr(lang, 'comingW'), coming)}{rows(tr(lang, 'before'), over)}</>}
      {message.sheet}
      {adding && <NewAppointment lang={lang} initialCustomer={{ customerId: c.id, label: `${fullName(c)} · ${ltr(c.phone)}` }} onClose={() => { setAdding(false); void list.refetch() }} />}
    </Body>
  )
}
