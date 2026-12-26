import { useNavigate, useSearchParams } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import Icon from '../icons'
import { forgetPush } from '../push'
import { PushOffer, PushSwitch } from '../PushOffer'
import { ChatList } from '../shared/Chat'
import { tr } from '../strings'
import { Avatar, Head, Hello, LangPill, LangSeg, LoadFailed, Loading, Logo, Row, Sheet, ThemeBtn, useAppLang } from '../ui'
import { rememberSide } from '../util'
import { typeLabel, useChats, useFollowed, useMyPlaces, useTypes, type BusinessResult, type MyPlace } from './data'
import NearYou from './NearYou'
import { BookingTicket, BusinessTile, Nothing } from './parts'

// Home is Torlink's own page, not any one business's: the two ways to book, what is the customer's own, then what is close by.
export function Home() {
  const { user } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const navigate = useNavigate()
  const { next, places, isLoading, failed, retry } = useMyPlaces()

  return (
    <div className="a-screen tabbed">
      <Hello lang={lang} onLang={setLang} name={`${user?.name ?? ''} ${user?.familyName ?? ''}`.trim()} first={user?.name ?? ''} mark={<Logo s={30} />} />
      {/* Only for someone new: whoever has booked before wants their booking at the top. */}
      {!isLoading && !failed && places.length === 0 && (
        <div className="flex flex-col items-center text-center px-5">
          <span className="a-ring logo"><Logo s={58} /></span>
          <h1 className="m-0 mt-3 text-[25px] leading-tight font-bold">{tr(lang, 'startT')}</h1>
          <p className="a-mu m-0 mt-1">{tr(lang, 'homeSub')}</p>
        </div>
      )}
      <div className="a-body" style={{ paddingTop: 16 }}>
        <button type="button" className="a-search w-full text-start" onClick={() => navigate('/browse')}><Icon n="search" s={20} /><span className="a-mu text-base">{tr(lang, 'findPlace')}</span></button>
        <div className="a-two">
          <button type="button" className="main" onClick={() => navigate('/account/quick')}><Icon n="bolt" s={30} /><b>{tr(lang, 'quickBook')}</b><span>{tr(lang, 'quickS')}</span></button>
          <button type="button" onClick={() => navigate('/browse')}><Icon n="shop" s={30} /><b>{tr(lang, 'bizs')}</b><span>{tr(lang, 'bizsS')}</span></button>
        </div>
        <PushOffer side="customer" lang={lang} />
        {isLoading ? <Loading lang={lang} />
          : failed ? <LoadFailed lang={lang} onRetry={retry} />
          : (
            <>
              {next && (
                <section>
                  <h2 className="a-h2 mb-3">{tr(lang, 'nextUp')}</h2>
                  <BookingTicket appt={next} lang={lang} foot={
                    <>
                      <button type="button" onClick={() => navigate(`/account/chats/${next.businessSlug}`)}>{tr(lang, 'message')}</button>
                      <button type="button" onClick={() => navigate(`/account/bookings/${next.id}`)}>{tr(lang, 'edit')}</button>
                    </>} />
                </section>
              )}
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

const SORTS = [['rating', 'sortRating'], ['popular', 'sortPopular'], ['newest', 'sortNewest'], ['name', 'sortName']] as const

export function Find() {
  const { language: lang } = useCustomerAuth()
  // Kept in the address so coming back from a business shows the same results.
  const [params, setParams] = useSearchParams()
  const type = params.get('type') ?? '', city = params.get('city') ?? '', sort = params.get('sort') ?? 'rating'
  const [text, setText] = useState(params.get('q') ?? '')
  const [query, setQuery] = useState(text)
  function put(key: string, value: string) {
    setParams((p) => { if (value) p.set(key, value); else p.delete(key); return p }, { replace: true })
  }
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(text.trim()); put('q', text.trim()) }, 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const { data: types = [] } = useTypes()
  const { data: cities = [] } = useQuery<string[]>({ queryKey: ['business-cities'], queryFn: () => customerApi.get('/businesses/cities').then((r) => r.data) })
  const list = useInfiniteQuery({
    queryKey: ['business-search', query, type, city, sort],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => customerApi.get<{ items: BusinessResult[]; page: number; hasMore: boolean }>('/businesses/search', {
      params: { query: query || undefined, businessTypeKey: type || undefined, city: city || undefined, sort, page: pageParam, pageSize: 12 },
    }).then((r) => r.data),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  })
  const { places } = useMyPlaces()
  const found = list.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="a-screen tabbed">
      <Head lang={lang} big title={tr(lang, 'bizs')} />
      <div className="a-body">
        <label className="a-search"><Icon n="search" s={20} /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr(lang, 'searchBusinessesPlaceholder')} aria-label={tr(lang, 'searchBusinessesPlaceholder')} /></label>
        <Chips value={type} onPick={(v) => put('type', v)} all={tr(lang, 'allCategories')} options={types.map((x) => [x.key, typeLabel(types, x.key, lang)!])} />
        <div className="a-picks">
          {cities.length > 0 && (
            <select value={city} onChange={(e) => put('city', e.target.value)} aria-label={tr(lang, 'city')}>
              {['', ...cities].map((c) => <option key={c} value={c} className="text-black">{c || tr(lang, 'allCities')}</option>)}
            </select>
          )}
          <select value={sort} onChange={(e) => put('sort', e.target.value)} aria-label={tr(lang, 'sortBy')}>
            {SORTS.map(([v, k]) => <option key={v} value={v} className="text-black">{tr(lang, k)}</option>)}
          </select>
        </div>
        {places.length > 0 && !text.trim() && !type && !city && <section><h2 className="a-h2 mb-3">{tr(lang, 'places')}</h2><PlaceRow places={places} /></section>}
        {list.isLoading ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
          : found.length === 0 ? <Nothing icon="search" title={tr(lang, 'noBusinessesMatch')} />
          : <div className="a-grid">{found.map((b, i) => <BusinessTile key={b.slug} b={b} n={i} lang={lang} />)}</div>}
        {list.hasNextPage && <button type="button" className="a-btn soft" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</button>}
      </div>
    </div>
  )
}

function Chips({ value, onPick, all, options }: { value: string; onPick: (v: string) => void; all: string; options: [string, string][] }) {
  // Arriving with a kind already chosen (from Home), its button may be off the edge.
  const row = useRef<HTMLDivElement>(null)
  const count = options.length
  useEffect(() => { row.current?.querySelector('.on')?.scrollIntoView?.({ inline: 'center', block: 'nearest' }) }, [value, count])
  return (
    <div ref={row} className="a-chips">
      {[['', all] as [string, string], ...options].map(([v, label]) => (
        <button key={v} type="button" className={`a-chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} onClick={() => onPick(v)}>{label}</button>
      ))}
    </div>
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
      <Head lang={lang} mid title={tr(lang, 'navChats')} />
      <div className="a-body">
        {isLoading ? <Loading lang={lang} /> : isError && data.length === 0 ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="chat" title={tr(lang, 'noChats')} sub={tr(lang, 'introC')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse')}>{tr(lang, 'findPlace')}</button>} />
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
  const [choosing, setChoosing] = useState(false)
  // Leaves first: signing out on this page would send them to the sign-in page instead.
  async function signOut() { await forgetPush('customer'); rememberSide(null); void navigate('/', { replace: true, flushSync: true }); logout() }
  return (
    <div className="a-screen tabbed">
      <div className="a-top">
        <div className="flex justify-between"><LangPill value={lang} onChange={setLang} /><ThemeBtn lang={lang} /></div>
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
          <Row icon="globe" tile="var(--t-green)" title={tr(lang, 'language')} sub={tr(lang, 'subLang')} onClick={() => setChoosing(true)} />
          <Row icon="shop" title={tr(lang, 'ownQ')} sub={tr(lang, 'ownSub')} onClick={() => navigate('/admin/dashboard')} />
          <Row icon="doc" tile="var(--t-blue)" title={tr(lang, 'legalTerms')} sub={tr(lang, 'subTerms')} onClick={() => navigate(`/terms?lang=${lang}`)} />
          <Row icon="lock" tile="var(--t-pink)" title={tr(lang, 'legalPrivacy')} sub={tr(lang, 'subPriv')} onClick={() => navigate(`/privacy?lang=${lang}`)} />
          <Row icon="help" tile="var(--t-gold)" title={tr(lang, 'legalAccessibility')} sub={tr(lang, 'subAcc')} onClick={() => navigate(`/accessibility?lang=${lang}`)} />
          <Row icon="out" tile="var(--red)" title={tr(lang, 'signOut')} sub={tr(lang, 'subOut')} onClick={() => void signOut()} />
          <Row icon="trash" danger title={tr(lang, 'deleteAccountLink')} sub={tr(lang, 'subDel')} onClick={() => navigate('/account/delete')} />
        </div>
      </div>
      {choosing && <Sheet title={tr(lang, 'language')} onClose={() => setChoosing(false)}><LangSeg value={lang} onChange={(l) => { setLang(l); setChoosing(false) }} /></Sheet>}
    </div>
  )
}
