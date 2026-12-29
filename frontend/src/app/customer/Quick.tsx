import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import { itemName } from '../../lib/i18n'
import { formatPrice } from '../../lib/price'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, Head, LoadFailed, Loading } from '../ui'
import { dots } from '../util'
import { typeLabel, useBusiness, useMyPlaces, useTypes, type BusinessResult, type MyPlace } from './data'
import { Nothing } from './parts'

// Quick book: the business I booked with last is already open, so tap the service and only the day and hour are left.
export default function Quick() {
  const { language: lang } = useCustomerAuth()
  // The open business stays in the address, so Back from the times returns to it.
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => { const timer = setTimeout(() => setQuery(text.trim()), 300); return () => clearTimeout(timer) }, [text])
  const mine = useMyPlaces()
  const open = params.get('b') ?? mine.places[0]?.slug
  const { data: types } = useTypes()
  const search = useQuery({
    queryKey: ['business-search', 'quick', query],
    enabled: query.length > 1,
    queryFn: () => customerApi.get<{ items: BusinessResult[] }>('/businesses/search', { params: { query, page: 1, pageSize: 12 } }).then((r) => r.data.items),
  })
  const has = (name: string) => name.toLowerCase().includes(text.trim().toLowerCase())
  const list = mine.places.filter((p) => has(p.name))
  const others = text.trim() ? (search.data ?? []).filter((b) => !mine.places.some((p) => p.slug === b.slug)) : []
  const toggle = (slug: string) => setParams({ b: open === slug ? '' : slug }, { replace: true })
  const row = (p: MyPlace, sub: string) => <Pick key={p.slug} p={p} sub={sub} open={open === p.slug} lang={lang} onToggle={() => toggle(p.slug)} />

  return (
    <div className="a-screen">
      <Head lang={lang} back="/account/home" title={tr(lang, 'quickBook')} />
      <div className="a-body">
        <label className="a-search"><Icon n="search" s={20} /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr(lang, 'quickFind')} aria-label={tr(lang, 'quickFind')} /></label>
        {mine.isLoading ? <Loading lang={lang} /> : mine.failed ? <LoadFailed lang={lang} onRetry={mine.retry} /> : (
          <>
            {list.length > 0 && <h2 className="a-h2">{tr(lang, text ? 'places' : 'quickPick')}</h2>}
            {list.map((p) => row(p, p.last ? dots(tr(lang, 'lastTime'), itemName(p.last.item, lang)) : ''))}
            {others.length > 0 && <h2 className="a-h2">{tr(lang, 'otherBiz')}</h2>}
            {others.map((b) => row(b, dots(typeLabel(types, b.businessTypeKey, lang), b.city)))}
            {list.length + others.length === 0 && (
              !text.trim() ? <Nothing icon="shop" title={tr(lang, 'quickNone')} sub={tr(lang, 'quickNoneS')} />
                : query !== text.trim() || search.isLoading ? <Loading lang={lang} />
                : search.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void search.refetch()} />
                : <Nothing icon="search" title={tr(lang, 'noBusinessesMatch')} />
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Pick({ p, sub, open, lang, onToggle }: { p: MyPlace; sub: string; open: boolean; lang: string; onToggle: () => void }) {
  return (
    <div className="a-card a-pick">
      <button type="button" className="head" aria-expanded={open} onClick={onToggle}>
        <Avatar name={p.name} url={p.logo} s={52} />
        <span className="flex-1 min-w-0"><b className="block font-semibold text-[17px] wrap-anywhere">{p.name}</b>{sub && <span className="block a-mu wrap-anywhere">{sub}</span>}</span>
        <Icon n="next" s={18} className={`turn ${open ? 'open' : ''}`} />
      </button>
      {open && <Services p={p} lang={lang} />}
    </div>
  )
}

function Services({ p, lang }: { p: MyPlace; lang: string }) {
  const navigate = useNavigate()
  const { data: b, refetch, isLoading } = useBusiness(p.slug)
  if (!b) return isLoading ? <p className="a-mu m-0 py-3" role="status">{tr(lang, 'loading')}</p> : <LoadFailed lang={lang} onRetry={() => void refetch()} />
  // What they had last time comes first.
  const last = p.last?.item.id
  const items = b.items.filter((i) => i.isBookable).sort((x, y) => Number(y.id === last) - Number(x.id === last))
  if (b.acceptsBookings === false || items.length === 0) return <p className="a-mu m-0 py-3">{tr(lang, b.acceptsBookings === false ? 'bookingUnavailable' : 'noServices')}</p>
  return (
    <div className="list">
      {items.map((i) => (
        <button key={i.id} type="button" onClick={() => navigate(`/${p.slug}/book?itemId=${i.id}`)}>
          <span className="flex-1 min-w-0"><span className="block font-medium wrap-anywhere">{itemName(i, lang)}</span>
            <span className="block a-mu">{dots(i.durationMinutes ? `${i.durationMinutes} ${tr(lang, 'min')}` : '', i.id === last ? tr(lang, 'lastTime') : '')}</span></span>
          {i.price !== null && <bdi className="a-money">{formatPrice(i.price)}</bdi>}
          <Icon n="next" s={18} flip className="opacity-60" />
        </button>
      ))}
    </div>
  )
}
