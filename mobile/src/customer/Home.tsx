import { useState } from 'react'
import { View } from 'react-native'
import { useCustomerAuth } from '../lib/customerAuth'
import { Avatar, B, Body, H2, Hello, Icon, listOf, LoadFailed, Loading, Logo, Screen, Slider, T, useAppLang, useEnv, useGo, V } from '../kit/ui'
import { PostCard, useFull, useSeen } from '../shared/Posts'
import { PushOffer } from '../shared/Push'
import { tr } from '../strings'
import { useFeed, useMyPlaces, type FeedPost, type MyPlace } from './data'
import { BookingTicket } from './parts'

// Home answers in this order: when is my next booking, how do I book, my businesses, and under them
// everything they share, for as long as one scrolls. What is close by is on Businesses.
export default function Home() {
  const { user } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const go = useGo()
  const { next, places, mine, isLoading, failed, retry } = useMyPlaces()
  const { focused } = useEnv(), { seen, watch } = useSeen(), [muted, setMuted] = useState(true)
  const feed = useFeed(), ready = !isLoading && !failed
  // A post shared meanwhile moves the pages, so one can come twice.
  const posts = [...new Map((feed.data?.pages.flat() ?? []).map((p) => [p.id, p])).values()]
  const more = () => { if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage() }
  const full = useFull({ posts, who: (p) => ({ slug: p.businessSlug, name: p.businessName, logo: p.logo }), lang, onName: (p) => go(`/${p.businessSlug}`), onBook: (p) => go(`/${p.businessSlug}/book`), onMore: more })
  const list = listOf<FeedPost>({
    data: ready ? posts : [], id: (p) => p.id, extraData: [seen, muted, focused, lang, full.key], ...watch,
    item: (p) => <PostCard post={p} slug={p.businessSlug} name={p.businessName} logo={p.logo} lang={lang} on={focused && seen === p.id} muted={muted} onMute={() => setMuted(!muted)} onName={() => go(`/${p.businessSlug}`)} onBook={() => go(`/${p.businessSlug}/book`)} full={full} />,
    onEndReached: more,
    foot: feed.isFetchingNextPage ? <Loading pad lang={lang} /> : null,
  })
  return (
    <Screen tabbed list={list} head={<Hello lang={lang} onLang={setLang} name={user?.name ?? ''}
      start={<B label={tr(lang, 'me')} onPress={() => go('/account/me')}><Avatar name={user?.name ?? ''} s={46} /></B>} />}>
      {full.node}
      {/* Only for someone new: whoever has booked before wants their booking at the top. */}
      {!isLoading && !failed && places.length === 0 && (
        <V c="items-center px-5"><V c="a-ring logo"><Logo s={58} /></V><T role="heading" c="mt-3 text-[25px] leading-tight font-bold text-center">{tr(lang, 'startT')}</T><T c="a-mu mt-1 text-center">{tr(lang, 'homeSub')}</T></V>
      )}
      <Body pt={16}>
        {next && (
          <V c="gap-3">
            <H2>{tr(lang, 'nextUp')}</H2>
            <BookingTicket appt={next} lang={lang} foot={[
              ...(next.takesMessages !== false ? [{ label: tr(lang, 'message'), onPress: () => go(`/account/chats/${next.businessSlug}`) }] : []),
              { label: tr(lang, 'edit'), onPress: () => go(`/account/bookings/${next.id}`) },
            ]} />
          </V>
        )}
        <V c="flex gap-3">
          <B c="a-big main flex-1" onPress={() => go('/account/quick')}><Icon n="bolt" s={30} style={{ marginBottom: 'auto' }} /><T c="mt-3.5 text-lg font-bold">{tr(lang, 'quickBook')}</T><T c="text-[13px] leading-snug">{tr(lang, 'quickS')}</T></B>
          <B c="a-big flex-1" onPress={() => go('/browse')}><Icon n="shop" s={30} c="a-ac" style={{ marginBottom: 'auto' }} /><T c="mt-3.5 text-lg font-bold">{tr(lang, 'bizs')}</T><T c="a-mu text-[13px]">{tr(lang, 'bizsS')}</T></B>
        </V>
        <PushOffer side="customer" lang={lang} />
        {isLoading ? <Loading lang={lang} /> : failed ? <LoadFailed lang={lang} onRetry={retry} /> : (
          <>
            {mine.length > 0 && <V c="gap-3"><H2>{tr(lang, 'myBiz')}</H2><PlaceRow places={mine} /></V>}
            <H2>{tr(lang, 'feedT')}</H2>
            {feed.isLoading ? <Loading lang={lang} /> : feed.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void feed.refetch()} /> : posts.length === 0 && (
              <V c="a-card gap-3.5"><T>{tr(lang, 'feedNone')}</T><B c="a-btn soft" onPress={() => go('/browse?tab=other')}>{tr(lang, 'findPlace')}</B></V>
            )}
          </>
        )}
      </Body>
    </Screen>
  )
}

function PlaceRow({ places }: { places: MyPlace[] }) {
  const go = useGo()
  return (
    <Slider gap={16}>
      {places.slice(0, 12).map(({ slug, name, logo }) => (
        <B key={slug} s={{ width: 78, alignItems: 'center', gap: 9 }} onPress={() => go(`/${slug}`)}><V c="a-ring plain"><Avatar name={name} url={logo} s={62} /></V><View><T c="text-[13px] leading-tight text-center" numberOfLines={3}>{name}</T></View></B>
      ))}
    </Slider>
  )
}
