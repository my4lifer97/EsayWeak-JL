import { useNavigate, useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { customerApi } from '../../lib/customerApi'
import { mediaUrl } from '../../lib/media'
import { useCustomerAuth } from '../../lib/customerAuth'
import Icon from '../icons'
import { forgetPush } from '../push'
import { PushOffer, PushSwitch } from '../PushOffer'
import { ChatList } from '../shared/Chat'
import { tr, type AnyKey } from '../strings'
import { Avatar, BackBtn, Head, Hello, LangMenu, LangPill, LoadFailed, Loading, Logo, Row, ThemeBtn, useAppLang, useBack } from '../ui'
import { rememberSide } from '../util'
import { distance, useWhere } from '../where'
import { typeLabel, useChats, useFeed, useFollowed, useMyPlaces, useTypes, type BusinessResult, type BusinessType, type MyPlace } from './data'
import { search } from './findBusiness'
import NearYou, { WhereAsk } from './NearYou'
import { BookingTicket, BusinessLine, Nothing } from './parts'

// Home answers in this order: when is my next booking, how do I book, what is new at my businesses, what is close by.
export function Home() {
  const { user } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const navigate = useNavigate()
  const { next, places, isLoading, failed, retry } = useMyPlaces()

  return (
    <div className="a-screen tabbed">
      <Hello lang={lang} onLang={setLang} name={user?.name ?? ''} first={user?.name ?? ''} mark={<Logo s={30} />}
        start={<button type="button" className="flex-none" aria-label={tr(lang, 'me')} onClick={() => navigate('/account/me')}><Avatar name={user?.name ?? ''} s={46} /></button>} />
      {/* Only for someone new: whoever has booked before wants their booking at the top. */}
      {!isLoading && !failed && places.length === 0 && (
        <div className="flex flex-col items-center text-center px-5">
          <span className="a-ring logo"><Logo s={58} /></span>
          <h1 className="m-0 mt-3 text-[25px] leading-tight font-bold">{tr(lang, 'startT')}</h1>
          <p className="a-mu m-0 mt-1">{tr(lang, 'homeSub')}</p>
        </div>
      )}
      <div className="a-body" style={{ paddingTop: 16 }}>
        {next && (
          <section>
            <h2 className="a-h2 mb-3">{tr(lang, 'nextUp')}</h2>
            <BookingTicket appt={next} lang={lang} foot={
              <>
                {next.takesMessages !== false && <button type="button" onClick={() => navigate(`/account/chats/${next.businessSlug}`)}>{tr(lang, 'message')}</button>}
                <button type="button" onClick={() => navigate(`/account/bookings/${next.id}`)}>{tr(lang, 'edit')}</button>
              </>} />
          </section>
        )}
        <div className="a-two">
          <button type="button" className="main" onClick={() => navigate('/account/quick')}><Icon n="bolt" s={30} /><b>{tr(lang, 'quickBook')}</b><span>{tr(lang, 'quickS')}</span></button>
          <button type="button" onClick={() => navigate('/browse')}><Icon n="shop" s={30} /><b>{tr(lang, 'bizs')}</b><span>{tr(lang, 'bizsS')}</span></button>
        </div>
        <PushOffer side="customer" lang={lang} />
        {isLoading ? <Loading lang={lang} />
          : failed ? <LoadFailed lang={lang} onRetry={retry} />
          : (
            <>
              <Feed lang={lang} />
              {places.length > 0 && (
                <section>
                  <h2 className="a-h2 mb-3">{tr(lang, 'places')}</h2>
                  <PlaceRow places={places} />
                </section>
              )}
              <NearYou lang={lang} />
            </>
          )}
      </div>
    </div>
  )
}

// The newest photos and videos of the businesses they follow.
function Feed({ lang }: { lang: string }) {
  const navigate = useNavigate()
  const { data = [] } = useFeed()
  if (data.length === 0) return null
  return (
    <section>
      <h2 className="a-h2 mb-3">{tr(lang, 'feedT')}</h2>
      <div className="a-slider">
        {data.map((p) => (
          <button key={p.id} type="button" className="a-new" aria-label={[p.businessName, p.caption].filter(Boolean).join(': ')} onClick={() => navigate(`/${p.businessSlug}?tab=posts&post=${p.id}`)}>
            {p.isVideo && !p.coverUrl ? <video src={`${mediaUrl(p.url)}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} /> : <img src={mediaUrl(p.coverUrl ?? p.url)} alt="" loading="lazy" />}
            {p.isVideo && <span className="sign"><Icon n="play" s={16} /></span>}
            <span className="who"><Avatar name={p.businessName} url={p.logo} s={26} /><span className="truncate">{p.businessName}</span></span>
          </button>
        ))}
      </div>
    </section>
  )
}

function PlaceRow({ places }: { places: MyPlace[] }) {
  const navigate = useNavigate()
  return (
    <div className="a-slider" style={{ gap: 16 }}>
      {places.slice(0, 12).map(({ slug, name, logo }) => (
        <button key={slug} type="button" className="a-place" onClick={() => navigate(`/${slug}`)}>
          <span className="a-ring"><Avatar name={name} url={logo} s={62} /></span>{name}
        </button>
      ))}
    </div>
  )
}

// My businesses, and next to them all the others with ways to narrow them down.
export function Find() {
  const { language: lang } = useCustomerAuth()
  // Kept in the address so coming back from a business shows the same results.
  const [params, setParams] = useSearchParams()
  const other = params.get('tab') === 'other' || (params.get('tab') !== 'mine' && ['city', 'type', 'near'].some((k) => params.has(k)))
  const seg = (on: boolean, label: AnyKey, to: Record<string, string>) => <button type="button" className={`a-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { if (!on) setParams(to, { replace: true }) }}>{tr(lang, label)}</button>
  return (
    <div className="a-screen tabbed">
      <Head lang={lang} back="/account/home" title={tr(lang, 'bizs')} />
      <div className="a-body">
        <div className="a-seg">{seg(!other, 'myBiz', {})}{seg(other, 'otherBiz', { tab: 'other' })}</div>
        {other ? <Others lang={lang} /> : <Mine lang={lang} onFind={() => setParams({ tab: 'other' }, { replace: true })} />}
      </div>
    </div>
  )
}

// The same search and filters over both lists. Kept in the address, so coming back from a business
// or from the search shows the same results.
function useFilters(tab: 'mine' | 'other') {
  const [params, setParams] = useSearchParams()
  function put(key: string, value: string) {
    setParams((p) => {
      p.set('tab', tab)
      if (value) p.set(key, value); else p.delete(key)
      if (key === 'near') p.delete('city') // closest first has its own place
      return p
    }, { replace: true })
  }
  return { tab, type: params.get('type') ?? '', city: params.get('city') ?? '', near: params.has('near'), put }
}

// One search for everything: a name, a city or a kind. It opens on its own and comes back with the city. Under it, how close and which kind. `kinds` are those worth offering.
function Filters({ lang, f, kinds }: { lang: string; f: ReturnType<typeof useFilters>; kinds: BusinessType[] }) {
  const navigate = useNavigate()
  return (
    <>
      <div className="a-search">
        <button type="button" className="a-find" onClick={() => navigate(`/account/search?list=${f.tab}`)}>
          <Icon n="search" s={20} /><span className={`flex-1 truncate ${f.city ? 'text-ink font-semibold' : ''}`}><bdi>{f.city || tr(lang, 'findWhat')}</bdi></span>
        </button>
        {f.city && <button type="button" className="a-ic -me-3" aria-label={tr(lang, 'cityOff')} onClick={() => f.put('city', '')}><Icon n="x" s={20} /></button>}
      </div>
      <div className="a-narrow">
        <button type="button" aria-pressed={f.near} onClick={() => f.put('near', f.near ? '' : '1')}><Icon n="target" s={18} />{tr(lang, 'closest')}</button>
        {(kinds.length > 1 || f.type) && (
          <select value={f.type} data-on={!!f.type} onChange={(e) => f.put('type', e.target.value)} aria-label={tr(lang, 'kindOf')}>
            <option value="">{tr(lang, 'allKinds')}</option>
            {kinds.map((x) => <option key={x.key} value={x.key}>{typeLabel(kinds, x.key, lang)}</option>)}
          </select>
        )}
      </div>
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
  if (data.length === 0) return <Nothing icon="heart" title={tr(lang, 'myBizNone')} sub={tr(lang, 'myBizNoneS')} action={<button type="button" className="a-btn" onClick={onFind}>{tr(lang, 'findPlace')}</button>} />
  const at = (slug: string) => places.findIndex((p) => p.slug === slug)
  const fits = (b: BusinessResult) => !f.type || b.businessTypeKey === f.type
  const kinds = types.filter((x) => data.some((b) => b.businessTypeKey === x.key))
  const rows = data.filter(fits).sort((a, b) => at(a.slug) - at(b.slug))
  return (
    <>
      <Filters lang={lang} f={f} kinds={kinds} />
      {f.near || f.city ? <MinePlaced key={f.near ? 'near' : 'city'} lang={lang} near={f.near} city={f.city} fits={fits} />
        : <MineRows rows={rows.map((b) => ({ b }))} lang={lang} />}
    </>
  )
}

function MineRows({ rows, lang }: { rows: { b: BusinessResult; far?: string }[]; lang: string }) {
  if (rows.length === 0) return <Nothing icon="search" title={tr(lang, 'myBizFew')} />
  return <ul className="a-lines">{rows.map(({ b, far }) => <BusinessLine key={b.slug} b={{ ...b, isFollowed: true }} lang={lang} far={far} />)}</ul>
}

// Mine by where they are: closest first, or those in one city, however its name is written.
function MinePlaced({ lang, near, city, fits }: { lang: string; near: boolean; city: string; fits: (b: BusinessResult) => boolean }) {
  const { state, at, find } = useWhere(near)
  const list = useQuery({
    queryKey: ['business-search', 'mine', near ? at : city],
    enabled: !near || !!at,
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
    queryKey: ['business-search', '', type, city],
    enabled: !near,
    initialPageParam: 1,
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
        : <ul className="a-lines">{found.map((b) => <BusinessLine key={b.slug} b={b} lang={lang} />)}</ul>}
      {!near && list.hasNextPage && <button type="button" className="a-btn soft" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</button>}
    </>
  )
}

export function Chats() {
  const { language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  const { data = [], isLoading, isError, refetch } = useChats()
  const [q, setQ] = useState('')
  const [fresh, setFresh] = useState(false)
  const unread = data.filter((c) => c.unread > 0).length
  const rows = data.filter((c) => (!fresh || c.unread > 0) && c.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="a-screen tabbed">
      <Head lang={lang} big title={tr(lang, 'navChats')} />
      <div className="a-body">
        {isLoading ? <Loading lang={lang} /> : isError && data.length === 0 ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="chat" title={tr(lang, 'noChats')} sub={tr(lang, 'introC')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse?tab=other')}>{tr(lang, 'findPlace')}</button>} />
          : (
            <>
              <label className="a-search"><Icon n="search" s={20} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr(lang, 'searchBusinessesPlaceholder')} aria-label={tr(lang, 'searchBusinessesPlaceholder')} /></label>
              <div className="a-seg">
                <button type="button" className={`a-chip ${fresh ? '' : 'on'}`} aria-pressed={!fresh} onClick={() => setFresh(false)}>{tr(lang, 'all')}</button>
                <button type="button" className={`a-chip ${fresh ? 'on' : ''}`} aria-pressed={fresh} onClick={() => setFresh(true)}>{tr(lang, 'unreadF')}{unread > 0 && <span className="a-count ms-2">{unread}</span>}</button>
              </div>
              <p className="a-mu m-0">{tr(lang, 'introC')}</p>
              {rows.length === 0 ? <Nothing icon="chat" title={tr(lang, 'noneThere')} /> : <ChatList side="customer" rows={rows} lang={lang} onOpen={(c) => navigate(`/account/chats/${c.id}`)} />}
            </>
          )}
      </div>
    </div>
  )
}

export function Me() {
  const { user, logout } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const navigate = useNavigate()
  const { data: followed } = useFollowed()
  const back = useBack('/account/home')
  const [choosing, setChoosing] = useState<Element | null>(null)
  // Leaves first: signing out on this page would send them to the sign-in page instead.
  async function signOut() { await forgetPush('customer'); rememberSide(null); void navigate('/', { replace: true, flushSync: true }); logout() }
  return (
    <div className="a-screen">
      <div className="a-top">
        <div className="flex items-center gap-3"><BackBtn lang={lang} onClick={back} /><span className="flex-1" /><LangPill value={lang} onChange={setLang} /><ThemeBtn lang={lang} /></div>
        <div className="flex flex-col items-center text-center">
          <span className="a-ring"><Avatar name={user?.name ?? ''} s={92} /></span>
          <h1 className="m-0 mt-3 text-[23px] font-bold wrap-anywhere">{user?.name} {user?.familyName}</h1>
          <bdi dir="ltr" className="a-mu">{user?.phone}</bdi>
        </div>
      </div>
      <div className="a-body">
        <div className="a-rows">
          <Row icon="cal" title={tr(lang, 'myBookingsTitle')} sub={tr(lang, 'subBook')} onClick={() => navigate('/account/bookings')} />
          <Row icon="heart" tile="var(--t-pink)" title={tr(lang, 'followedBusinesses')} sub={tr(lang, 'subFollow')} end={<span className="a-mu">{followed?.length || ''}</span>} onClick={() => navigate('/account/following')} />
        </div>
        <PushSwitch side="customer" lang={lang} />
        <div className="a-rows">
          <Row icon="globe" tile="var(--t-green)" title={tr(lang, 'language')} sub={tr(lang, 'subLang')} onClick={(e) => setChoosing(e.currentTarget)} />
          <Row icon="shop" title={tr(lang, 'ownQ')} sub={tr(lang, 'ownSub')} onClick={() => navigate('/admin/dashboard')} />
          <Row icon="doc" tile="var(--t-blue)" title={tr(lang, 'legalTerms')} sub={tr(lang, 'subTerms')} onClick={() => navigate(`/terms?lang=${lang}`)} />
          <Row icon="lock" tile="var(--t-pink)" title={tr(lang, 'legalPrivacy')} sub={tr(lang, 'subPriv')} onClick={() => navigate(`/privacy?lang=${lang}`)} />
          <Row icon="help" tile="var(--t-gold)" title={tr(lang, 'legalAccessibility')} sub={tr(lang, 'subAcc')} onClick={() => navigate(`/accessibility?lang=${lang}`)} />
          <Row icon="out" tile="var(--red)" title={tr(lang, 'signOut')} sub={tr(lang, 'subOut')} onClick={() => void signOut()} />
          <Row icon="trash" danger title={tr(lang, 'deleteAccountLink')} sub={tr(lang, 'subDel')} onClick={() => navigate('/account/delete')} />
        </div>
      </div>
      {choosing && <LangMenu at={choosing} value={lang} onChange={setLang} onClose={() => setChoosing(null)} />}
    </div>
  )
}
