import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { itemName } from '../lib/i18n'
import { formatPrice } from '../lib/price'
import { Avatar, B, Body, H2, Head, Icon, LoadFailed, Loading, ltr, Nothing, Screen, Search, T, useGo, usePut, useQ, V } from '../kit/ui'
import { tr } from '../strings'
import { dots } from '../util'
import { when } from './parts'
import { typeLabel, useBusiness, useFirstFree, useMyPlaces, useTypes, type BusinessResult, type MyPlace } from './data'

// Quick book: the business I booked with last is already open, so tap the service and only the day and hour are left.
export default function Quick() {
  const { language: lang } = useCustomerAuth()
  // '-' is none open.
  const q = useQ(), put = usePut(), go = useGo()
  const [text, setText] = useState(''), [query, setQuery] = useState('')
  useEffect(() => { const timer = setTimeout(() => setQuery(text.trim()), 300); return () => clearTimeout(timer) }, [text])
  const mine = useMyPlaces()
  const open = q.b ?? mine.places[0]?.slug
  const { data: types } = useTypes()
  const search = useQuery({
    queryKey: ['business-search', 'quick', query], enabled: query.length > 1,
    queryFn: () => customerApi.get<{ items: BusinessResult[] }>('/businesses/search', { params: { query, page: 1, pageSize: 12 } }).then((r) => r.data.items),
  })
  const has = (name: string) => name.toLowerCase().includes(text.trim().toLowerCase())
  const list = mine.places.filter((p) => has(p.name))
  const others = text.trim() ? (search.data ?? []).filter((b) => !mine.places.some((p) => p.slug === b.slug)) : []
  const row = (p: MyPlace, sub: string) => <Pick key={p.slug} p={p} sub={sub} open={open === p.slug} lang={lang} onToggle={() => put({ b: open === p.slug ? '-' : p.slug })} />
  return (
    <Screen head={<Head lang={lang} back="/account/home" title={tr(lang, 'quickBook')} />}>
      <Body>
        <Search value={text} onChange={setText} label={tr(lang, 'quickFind')} lang={lang} />
        {mine.isLoading ? <Loading lang={lang} /> : mine.failed ? <LoadFailed lang={lang} onRetry={mine.retry} /> : (
          <>
            {list.length > 0 && <H2>{tr(lang, text ? 'myBiz' : 'quickPick')}</H2>}
            {list.map((p) => row(p, p.last ? dots(tr(lang, 'lastTime'), itemName(p.last.item, lang)) : ''))}
            {others.length > 0 && <H2>{tr(lang, 'otherBiz')}</H2>}
            {others.map((b) => row(b, dots(typeLabel(types, b.businessTypeKey, lang), b.city)))}
            {list.length + others.length === 0 && (
              !text.trim() ? <Nothing icon="shop" title={tr(lang, 'quickNone')} sub={tr(lang, 'quickNoneS')} action={<B c="a-btn" onPress={() => go('/browse?tab=other')}>{tr(lang, 'findPlace')}</B>} />
                : query !== text.trim() || search.isLoading ? <Loading lang={lang} />
                : search.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void search.refetch()} />
                : <Nothing icon="search" title={tr(lang, 'noBusinessesMatch')} />
            )}
          </>
        )}
      </Body>
    </Screen>
  )
}

function Pick({ p, sub, open, lang, onToggle }: { p: MyPlace; sub: string; open: boolean; lang: string; onToggle: () => void }) {
  return (
    <V c="a-card a-pick">
      <B c="flex items-center gap-3.5 px-4 py-3 min-h-[76px]" aria-expanded={open} onPress={onToggle}>
        <Avatar name={p.name} url={p.logo} s={52} />
        <V c="flex-1"><T c="font-semibold text-[17px]">{p.name}</T>{!!sub && <T c="a-mu">{sub}</T>}</V>
        <Icon n="next" s={18} c="opacity-60" style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }} />
      </B>
      {open && <Services p={p} lang={lang} />}
    </V>
  )
}

function Services({ p, lang }: { p: MyPlace; lang: string }) {
  const go = useGo()
  const { data: b, refetch, isLoading } = useBusiness(p.slug)
  // What they had last time comes first.
  const last = p.last?.item.id
  const items = (b?.items ?? []).filter((i) => i.isBookable).sort((x, y) => Number(y.id === last) - Number(x.id === last))
  const first = items[0], free = useFirstFree(b?.acceptsBookings === false ? undefined : b, first?.id).data
  if (!b) return isLoading ? <T c="a-mu px-4 py-3" role="status">{tr(lang, 'loading')}</T> : <LoadFailed lang={lang} onRetry={() => void refetch()} />
  if (b.acceptsBookings === false || items.length === 0) return <T c="a-mu px-4 py-3">{tr(lang, b.acceptsBookings === false ? 'bookingUnavailable' : 'noServices')}</T>
  return (
    <View style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
      {/* One tap: the nearest free time, and only Confirm is left. */}
      {free && (
        <B c="flex items-center gap-3 p-3 mb-2 min-h-[60px] rounded-[18px] bg-accent text-on" onPress={() => go(`/${p.slug}/book?itemId=${first.id}&date=${free.date}&time=${free.time}&go=1`)}>
          <Icon n="bolt" s={22} />
          <V c="flex-1"><T c="font-semibold">{tr(lang, 'soonest')}: {when(free.date, free.time, lang)}</T><T c="text-sm">{itemName(first, lang)}</T></V>
          <Icon n="next" s={18} flip />
        </B>
      )}
      {items.map((i) => (
        <B key={i.id} c="a-hr flex items-center gap-3 p-2.5 min-h-[60px]" onPress={() => go(`/${p.slug}/book?itemId=${i.id}`)}>
          <V c="flex-1"><T c="font-medium">{itemName(i, lang)}</T><T c="a-mu">{dots(i.durationMinutes ? `${i.durationMinutes} ${tr(lang, 'min')}` : '', i.id === last ? tr(lang, 'lastTime') : '')}</T></V>
          {i.price !== null && <T c="a-money">{ltr(formatPrice(i.price))}</T>}
          <Icon n="next" s={18} flip c="opacity-60" />
        </B>
      ))}
    </View>
  )
}
