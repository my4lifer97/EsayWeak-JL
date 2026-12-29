import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCustomerAuth } from '../../lib/customerAuth'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, BackBtn, LoadFailed, Loading, useBack } from '../ui'
import { dots } from '../util'
import { distance, useWhere } from '../where'
import { typeLabel, useMyPlaces, useTypes } from './data'
import { search, recents, remember, type City, type Found } from './findBusiness'
import { markFor } from './Storefront'

// The one search for businesses: by name, by city or by kind. A business opens its page; a city, a
// kind or "closest to me" goes back to the list it was opened from (`list`), narrowed down.
export default function Search() {
  const { language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = params.get('list') === 'mine' ? 'mine' : 'other'
  const leave = useBack(`/browse?tab=${tab}`)
  const [first] = useState(params.get('q') ?? '')
  const [text, setText] = useState(first)
  const [asked, setAsked] = useState(first)
  const word = text.trim()
  // Kept in the address, so coming back from a business shows the same results.
  useEffect(() => {
    if (word === asked) return
    const timer = setTimeout(() => {
      setAsked(word)
      setParams((p) => { if (word) p.set('q', word); else p.delete('q'); return p }, { replace: true })
    }, 250)
    return () => clearTimeout(timer)
  }, [word, asked, setParams])

  const { at } = useWhere()
  const { data: types = [] } = useTypes()
  const { places: mine } = useMyPlaces()
  const [last] = useState(recents)
  const found = useQuery({
    queryKey: ['business-search', 'words', lang, asked, at],
    enabled: asked.length > 1,
    placeholderData: keepPreviousData,
    queryFn: () => search({ from: at, query: asked, lang }),
  })
  // The name of the town they are in, once the phone's location is known.
  const here = useQuery({ queryKey: ['business-search', 'here', lang, at], enabled: !!at, queryFn: () => search({ from: at, lang }).then((r) => r.here) }).data

  const list = (more: Record<string, string>) => navigate(`/browse?${new URLSearchParams({ tab, ...more })}`, { replace: true })
  function open(b: { slug: string; name: string; }) { remember({ slug: b.slug, name: b.name }); navigate(`/${b.slug}`) }
  function goTo(city: string) { remember({ city }); list({ city }) }

  const kinds = word.length > 1 ? types.filter((x) => [x.displayNameHe, x.displayNameAr, x.displayNameEn].some((n) => n?.toLowerCase().includes(word.toLowerCase()))).slice(0, 3) : []
  const rest = mine.filter((p) => !last.some((r) => 'slug' in r && r.slug === p.slug)).slice(0, 6)
  const none = found.data && !found.isPlaceholderData && asked === word && !found.data.items.length && !found.data.places.length && !kinds.length
  return (
    <div className="a-suggest">
      <form className="top" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur() }}>
        <BackBtn lang={lang} onClick={leave} />
        <label className="a-search"><input autoFocus={!first} type="search" enterKeyHint="search" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr(lang, 'findWhat')} aria-label={tr(lang, 'findWhat')} />
          {text ? <button type="button" className="a-ic -me-3" aria-label={tr(lang, 'findClear')} onClick={(e) => { setText(''); e.currentTarget.closest('label')?.querySelector('input')?.focus() }}><Icon n="x" s={20} /></button> : <Icon n="search" s={20} />}
        </label>
      </form>
      <div className="list">
        {word.length < 2 ? (
          <>
            <Plain icon="target" title={tr(lang, 'closest')} sub={here ? `${tr(lang, 'findHere')}: ${here.name}` : at ? undefined : tr(lang, 'findAskS')} onClick={() => list({ near: '1' })} />
            {last.length > 0 && <h2>{tr(lang, 'findRecent')}</h2>}
            {last.map((r) => 'slug' in r ? <Plain key={r.slug} icon="clock" title={r.name} onClick={() => open(r)} /> : <Plain key={`/${r.city}`} icon="clock" title={r.city} sub={tr(lang, 'findTown')} onClick={() => goTo(r.city)} />)}
            {rest.length > 0 && <h2>{tr(lang, 'myBiz')}</h2>}
            {rest.map((p) => <button key={p.slug} type="button" className="a-line-row" onClick={() => open(p)}><Avatar name={p.name} url={p.logo} s={46} /><b className="flex-1 min-w-0 font-semibold wrap-anywhere"><bdi>{p.name}</bdi></b></button>)}
          </>
        ) : (
          <>
            {found.data?.places.map((p: City) => <Plain key={p.name} icon="pin" title={p.name} sub={tr(lang, 'findTown')} onClick={() => goTo(p.name)} />)}
            {kinds.map((x) => <Plain key={x.key} icon={markFor(x.key)} title={typeLabel(types, x.key, lang)!} sub={tr(lang, 'kindOf')} onClick={() => list({ type: x.key })} />)}
            {found.data?.items.slice(0, 30).map((b) => <BizRow key={b.business.slug} b={b} lang={lang} onClick={() => open(b.business)} />)}
            {found.isLoading && <Loading lang={lang} />}
            {found.isLoadingError && <LoadFailed lang={lang} onRetry={() => void found.refetch()} />}
            {none && <p role="status" className="a-mu text-center py-6 m-0">{tr(lang, 'noBusinessesMatch')}</p>}
          </>
        )}
      </div>
    </div>
  )
}

function BizRow({ b, lang, onClick }: { b: Found; lang: string; onClick: () => void }) {
  const { data: types } = useTypes()
  return (
    <button type="button" className="a-line-row" onClick={onClick}>
      <Avatar name={b.business.name} url={b.business.logo} s={46} />
      <span className="flex-1 min-w-0">
        <b className="block font-semibold wrap-anywhere"><bdi>{b.business.name}</bdi></b>
        <span className="block a-mu">{dots(typeLabel(types, b.business.businessTypeKey, lang), b.business.city)}</span>
      </span>
      {b.km != null && <bdi className="a-ac font-semibold text-sm flex-none">{distance({ km: b.km, approximate: b.approximate }, lang)}</bdi>}
    </button>
  )
}

const Plain = ({ icon, title, sub, onClick }: { icon: 'pin' | 'clock' | 'target' | ReturnType<typeof markFor>; title: string; sub?: string; onClick: () => void }) => (
  <button type="button" className="a-line-row" onClick={onClick}>
    <span className="sign"><Icon n={icon} s={21} /></span>
    <span className="flex-1 min-w-0"><b className="block font-semibold wrap-anywhere"><bdi>{title}</bdi></b>{sub && <span className="block a-mu">{sub}</span>}</span>
  </button>
)
