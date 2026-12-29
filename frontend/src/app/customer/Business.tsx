import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import BusinessReviews from '../../components/customer/BusinessReviews'
import { useCustomerAuth } from '../../lib/customerAuth'
import { formatPrice } from '../../lib/price'
import { itemName } from '../../lib/i18n'
import { formatDay } from '../../lib/dateLocale'
import Icon from '../icons'
import { PostGrid, PostView } from '../shared/Posts'
import { tr } from '../strings'
import { dots } from '../util'
import { Head, LoadFailed, Loading, Menu, useBack } from '../ui'
import { typeLabel, useBookings, useBusiness, usePosts, useTypes, isOpen, type Appointment, type Business as BusinessInfo, type Item } from './data'
import { Visit } from './Bookings'
import { Nothing, useFollow } from './parts'
import { hasPlace, waysTo } from './place'
import { Front, Offers } from './Storefront'

export const meta = (i: Pick<Item, 'durationMinutes' | 'price'>, lang: string) =>
  dots(i.durationMinutes ? `${i.durationMinutes} ${tr(lang, 'min')}` : '', i.price !== null ? formatPrice(i.price) : '')

export default function Business() {
  const { slug = '' } = useParams()
  const { isAuthenticated, language: lang } = useCustomerAuth()
  const { hash } = useLocation()
  const [params, setParams] = useSearchParams()
  const back = useBack(isAuthenticated ? '/browse' : '/')
  const { data: b, isLoading, error, refetch } = useBusiness(slug)
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  const navigate = useNavigate()
  // The Book button stays at hand once the one at the top has been scrolled away.
  const acts = useRef<HTMLDivElement>(null)
  const [low, setLow] = useState(false)
  useEffect(() => {
    const seen = () => setLow((acts.current?.getBoundingClientRect().bottom ?? 999) < 70)
    window.addEventListener('scroll', seen, { passive: true })
    return () => window.removeEventListener('scroll', seen)
  }, [])
  const reviews = useRef<HTMLDivElement>(null)
  useEffect(() => { if (b && hash === '#reviews') reviews.current?.scrollIntoView?.() }, [b, hash])

  if (!b) {
    const missing = (error as { response?: { status?: number } } | null)?.response?.status === 404
    return (
      <div className="a-screen">
        <Head lang={lang} back="/browse" />
        {isLoading ? <Loading lang={lang} /> : missing ? <Nothing icon="shop" title={tr(lang, 'noBiz')} action={<button type="button" className="a-btn" onClick={() => navigate('/browse?tab=other')}>{tr(lang, 'findPlace')}</button>} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
      </div>
    )
  }

  const tabs = [
    ...(!b.postCount ? [] : [['posts', 'grid', 'tabPosts'] as const]),
    ['services', 'tag', 'services'] as const,
    ...(isAuthenticated ? [['visits', 'cal', 'tabVisits'] as const] : []),
    ['info', 'info', 'tabInfo'] as const,
  ]
  const wanted = hash === '#reviews' && !params.get('tab') ? 'info' : params.get('tab')
  const tab = tabs.find(([k]) => k === wanted)?.[0] ?? (b.postCount ? 'posts' : 'services')
  const show = (k: string) => setParams({ tab: k }, { replace: true })
  const books = b.acceptsBookings !== false && b.items.some((i) => i.isBookable)

  return (
    <div className={`a-screen ${books ? 'barred' : ''}`}>
      <Head lang={lang} back={back} title={b.name} />
      <Front b={b} lang={lang} sub={dots(typeLabel(types, b.businessTypeKey, lang), b.city)} books={books} busy={busy}
        onFollow={() => void toggle(b.slug, b.isFollowed)} onPosts={() => show('posts')} onReviews={() => show('info')} acts={acts} />
      <div className="a-tabs" role="tablist" aria-label={b.name}>
        {tabs.map(([k, icon, label]) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="tab-body" onClick={() => show(k)}><Icon n={icon} s={21} />{tr(lang, label)}</button>
        ))}
      </div>
      <div className="a-body" role="tabpanel" id="tab-body" aria-labelledby={`tab-${tab}`} style={{ paddingTop: 16 }}>
        {tab === 'posts' && <Posts b={b} lang={lang} books={books} />}
        {tab === 'services' && <Offers b={b} lang={lang} />}
        {tab === 'visits' && <VisitsHere slug={b.slug} lang={lang} books={books} />}
        {tab === 'info' && (
          <>
            <Hours b={b} lang={lang} />
            <Place b={b} lang={lang} />
            <div ref={reviews} className="a-legacy" style={{ padding: 0, scrollMarginTop: 80 }}>
              <BusinessReviews slug={b.slug} lang={lang} isAuthenticated={isAuthenticated} openForm={hash === '#reviews'} />
            </div>
          </>
        )}
      </div>
      {books && low && <div className="a-bar"><button type="button" className="a-btn lg" onClick={() => navigate(`/${b.slug}/book`)}><Icon n="cal" s={20} />{tr(lang, 'bookBtn')}</button></div>}
    </div>
  )
}

function Posts({ b, lang, books }: { b: BusinessInfo; lang: string; books: boolean }) {
  const navigate = useNavigate()
  const { data = [], isLoading, isLoadingError, refetch } = usePosts(b.slug, !!b.postCount)
  // From the new posts on Home: that one opens right away.
  const [params] = useSearchParams()
  const [open, setOpen] = useState<string | null>(params.get('post'))
  if (isLoading) return <Loading lang={lang} />
  if (isLoadingError) return <LoadFailed lang={lang} onRetry={() => void refetch()} />
  if (data.length === 0) return <Nothing icon="cam" title={tr(lang, 'noPosts')} sub={tr(lang, 'noPostsC')} />
  return (
    <>
      <PostGrid posts={data} lang={lang} onOpen={setOpen} />
      {open && <PostView posts={data} at={open} name={b.name} logo={b.logo} lang={lang} onClose={() => setOpen(null)}
        foot={books && <button type="button" className="a-btn lg" onClick={() => navigate(`/${b.slug}/book`)}>{tr(lang, 'bookBtn')}</button>} />}
    </>
  )
}

// Everything this customer has booked here: what is coming, then what was.
function VisitsHere({ slug, lang, books }: { slug: string; lang: string; books: boolean }) {
  const navigate = useNavigate()
  const { data = [], isLoading, isLoadingError, refetch } = useBookings('all')
  if (isLoading) return <Loading lang={lang} />
  if (isLoadingError) return <LoadFailed lang={lang} onRetry={() => void refetch()} />
  const at = (a: Appointment) => a.date + a.startTime
  const mine = data.filter((a) => a.businessSlug === slug)
  const coming = mine.filter(isOpen).sort((a, b) => at(a).localeCompare(at(b)))
  const over = mine.filter((a) => !isOpen(a)).sort((a, b) => at(b).localeCompare(at(a)))
  const last = over.find((a) => a.status === 'COMPLETED')
  if (mine.length === 0) return <Nothing icon="cal" title={tr(lang, 'noVisits')} action={books && <button type="button" className="a-btn" onClick={() => navigate(`/${slug}/book`)}>{tr(lang, 'bookBtn')}</button>} />
  return (
    <>
      {coming.length > 0 && <><h2 className="a-h2">{tr(lang, 'comingW')}</h2><ul className="a-visits">{coming.map((a) => <Visit key={a.id} a={a} lang={lang} here />)}</ul></>}
      {over.length > 0 && <><h2 className="a-h2">{tr(lang, 'before')}</h2><ul className="a-visits">{over.map((a) => <Visit key={a.id} a={a} lang={lang} here />)}</ul></>}
      {books && last && <button type="button" className="a-btn soft" onClick={() => navigate(`/${slug}/book?itemId=${last.item.id}`)}><Icon n="repeat" s={18} />{tr(lang, 'againW')}: {itemName(last.item, lang)}</button>}
    </>
  )
}

export function Hours({ b, lang }: { b: BusinessInfo; lang: string }) {
  if (!b.openingHours?.some((d) => d.startTime)) return null
  return (
    <>
      <h2 className="a-h2">{tr(lang, 'openingHours')}</h2>
      <div className="a-card flex flex-col gap-2.5 text-base">
        {b.openingHours.map((d, i) => (
          <div key={d.date} className={`flex justify-between gap-4 ${i === 0 ? 'font-semibold' : 'text-muted'}`}>
            <span>{i === 0 ? tr(lang, 'today') : formatDay(new Date(`${d.date}T00:00:00`), lang, 'long')}</span>
            {d.startTime ? <bdi dir="ltr">{d.startTime} – {d.endTime}</bdi> : <span>{tr(lang, 'dayClosedLabel')}</span>}
          </div>
        ))}
      </div>
    </>
  )
}

export function Place({ b, lang }: { b: BusinessInfo; lang: string }) {
  const [ways, setWays] = useState<Element | null>(null)
  if (!hasPlace(b)) return null
  return (
    <>
    <button type="button" className="a-card flex items-center gap-3" aria-haspopup="menu" onClick={(e) => setWays(e.currentTarget)}>
      <Icon n="pin" className="a-ac" />
      <span className="flex-1 min-w-0"><bdi className="block wrap-anywhere">{[b.addressLine, b.city].filter(Boolean).join(', ') || tr(lang, 'viewOnMap')}</bdi><span className="a-mu">{tr(lang, 'directions')}</span></span>
      <Icon n="next" s={18} flip className="opacity-60" />
    </button>
    {ways && <Menu at={ways} label={tr(lang, 'directions')} onClose={() => setWays(null)} items={waysTo(b)} />}
    </>
  )
}
