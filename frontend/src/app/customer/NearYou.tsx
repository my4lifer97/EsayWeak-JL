import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { customerApi } from '../../lib/customerApi'
import Icon from '../icons'
import { tr } from '../strings'
import { LoadFailed, Loading } from '../ui'
import { whereAmI, type Point } from '../where'
import type { BusinessResult } from './data'
import { BusinessTile } from './parts'

const ON = 'nearOn'
type Near = { business: BusinessResult; km: number; approximate: boolean }

const distance = (n: Near, lang: string) =>
  (n.approximate ? '~' : '') + (n.km < 1 ? `${Math.max(100, Math.round(n.km * 10) * 100)} ${tr(lang, 'meters')}` : `${n.km < 10 ? n.km : Math.round(n.km)} ${tr(lang, 'km')}`)

// Businesses close to the customer. The phone's question about location comes only after they tap
// the button here; from then on this opens by itself.
export default function NearYou({ lang }: { lang: string }) {
  const navigate = useNavigate()
  const [state, setState] = useState<'ask' | 'wait' | 'off' | Point>(() => (localStorage.getItem(ON) ? 'wait' : 'ask'))
  const at = typeof state === 'object' ? state : null

  const find = useCallback(async () => {
    setState('wait')
    try {
      setState(await whereAmI())
      localStorage.setItem(ON, '1')
    } catch { setState('off'); localStorage.removeItem(ON) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (state === 'wait') void find() }, [])

  const near = useQuery({
    queryKey: ['business-search', 'near', at?.lat, at?.lng],
    enabled: !!at,
    queryFn: () => customerApi.post<Near[]>('/businesses/near', at).then((r) => r.data),
  })
  const { data: cities = [] } = useQuery<string[]>({ queryKey: ['business-cities'], enabled: state === 'off', queryFn: () => customerApi.get('/businesses/cities').then((r) => r.data) })

  return (
    <section>
      <h2 className="a-h2 mb-3">{tr(lang, 'near')}</h2>
      {!at ? (
        <div className="a-card flex flex-col gap-3.5">
          <div className="flex items-start gap-3"><Icon n="pin" className="a-ac mt-0.5" /><p className="m-0 flex-1" role="status">{tr(lang, state === 'ask' ? 'nearAsk' : state === 'wait' ? 'nearWait' : 'nearOff')}</p></div>
          {state !== 'wait' && <button type="button" className={`a-btn ${state === 'off' ? 'soft' : ''}`} onClick={() => void find()}>{tr(lang, state === 'off' ? 'tryAgain' : 'nearShow')}</button>}
          {state === 'off' && cities.length > 0 && (
            <select className="a-input" value="" aria-label={tr(lang, 'chooseCity')} onChange={(e) => navigate(`/browse?city=${encodeURIComponent(e.target.value)}`)}>
              <option value="" data-prompt>{tr(lang, 'chooseCity')}</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
        </div>
      ) : near.isLoading ? <Loading lang={lang} />
        : !near.data ? <LoadFailed lang={lang} onRetry={() => void near.refetch()} />
        : near.data.length === 0 ? <div className="a-card flex items-center gap-3"><span className="flex-1">{tr(lang, 'nearNone')}</span><button type="button" className="a-btn link" onClick={() => navigate('/browse')}>{tr(lang, 'seeAll')}</button></div>
        : <div className="a-grid">{near.data.map((n, i) => <BusinessTile key={n.business.slug} b={n.business} n={i} lang={lang} far={distance(n, lang)} />)}</div>}
    </section>
  )
}
