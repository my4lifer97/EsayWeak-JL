import { useNavigate, useSearchParams } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import Icon from '../icons'
import { forgetPush } from '../push'
import { PushOffer, PushSwitch } from '../PushOffer'
import { ChatList } from '../shared/Chat'
import { tr } from '../strings'
import { Avatar, DarkRow, Head, LangPill, LangSeg, Links, LoadFailed, Loading, Logo, Row, useAppLang } from '../ui'
import { greeting, rememberSide } from '../util'
import { isOpen, typeLabel, useBookings, useChats, useFollowed, useTypes, type BusinessResult } from './data'
import { BookingHead, BusinessCard, DayStrip, Empty, When } from './parts'

export function Home() {
  const { user } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const navigate = useNavigate()
  const upcoming = useBookings('upcoming')
  const past = useBookings('past')
  const followed = useFollowed()
  const open = (upcoming.data ?? []).filter(isOpen)
  const next = open[0]

  // Places to book again: visited before, then followed ones, each once.
  const again = new Map<string, string>()
  for (const a of past.data ?? []) if (a.status === 'COMPLETED') again.set(a.businessSlug, a.businessName)
  for (const b of followed.data ?? []) again.set(b.slug, b.name)

  return (
    <div className="a-screen tabbed">
      <div className="a-hero top">
        <Links />
        <div className="relative flex items-center gap-2">
          <Logo /><span className="flex-1 text-[21px] font-bold">Torlink</span>
          <LangPill value={lang} onChange={setLang} />
        </div>
        <h1 className="relative m-0 mt-7 text-[28px] font-bold wrap-anywhere">{greeting(lang)}, {user?.name}</h1>
        <p className="relative m-0 mt-1.5 text-[15px]" style={{ color: '#c9dedc' }}>{tr(lang, 'hiCsub')}</p>
      </div>
      <div className="a-body relative" style={{ marginTop: -46 }}>
        <DayStrip days={7} lang={lang} marks={new Set(open.map((a) => a.date.slice(0, 10)))} onPick={() => navigate('/account/bookings')} />
        <div className="flex items-center">
          <h2 className="a-h2 flex-1">{tr(lang, 'upcoming')}</h2>
          {open.length > 0 && <button type="button" className="a-btn link" onClick={() => navigate('/account/bookings')}>{tr(lang, 'seeAll')}</button>}
        </div>
        {upcoming.isLoading ? <Loading lang={lang} /> : upcoming.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void upcoming.refetch()} /> : next ? (
          <div className="a-card">
            <BookingHead appt={next} lang={lang} />
            <When date={next.date} time={next.startTime} lang={lang} className="text-xl font-semibold my-3.5" />
            <div className="flex gap-2">
              <button type="button" className="a-btn flex-1" onClick={() => navigate(`/account/chats/${next.businessSlug}`)}>{tr(lang, 'message')}</button>
              <button type="button" className="a-btn soft flex-1" onClick={() => navigate(`/account/bookings/${next.id}`)}>{tr(lang, 'edit')}</button>
            </div>
          </div>
        ) : <Empty title={tr(lang, 'freeDay')} sub={tr(lang, 'freeDaySub')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse')}>{tr(lang, 'findPlace')}</button>} />}
        {next && <PushOffer side="customer" lang={lang} />}
        {again.size > 0 && <h2 className="a-h2">{tr(lang, 'again')}</h2>}
        {[...again].slice(0, 5).map(([slug, name]) => (
          <button key={slug} type="button" className="a-card flex items-center gap-3" onClick={() => navigate(`/${slug}`)}>
            <Avatar name={name} url={followed.data?.find((b) => b.slug === slug)?.logo} s={44} />
            <span className="flex-1 min-w-0 text-[17px] font-medium wrap-anywhere">{name}</span>
            <Icon n="next" s={18} flip className="opacity-60" />
          </button>
        ))}
      </div>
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
  const found = list.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="a-screen tabbed">
      <Head lang={lang} big title={tr(lang, 'findPlace')} />
      <div className="a-body">
        <label className="a-search"><Icon n="search" s={20} /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr(lang, 'searchBusinessesPlaceholder')} aria-label={tr(lang, 'searchBusinessesPlaceholder')} /></label>
        <Chips value={type} onPick={(v) => put('type', v)} all={tr(lang, 'allCategories')} options={types.map((x) => [x.key, typeLabel(types, x.key, lang)!])} />
        {cities.length > 0 && <Chips value={city} onPick={(v) => put('city', v)} all={tr(lang, 'allCities')} options={cities.map((c) => [c, c])} />}
        <div className="flex items-center gap-3 px-1">
          <span className="flex-1" />
          <select value={sort} onChange={(e) => put('sort', e.target.value)} aria-label={tr(lang, 'sortBy')} className="a-ac bg-transparent text-sm min-h-[36px] font-medium">
            {SORTS.map(([v, k]) => <option key={v} value={v} className="text-black">{tr(lang, k)}</option>)}
          </select>
        </div>
        {list.isLoading ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
          : found.length === 0 ? <p className="a-mu text-center py-10">{tr(lang, 'noBusinessesMatch')}</p>
          : found.map((b) => <BusinessCard key={b.slug} b={b} lang={lang} />)}
        {list.hasNextPage && <button type="button" className="a-btn soft" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</button>}
      </div>
    </div>
  )
}

function Chips({ value, onPick, all, options }: { value: string; onPick: (v: string) => void; all: string; options: [string, string][] }) {
  return (
    <div className="a-chips">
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
  const rows = data.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="a-screen tabbed">
      <Head lang={lang} big title={tr(lang, 'navChats')} />
      <div className="a-body">
        {data.length > 0 && <label className="a-search"><Icon n="search" s={20} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr(lang, 'searchBusinessesPlaceholder')} aria-label={tr(lang, 'searchBusinessesPlaceholder')} /></label>}
        <p className="a-mu px-1">{tr(lang, 'introC')}</p>
        {isLoading ? <Loading lang={lang} /> : isError && data.length === 0 ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Empty title={tr(lang, 'noChats')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse')}>{tr(lang, 'findPlace')}</button>} />
          : <ChatList side="customer" rows={rows} lang={lang} onOpen={(c) => navigate(`/account/chats/${c.id}`)} />}
      </div>
    </div>
  )
}

export function Me() {
  const { user, logout } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const navigate = useNavigate()
  const { data: followed } = useFollowed()
  // Leaves first: signing out on this page would send them to the sign-in page instead.
  async function signOut() { await forgetPush('customer'); rememberSide(null); void navigate('/', { replace: true, flushSync: true }); logout() }
  return (
    <div className="a-screen tabbed">
      <Head lang={lang} big title={tr(lang, 'me')} />
      <div className="a-body">
        <div className="a-card flex items-center gap-3.5">
          <Avatar name={user?.name ?? ''} s={58} />
          <span className="min-w-0"><span className="block text-[19px] font-semibold wrap-anywhere">{user?.name} {user?.familyName}</span><bdi dir="ltr" className="a-mu">{user?.phone}</bdi></span>
        </div>
        <div className="a-rows">
          <Row icon="cal" title={tr(lang, 'myBookingsTitle')} onClick={() => navigate('/account/bookings')} />
          <Row icon="heart" title={tr(lang, 'followedBusinesses')} end={<span className="a-mu">{followed?.length || ''}</span>} onClick={() => navigate('/account/following')} />
        </div>
        <div className="a-card">
          <div className="flex items-center gap-3.5 mb-3"><Icon n="globe" className="a-ac" />{tr(lang, 'language')}</div>
          <LangSeg value={lang} onChange={setLang} />
        </div>
        <PushSwitch side="customer" lang={lang} />
        <div className="a-rows"><DarkRow lang={lang} /></div>
        <div className="a-rows">
          <Row icon="doc" title={tr(lang, 'legalTerms')} onClick={() => navigate(`/terms?lang=${lang}`)} />
          <Row icon="lock" title={tr(lang, 'legalPrivacy')} onClick={() => navigate(`/privacy?lang=${lang}`)} />
          <Row icon="help" title={tr(lang, 'legalAccessibility')} onClick={() => navigate(`/accessibility?lang=${lang}`)} />
        </div>
        <button type="button" className="a-card a-hero flex items-center gap-3" style={{ background: 'var(--hero)' }} onClick={() => navigate('/admin/dashboard')}>
          <Icon n="shop" s={26} />
          <span className="flex-1"><span className="block text-[17px] font-semibold">{tr(lang, 'ownQ')}</span><span className="block text-sm mt-0.5" style={{ color: '#c9dedc' }}>{tr(lang, 'ownSub')}</span></span>
          <Icon n="next" s={18} flip />
        </button>
        <div className="a-rows">
          <Row icon="out" title={tr(lang, 'signOut')} onClick={() => void signOut()} />
          <Row icon="trash" danger title={tr(lang, 'deleteAccountLink')} onClick={() => navigate('/account/delete')} />
        </div>
      </div>
    </div>
  )
}
