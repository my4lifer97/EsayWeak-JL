import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { B, bdi, Body, Head, Icon, LoadFailed, Loading, Menu, Nothing, Screen, Seg, T, useGo, usePut, useQ, V, type At } from '../kit/ui'
import { tr } from '../strings'
import { distance, useWhere } from '../where'
import { typeLabel, useFollowed, useMyPlaces, useTypes, type BusinessResult, type BusinessType } from './data'
import { search } from './findBusiness'
import NearYou, { WhereAsk } from './NearYou'
import { BusinessLines } from './parts'

// My businesses, and next to them all the others with ways to narrow them down.
export default function Browse() {
  const { language: lang } = useCustomerAuth()
  const q = useQ(), put = usePut()
  const other = q.tab === 'other' || (q.tab !== 'mine' && !!(q.city || q.type || q.near))
  const show = (tab: string) => put({ tab, city: undefined, type: undefined, near: undefined })
  return (
    <Screen tabbed head={<Head lang={lang} back="/account/home" title={tr(lang, 'bizs')} />}>
      <Body>
        <Seg value={other ? 'other' : 'mine'} onChange={show} items={[['mine', tr(lang, 'myBiz')], ['other', tr(lang, 'otherBiz')]]} />
        {other ? <Others lang={lang} /> : <Mine lang={lang} onFind={() => show('other')} />}
      </Body>
    </Screen>
  )
}

// The same search and filters over both lists. Kept in the address, so coming back from a business
// or from the search shows the same results.
function useFilters(tab: 'mine' | 'other') {
  const q = useQ(), set = usePut()
  // closest first has its own place
  const put = (key: 'type' | 'city' | 'near', value: string) => set({ tab, [key]: value || undefined, ...(key === 'near' && { city: undefined }) })
  return { tab, type: q.type ?? '', city: q.city ?? '', near: !!q.near, put }
}

// One search for everything: a name, a city or a kind. It opens on its own and comes back with the city. Under it, how close and which kind. `kinds` are those worth offering.
function Filters({ lang, f, kinds }: { lang: string; f: ReturnType<typeof useFilters>; kinds: BusinessType[] }) {
  const go = useGo(), [at, setAt] = useState<At | null>(null)
  return (
    <>
      <V c="a-search">
        <B c="flex-1 flex items-center gap-3 min-h-[52px]" onPress={() => go(`/account/search?list=${f.tab}`)}><Icon n="search" s={20} /><T c={`flex-1 truncate ${f.city ? 'text-ink font-semibold' : ''}`}>{bdi(f.city || tr(lang, 'findWhat'))}</T></B>
        {!!f.city && <B c="a-ic -me-3" label={tr(lang, 'cityOff')} onPress={() => f.put('city', '')}><Icon n="x" s={20} /></B>}
      </V>
      <V c="flex flex-wrap gap-2.5">
        <B c="a-narrow" on={f.near} aria-pressed={f.near} onPress={() => f.put('near', f.near ? '' : '1')}><Icon n="target" s={18} />{tr(lang, 'closest')}</B>
        {(kinds.length > 1 || !!f.type) && <B c="a-narrow" on={!!f.type} label={tr(lang, 'kindOf')} onPress={setAt}>{f.type ? typeLabel(kinds, f.type, lang) : tr(lang, 'allKinds')}<Icon n="next" s={15} style={{ transform: [{ rotate: '90deg' }] }} /></B>}
      </V>
      {at && <Menu at={at} label={tr(lang, 'kindOf')} onClose={() => setAt(null)} items={[{ key: '', title: tr(lang, 'allKinds'), on: !f.type, onClick: () => f.put('type', '') },
        ...kinds.map((x) => ({ key: x.key, title: typeLabel(kinds, x.key, lang)!, on: f.type === x.key, onClick: () => f.put('type', x.key) }))]} />}
    </>
  )
}

// The ones they follow, the one they booked with last first.
function Mine({ lang, onFind }: { lang: string; onFind: () => void }) {
  const followed = useFollowed()
  const { places } = useMyPlaces()
  const f = useFilters('mine')
  const { data: types = [] } = useTypes()
  const { data = [] } = followed
  if (followed.isLoading) return <Loading lang={lang} />
  if (!followed.data) return <LoadFailed lang={lang} onRetry={() => void followed.refetch()} />
  if (data.length === 0) return <Nothing icon="heart" title={tr(lang, 'myBizNone')} sub={tr(lang, 'myBizNoneS')} action={<B c="a-btn" onPress={onFind}>{tr(lang, 'findPlace')}</B>} />
  const at = (slug: string) => places.findIndex((p) => p.slug === slug)
  const fits = (b: BusinessResult) => !f.type || b.businessTypeKey === f.type
  return (
    <>
      <Filters lang={lang} f={f} kinds={types.filter((x) => data.some((b) => b.businessTypeKey === x.key))} />
      {f.near || f.city ? <MinePlaced key={f.near ? 'near' : 'city'} lang={lang} near={f.near} city={f.city} fits={fits} />
        : <MineRows rows={data.filter(fits).sort((a, b) => at(a.slug) - at(b.slug)).map((b) => ({ b }))} lang={lang} />}
    </>
  )
}
function MineRows({ rows, lang }: { rows: { b: BusinessResult; far?: string }[]; lang: string }) {
  if (rows.length === 0) return <Nothing icon="search" title={tr(lang, 'myBizFew')} />
  return <BusinessLines lang={lang} rows={rows.map((r) => ({ ...r, b: { ...r.b, isFollowed: true } }))} />
}
// Mine by where they are: closest first, or those in one city, however its name is written.
function MinePlaced({ lang, near, city, fits }: { lang: string; near: boolean; city: string; fits: (b: BusinessResult) => boolean }) {
  const { state, at, find } = useWhere(near)
  const list = useQuery({
    queryKey: ['business-search', 'mine', near ? at : city], enabled: !near || !!at,
    queryFn: () => search({ from: near ? at : null, city: near ? '' : city, mine: true, lang }),
  })
  if (near && !at) return <WhereAsk lang={lang} state={state} find={find} mine />
  if (list.isLoading) return <Loading lang={lang} />
  if (!list.data) return <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
  return <MineRows lang={lang} rows={list.data.items.filter((x) => fits(x.business)).map((x) => ({ b: x.business, far: near && x.km != null ? distance({ km: x.km, approximate: x.approximate }, lang) : undefined }))} />
}

function Others({ lang }: { lang: string }) {
  const f = useFilters('other')
  const { data: types = [] } = useTypes()
  const { type, city, near } = f
  const list = useInfiniteQuery({
    queryKey: ['business-search', '', type, city], enabled: !near, initialPageParam: 1,
    queryFn: ({ pageParam }) => customerApi.get<{ items: BusinessResult[]; page: number; hasMore: boolean }>('/businesses/search', {
      params: { businessTypeKey: type || undefined, city: city || undefined, page: pageParam, pageSize: 12 },
    }).then((r) => r.data),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  })
  // The ones followed when this opened are on the other list. A filter still finds them, and a heart tapped here takes no card away.
  const { data: followed } = useFollowed()
  const [mine, setMine] = useState<string[] | null>(null)
  if (followed && !mine) setMine(followed.map((b) => b.slug))
  const hide = (slug: string) => !type && !city && !!mine?.includes(slug)
  const found = list.data?.pages.flatMap((p) => p.items).filter((b) => !hide(b.slug)) ?? []
  return (
    <>
      <Filters lang={lang} f={f} kinds={types} />
      {near ? <NearYou lang={lang} now type={type} hide={hide} />
        : list.isLoading ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
        : found.length === 0 && !list.hasNextPage ? <Nothing icon="search" title={tr(lang, 'noBusinessesMatch')} />
        : found.length > 0 && <BusinessLines lang={lang} rows={found.map((b) => ({ b }))} />}
      {!near && list.hasNextPage && <B c="a-btn soft" disabled={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</B>}
    </>
  )
}
