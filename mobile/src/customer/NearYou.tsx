import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { View } from 'react-native'
import { customerApi } from '../lib/customerApi'
import { B, Grid, H2, Icon, LoadFailed, Loading, T, useGo, V } from '../kit/ui'
import { Select } from '../kit/pickers'
import { tr } from '../strings'
import { distance, useWhere, type Point } from '../where'
import type { BusinessResult } from './data'
import { BusinessLines, BusinessTile } from './parts'

type Near = { business: BusinessResult; km: number; approximate: boolean }

// Businesses close to the customer. The phone's question about location comes only after they tap
// the button here (or, with `now`, one on the page around it); from then on this opens by itself.
export default function NearYou({ lang, now, type, hide }: { lang: string; now?: boolean; type?: string; hide?: (slug: string) => boolean }) {
  const go = useGo()
  const { state, at, find } = useWhere(now)
  const near = useQuery({
    queryKey: ['business-search', 'near', at?.lat, at?.lng, type], enabled: !!at,
    queryFn: () => customerApi.post<Near[]>('/businesses/near', { ...at, ...(type && { businessTypeKey: type }) }).then((r) => r.data),
  })
  // An older server doesn't know the kind and answers with all of them.
  const found = near.data?.filter(({ business: b }) => !hide?.(b.slug) && (!type || b.businessTypeKey === type))
  return (
    <View style={{ gap: 12 }}>
      {!now && <H2>{tr(lang, 'near')}</H2>}
      {!at ? <WhereAsk lang={lang} state={state} find={find} />
        : near.isLoading ? <Loading lang={lang} />
        : !found ? <LoadFailed lang={lang} onRetry={() => void near.refetch()} />
        : found.length === 0 ? <V c="a-card flex items-center gap-3"><T c="flex-1">{tr(lang, 'nearNone')}</T><B c="a-btn link" onPress={() => go('/browse?tab=other')}>{tr(lang, 'seeAll')}</B></V>
        : now ? <BusinessLines lang={lang} rows={found.map((n) => ({ b: n.business, far: distance(n, lang) }))} />
        : <Grid n={2} gap={12}>{found.map((n, i) => <BusinessTile key={n.business.slug} b={n.business} n={i} lang={lang} far={distance(n, lang)} />)}</Grid>}
    </View>
  )
}

// What to do before the location is known: why it is asked for, and a city instead when it can't be had.
export function WhereAsk({ lang, state, find, mine }: { lang: string; state: 'ask' | 'wait' | 'off' | Point; find: () => Promise<unknown>; mine?: boolean }) {
  const go = useGo(), [city, setCity] = useState('')
  const { data: cities = [] } = useQuery<string[]>({ queryKey: ['business-cities'], enabled: state === 'off', queryFn: () => customerApi.get('/businesses/cities').then((r) => r.data) })
  return (
    <V c="a-card gap-3.5">
      <V c="flex items-start gap-3"><Icon n="pin" c="a-ac mt-0.5" /><T c="flex-1" role="status">{tr(lang, state === 'ask' ? 'nearAsk' : state === 'wait' ? 'nearWait' : 'nearOff')}</T></V>
      {state !== 'wait' && <B c={`a-btn ${state === 'off' ? 'soft' : ''}`} onPress={() => void find()}>{tr(lang, state === 'off' ? 'tryAgain' : 'nearShow')}</B>}
      {state === 'off' && cities.length > 0 && <Select hideLabel label={tr(lang, 'chooseCity')} prompt={tr(lang, 'chooseCity')} value={city} options={cities.map((c) => ({ value: c, label: c }))} onChange={(c) => { setCity(c); go(`/browse?tab=${mine ? 'mine' : 'other'}&city=${encodeURIComponent(c)}`) }} />}
    </V>
  )
}
