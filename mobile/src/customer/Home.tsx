import { View } from 'react-native'
import { useCustomerAuth } from '../lib/customerAuth'
import { Avatar, B, Body, H2, Hello, Icon, LoadFailed, Loading, Logo, Screen, Slider, T, useAppLang, useGo, V } from '../kit/ui'
import { Sign, Still } from '../shared/Posts'
import { tr } from '../strings'
import { LinearGradient } from 'expo-linear-gradient'
import { useFeed, useMyPlaces, type MyPlace } from './data'
import NearYou from './NearYou'
import { BookingTicket } from './parts'

// Home answers in this order: when is my next booking, how do I book, what is new at my businesses, what is close by.
export default function Home() {
  const { user } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const go = useGo()
  const { next, places, isLoading, failed, retry } = useMyPlaces()
  return (
    <Screen tabbed head={(low) => <Hello low={low} lang={lang} onLang={setLang} name={user?.name ?? ''} first={user?.name ?? ''} mark={<Logo s={30} />}
      start={<B label={tr(lang, 'me')} onPress={() => go('/account/me')}><Avatar name={user?.name ?? ''} s={46} /></B>} />}>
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
        {isLoading ? <Loading lang={lang} /> : failed ? <LoadFailed lang={lang} onRetry={retry} /> : (
          <>
            <Feed lang={lang} />
            {places.length > 0 && <V c="gap-3"><H2>{tr(lang, 'places')}</H2><PlaceRow places={places} /></V>}
            <NearYou lang={lang} />
          </>
        )}
      </Body>
    </Screen>
  )
}

// The newest photos and videos of the businesses they follow.
function Feed({ lang }: { lang: string }) {
  const go = useGo()
  const { data = [] } = useFeed()
  if (data.length === 0) return null
  return (
    <V c="gap-1.5">
      <H2>{tr(lang, 'feedT')}</H2>
      <Slider>
        {data.map((p) => (
          <B key={p.id} c="bg-up" s={{ width: 132, height: 176, borderRadius: 22, overflow: 'hidden' }} label={[p.businessName, p.caption].filter(Boolean).join(': ')} onPress={() => go(`/${p.businessSlug}?tab=posts&post=${p.id}`)}>
            <Still post={p} />{p.isVideo && <Sign n="play" />}
            <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,.72)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 84, justifyContent: 'flex-end' }}>
              <V c="flex items-center gap-2 p-2.5"><Avatar name={p.businessName} url={p.logo} s={26} /><T c="flex-1 truncate text-[13px] font-semibold" ink="#fff">{p.businessName}</T></V>
            </LinearGradient>
          </B>
        ))}
      </Slider>
    </V>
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
