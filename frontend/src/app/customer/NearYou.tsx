import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { customerApi } from '../../lib/customerApi'
import Icon from '../icons'
import { tr } from '../strings'
import { LoadFailed, Loading } from '../ui'
import { distance, useWhere, type Point } from '../where'
import type { BusinessResult } from './data'
import { BusinessLine, BusinessTile } from './parts'

type Near = { business: BusinessResult; km: number; approximate: boolean }

// Businesses close to the customer. The phone's question about location comes only after they tap
// the button here (or, with `now`, one on the page around it); from then on this opens by itself.
export default function NearYou({ lang, now, type, hide }: { lang: string; now?: boolean; type?: string; hide?: (slug: string) => boolean }) {
  const navigate = useNavigate()
  const { state, at, find } = useWhere(now)

  const near = useQuery({
    queryKey: ['business-search', 'near', at?.lat, at?.lng, type],
    enabled: !!at,
    queryFn: () => customerApi.post<Near[]>('/businesses/near', { ...at, ...(type && { businessTypeKey: type }) }).then((r) => r.data),
  })
  // An older server doesn't know the kind and answers with all of them.
  const found = near.data?.filter(({ business: b }) => !hide?.(b.slug) && (!type || b.businessTypeKey === type))

  return (
    <section>
      {!now && <h2 className="a-h2 mb-3">{tr(lang, 'near')}</h2>}
      {!at ? (
        <WhereAsk lang={lang} state={state as 'ask'} find={find} />
      ) : near.isLoading ? <Loading lang={lang} />
        : !found ? <LoadFailed lang={lang} onRetry={() => void near.refetch()} />
        : found.length === 0 ? <div className="a-card flex items-center gap-3"><span className="flex-1">{tr(lang, 'nearNone')}</span><button type="button" className="a-btn link" onClick={() => navigate('/browse?tab=other')}>{tr(lang, 'seeAll')}</button></div>
        : now ? <ul className="a-lines">{found.map((n) => <BusinessLine key={n.business.slug} b={n.business} lang={lang} far={distance(n, lang)} />)}</ul>
        : <div className="a-grid">{found.map((n, i) => <BusinessTile key={n.business.slug} b={n.business} n={i} lang={lang} far={distance(n, lang)} />)}</div>}
    </section>
  )
}

// What to do before the location is known: why it is asked for, and a city instead when it can't be had.
export function WhereAsk({ lang, state, find, mine }: { lang: string; state: 'ask' | 'wait' | 'off' | Point; find: () => Promise<unknown>; mine?: boolean }) {
  const navigate = useNavigate()
  const { data: cities = [] } = useQuery<string[]>({ queryKey: ['business-cities'], enabled: state === 'off', queryFn: () => customerApi.get('/businesses/cities').then((r) => r.data) })
  return (
    <div className="a-card flex flex-col gap-3.5">
      <div className="flex items-start gap-3"><Icon n="pin" className="a-ac mt-0.5" /><p className="m-0 flex-1" role="status">{tr(lang, state === 'ask' ? 'nearAsk' : state === 'wait' ? 'nearWait' : 'nearOff')}</p></div>
      {state !== 'wait' && <button type="button" className={`a-btn ${state === 'off' ? 'soft' : ''}`} onClick={() => void find()}>{tr(lang, state === 'off' ? 'tryAgain' : 'nearShow')}</button>}
      {state === 'off' && cities.length > 0 && (
        <select className="a-input" value="" aria-label={tr(lang, 'chooseCity')} onChange={(e) => navigate(`/browse?tab=${mine ? 'mine' : 'other'}&city=${encodeURIComponent(e.target.value)}`)}>
          <option value="" data-prompt>{tr(lang, 'chooseCity')}</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      )}
    </div>
  )
}
