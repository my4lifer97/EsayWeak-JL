import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { format } from 'date-fns'
import { itemName } from '../lib/i18n'
import { openInItsApp } from '../lib/native'
import { formatPrice } from '../lib/price'
import { Avatar, B, H2, Icon, ltr, Menu, Nothing, T, useColors, useGo, V, type At, type IconName } from '../kit/ui'
import { tr } from '../strings'
import { dayName, dots } from '../util'
import { Cover, Thumb } from './art'
import type { Business, Item } from './data'
import { hasPlace, waysTo } from './place'

// One business as its customers see it, on its own page.

export const meta = (i: Pick<Item, 'durationMinutes' | 'price'>, lang: string) =>
  dots(i.durationMinutes ? `${i.durationMinutes} ${tr(lang, 'min')}` : '', i.price !== null ? formatPrice(i.price) : '')

// One service: what it is, how long, how much. Without `onPress` it is only shown (a product, work on request).
export function ServiceRow({ item, type, n, lang, onPress, label, note }: { label?: string; note?: string; item: Pick<Item, 'nameEn' | 'nameAr' | 'nameHe' | 'durationMinutes' | 'price' | 'galleryPhotos' | 'photo'>; type?: string | null; n: number; lang: string; onPress?: () => void }) {
  const body = (
    <>
      <Thumb item={item} type={type} n={n} mark={30} />
      <V c="flex-1"><T c="text-[17px] font-semibold">{itemName(item, lang)}</T>{!!item.durationMinutes && <T c="a-mu mt-0.5">{item.durationMinutes} {tr(lang, 'min')}</T>}{!!note && <T c="a-ac text-sm mt-0.5">{note}</T>}</V>
      {item.price !== null && <T c="a-money">{ltr(formatPrice(item.price))}</T>}
      {onPress && <Icon n="next" s={18} flip c="opacity-60" />}
    </>
  )
  return onPress ? <B c="a-card flex items-center gap-3.5" label={label ?? `${itemName(item, lang)}, ${tr(lang, 'bookBtn')}`} onPress={onPress}>{body}</B> : <V c="a-card flex items-center gap-3.5">{body}</V>
}

// "Open now, until 19:00", or when it opens next. From the days the server sent, today first.
export function OpenNow({ b, lang }: { b: Business; lang: string }) {
  const C = useColors()
  const [today, ...days] = b.openingHours ?? []
  if (!today) return null
  const now = format(new Date(), 'HH:mm')
  const open = !!today.startTime && now >= today.startTime && now < today.endTime!
  const next = today.startTime && now < today.startTime ? today : days.find((d) => d.startTime)
  if (!open && !next) return null
  return (
    <V c="mt-1 flex items-center gap-2">
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: open ? C.ok : C.off }} />
      <T c="flex-1 text-[15px]"><T c="font-semibold">{tr(lang, open ? 'openNow' : 'closedNow')}</T> · {open ? `${tr(lang, 'untilT')} ${ltr(today.endTime!)}` : `${tr(lang, 'opensT')} ${next === today ? tr(lang, 'today') : dayName(next!.date, lang)}, ${ltr(next!.startTime!)}`}</T>
    </V>
  )
}

// `main`: the one thing this screen is for; the others stay quiet beside it.
export function Reach({ icon, label, onPress, none, main }: { icon: IconName; label: string; onPress: (at: At) => void; none?: boolean; main?: boolean }) {
  return <B c="a-reach" onPress={onPress}><V c={`a-reachs ${none ? 'none' : main ? 'main' : ''}`}><Icon n={icon} /></V><T c="text-[13px]">{label}</T></B>
}
export function Stat({ value, label, onPress }: { value: ReactNode; label: string; onPress?: () => void }) {
  const inside = <><V c="flex items-center gap-1 text-xl font-bold leading-normal text-ink">{value}</V><T c="text-[13px]">{label}</T></>
  return onPress ? <B c="a-stat" onPress={onPress}>{inside}</B> : <V c="a-stat">{inside}</V>
}

// The top of a business's page, like a profile: who they are, then every way to reach them.
export function Front({ b, sub, lang, books, busy, onFollow, onPosts, onReviews, onActs }: {
  b: Business; sub?: string; lang: string; books: boolean; busy: boolean; onFollow: () => void; onPosts: () => void; onReviews: () => void; onActs: (bottom: number) => void
}) {
  const go = useGo()
  const [ways, setWays] = useState<At | null>(null)
  const insta = b.instagram, whats = b.publicWhatsApp?.replace(/\D/g, '')
  return (
    <V c="gap-4 px-5">
      <Cover type={b.businessTypeKey} url={b.coverPhoto} />
      <V c="flex items-end gap-4" s={{ marginTop: -58 }}>
        <V c="a-ring" s={{ alignSelf: 'flex-end' }}><Avatar name={b.name} url={b.logo} s={84} /></V>
        <V c="flex-1 flex justify-around" s={{ paddingTop: 54, gap: 2 }}>
          {!!b.postCount && <Stat value={b.postCount} label={tr(lang, 'tabPosts')} onPress={onPosts} />}
          <Stat value={b.followerCount ?? 0} label={tr(lang, b.followerCount === 1 ? 'follower1' : 'followersW')} />
          <Stat value={<><Icon n="star" s={16} c="a-star" /><T>{b.ratingCount > 0 ? b.ratingAverage.toFixed(1) : tr(lang, 'newW')}</T></>} label={tr(lang, 'ratingW')} onPress={onReviews} />
        </V>
      </V>
      <View>
        {!!sub && <T c="font-semibold">{sub}</T>}
        <OpenNow b={b} lang={lang} />
        {b.description && <T auto c="mt-1 text-[15px] leading-snug">{b.description}</T>}
      </View>
      <V c="gap-2.5" onLayout={(e) => onActs(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>
        {books && <B c="a-btn lg" onPress={() => go(`/${b.slug}/book`)}><Icon n="cal" s={20} />{tr(lang, 'bookBtn')}</B>}
        <V c="flex gap-2.5">
          <B c="a-btn soft flex-1" aria-pressed={b.isFollowed} disabled={busy} onPress={onFollow}><Icon n={b.isFollowed ? 'check' : 'plus'} s={18} />{tr(lang, b.isFollowed ? 'followsIt' : 'followIt')}</B>
          {b.takesMessages !== false && <B c="a-btn soft flex-1" onPress={() => go(`/account/chats/${b.slug}`)}><Icon n="chat" s={18} />{tr(lang, 'message')}</B>}
        </V>
      </V>
      {(whats || insta || hasPlace(b)) && (
        <V c="flex justify-center gap-6">
          {!!whats && <Reach icon="whats" label="WhatsApp" onPress={() => openInItsApp(`https://wa.me/${whats}`)} />}
          {insta && <Reach icon="insta" label="Instagram" onPress={() => openInItsApp(`https://www.instagram.com/${encodeURIComponent(insta)}/`)} />}
          {hasPlace(b) && <Reach icon="pin" label={tr(lang, 'directions')} onPress={setWays} />}
        </V>
      )}
      {ways && <Menu at={ways} label={tr(lang, 'directions')} onClose={() => setWays(null)} items={waysTo(b)} />}
    </V>
  )
}

export function Offers({ b, lang }: { b: Business; lang: string }) {
  const go = useGo()
  const books = b.acceptsBookings !== false
  const services = b.items.filter((i) => i.isBookable), shown = b.items.filter((i) => !i.isBookable)
  if (b.items.length === 0) return <Nothing icon="tag" title={tr(lang, 'noServices')} />
  return (
    <>
      {!books && services.length > 0 && <T c="a-card a-mu">{tr(lang, 'bookingUnavailable')}</T>}
      {services.map((s, i) => <ServiceRow key={s.id} item={s} type={b.businessTypeKey} n={i} lang={lang} onPress={books ? () => go(`/${b.slug}/book?itemId=${s.id}`) : undefined} />)}
      {/* What the business shows but doesn't book: products, or work done on request. */}
      {shown.length > 0 && <H2>{tr(lang, 'alsoHere')}</H2>}
      {shown.map((s, i) => <ServiceRow key={s.id} item={s} type={b.businessTypeKey} n={i + 2} lang={lang} />)}
    </>
  )
}
