import { useEffect, useRef, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { useCustomerAuth } from '../lib/customerAuth'
import { formatDay } from '../lib/dateLocale'
import { itemName } from '../lib/i18n'
import { B, bdi, Body, H2, Head, Icon, LoadFailed, Loading, ltr, Menu, Nothing, Screen, T, toast, useBack, useGo, usePut, useQ, V, type At, type IconName, type Scroller } from '../kit/ui'
import { shareLink } from '../kit/pickers'
import { PostGrid, PostView } from '../shared/Posts'
import { tr, type AnyKey } from '../strings'
import { dots, SITE_URL } from '../util'
import { typeLabel, useBookings, useBusiness, usePosts, useTypes, isOpen, type Appointment, type Business as BusinessInfo } from './data'
import { useFollow } from './parts'
import { hasPlace, waysTo } from './place'
import Reviews from './Reviews'
import { Front, Offers } from './Storefront'
import { Visits } from './Visit'

export type TabItem = readonly [key: string, icon: IconName, label: AnyKey]
export function Tabs({ items, now, lang, onPick }: { items: TabItem[]; now: string; lang: string; onPick: (k: string) => void }) {
  return <V c="a-tabs" role="tablist">{items.map(([k, icon, label]) => <B key={k} role="tab" c="a-tab" on={now === k} onPress={() => onPick(k)}><Icon n={icon} s={21} /><T c="truncate" maxFontSizeMultiplier={1.15}>{tr(lang, label)}</T></B>)}</V>
}

// The number of posts at the top of a page is tapped: down to the posts themselves. `low` makes room under a few
// posts, or the page would end before they reach the top.
export function useToPosts(show: (k: string) => void) {
  const box = useRef<Scroller>(null), body = useRef(0), [room, setRoom] = useState(false), { height } = useWindowDimensions()
  // After the posts' tab has its place.
  const down = () => { show('posts'); setRoom(true); setTimeout(() => box.current?.scrollTo({ y: body.current - 70, animated: true }), 250) }
  return { box, body, down, low: room ? { minHeight: height - 190 } : undefined }
}

export default function Business() {
  const q = useQ(), put = usePut(), go = useGo(), slug = q.slug ?? ''
  const { isAuthenticated, language: lang } = useCustomerAuth()
  const back = useBack(isAuthenticated ? '/browse' : '/')
  const { data: b, isLoading, error, refetch } = useBusiness(slug)
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  // The Book button stays at hand once the one at the top has been scrolled away.
  const acts = useRef(9999), [low, setLow] = useState(false)
  // Opened for its reviews: they come into view once everything above them has its place.
  const show = (k: string) => put({ tab: k }), { box, body, down, low: room } = useToPosts(show)
  const reviews = useRef(0), toReviews = useRef(!!q.review)
  function look() { if (toReviews.current && body.current && reviews.current) setTimeout(() => { box.current?.scrollTo({ y: body.current + reviews.current - 70, animated: true }); toReviews.current = false }, 250) }

  if (!b) {
    const missing = (error as { response?: { status?: number } } | null)?.response?.status === 404
    return (
      <Screen head={<Head lang={lang} back="/browse" />}>
        {isLoading ? <Loading pad lang={lang} /> : missing ? <Nothing icon="shop" title={tr(lang, 'noBiz')} action={<B c="a-btn" onPress={() => go('/browse?tab=other')}>{tr(lang, 'findPlace')}</B>} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
      </Screen>
    )
  }
  const tabs: TabItem[] = [
    ...(!b.postCount ? [] : [['posts', 'grid', 'tabPosts'] as const]),
    ['services', 'tag', 'services'],
    ...(isAuthenticated ? [['visits', 'cal', 'tabVisits'] as const] : []),
    ['info', 'info', 'tabInfo'],
  ]
  const tab = tabs.find(([k]) => k === q.tab)?.[0] ?? (b.postCount ? 'posts' : 'services')
  const books = b.acceptsBookings !== false && b.items.some((i) => i.isBookable)
  return (
    <Screen scroll={box} sticky={[1]} head={<Head lang={lang} back={back} title={b.name} right={<B c="a-ic round" label={tr(lang, 'sharePage')} onPress={() => shareLink(lang, `${SITE_URL}/${b.slug}`, b.name)}><Icon n="share" /></B>} />} onScroll={(y) => setLow(y > acts.current - 10)}
      bar={books && low && <B c="a-btn lg flex-1" onPress={() => go(`/${b.slug}/book`)}><Icon n="cal" s={20} />{tr(lang, 'bookBtn')}</B>}>
      <Front b={b} lang={lang} sub={dots(typeLabel(types, b.businessTypeKey, lang), b.city)} books={books} busy={busy}
        onFollow={() => void toggle(b.slug, b.isFollowed)} onPosts={down} onReviews={() => show('info')} onActs={(y) => { acts.current = y }} />
      <View style={{ paddingTop: 12 }}><Tabs items={tabs} now={tab} lang={lang} onPick={show} /></View>
      <View style={room} onLayout={(e) => { body.current = e.nativeEvent.layout.y; look() }}><Body pt={16}>
        {tab === 'posts' && <Posts b={b} lang={lang} books={books} />}
        {tab === 'services' && <Offers b={b} lang={lang} />}
        {tab === 'visits' && <VisitsHere slug={b.slug} lang={lang} books={books} />}
        {tab === 'info' && (
          <>
            <Hours b={b} lang={lang} />
            <Place b={b} lang={lang} />
            <View onLayout={(e) => { reviews.current = e.nativeEvent.layout.y; look() }}><Reviews slug={b.slug} lang={lang} isAuthenticated={isAuthenticated} openForm={!!q.review} /></View>
          </>
        )}
      </Body></View>
    </Screen>
  )
}

function Posts({ b, lang, books }: { b: BusinessInfo; lang: string; books: boolean }) {
  const go = useGo(), q = useQ()
  const { data = [], isLoading, isLoadingError, refetch } = usePosts(b.slug, !!b.postCount)
  // From a shared link: that one opens right away.
  const [open, setOpen] = useState<string | null>(q.post ?? null)
  const book = () => { setOpen(null); go(`/${b.slug}/book`) }
  const gone = !isLoading && !isLoadingError && !!open && !data.some((p) => p.id === open)
  useEffect(() => { if (gone) { toast(tr(lang, 'postGone')); setOpen(null) } }, [gone, lang])
  if (isLoading) return <Loading lang={lang} />
  if (isLoadingError) return <LoadFailed lang={lang} onRetry={() => void refetch()} />
  if (data.length === 0) return <Nothing icon="cam" title={tr(lang, 'noPosts')} sub={tr(lang, 'noPostsC')} />
  return (
    <>
      <PostGrid posts={data} lang={lang} onOpen={setOpen} />
      {open && !gone && <PostView posts={data} at={open} slug={b.slug} name={b.name} logo={b.logo} lang={lang} onClose={() => setOpen(null)} onBook={books ? book : undefined} foot={books && <B c="a-btn lg" onPress={book}>{tr(lang, 'bookBtn')}</B>} />}
    </>
  )
}

// Everything this customer has booked here: what is coming, then what was.
function VisitsHere({ slug, lang, books }: { slug: string; lang: string; books: boolean }) {
  const go = useGo()
  const { data = [], isLoading, isLoadingError, refetch } = useBookings('all')
  if (isLoading) return <Loading lang={lang} />
  if (isLoadingError) return <LoadFailed lang={lang} onRetry={() => void refetch()} />
  const at = (a: Appointment) => a.date + a.startTime
  const mine = data.filter((a) => a.businessSlug === slug)
  const coming = mine.filter(isOpen).sort((a, b) => at(a).localeCompare(at(b)))
  const over = mine.filter((a) => !isOpen(a)).sort((a, b) => at(b).localeCompare(at(a)))
  const last = over.find((a) => a.status === 'COMPLETED')
  if (mine.length === 0) return <Nothing icon="cal" title={tr(lang, 'noVisits')} action={books && <B c="a-btn" onPress={() => go(`/${slug}/book`)}>{tr(lang, 'bookBtn')}</B>} />
  return (
    <>
      {coming.length > 0 && <><H2>{tr(lang, 'comingW')}</H2><Visits rows={coming} lang={lang} here /></>}
      {over.length > 0 && <><H2>{tr(lang, 'before')}</H2><Visits rows={over} lang={lang} here /></>}
      {books && last && <B c="a-btn soft" onPress={() => go(`/${slug}/book?itemId=${last.item.id}`)}><Icon n="repeat" s={18} />{`${tr(lang, 'againW')}: ${itemName(last.item, lang)}`}</B>}
    </>
  )
}

export function Hours({ b, lang }: { b: BusinessInfo; lang: string }) {
  if (!b.openingHours?.some((d) => d.startTime)) return null
  return (
    <>
      <H2>{tr(lang, 'openingHours')}</H2>
      <V c="a-card gap-2.5">
        {b.openingHours.map((d, i) => (
          <V key={d.date} c={`flex justify-between gap-4 ${i === 0 ? 'font-semibold' : 'text-muted'}`}>
            <T>{i === 0 ? tr(lang, 'today') : formatDay(new Date(`${d.date}T00:00:00`), lang, 'long')}</T>
            <T>{d.startTime ? ltr(`${d.startTime} – ${d.endTime}`) : tr(lang, 'dayClosedLabel')}</T>
          </V>
        ))}
      </V>
    </>
  )
}

export function Place({ b, lang }: { b: BusinessInfo; lang: string }) {
  const [ways, setWays] = useState<At | null>(null)
  if (!hasPlace(b)) return null
  return (
    <>
      <B c="a-card flex items-center gap-3" onPress={setWays}>
        <Icon n="pin" c="a-ac" />
        <V c="flex-1"><T>{bdi([b.addressLine, b.city].filter(Boolean).join(', ') || tr(lang, 'viewOnMap'))}</T><T c="a-mu">{tr(lang, 'directions')}</T></V>
        <Icon n="next" s={18} flip c="opacity-60" />
      </B>
      {ways && <Menu at={ways} label={tr(lang, 'directions')} onClose={() => setWays(null)} items={waysTo(b)} />}
    </>
  )
}
