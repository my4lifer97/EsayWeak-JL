import { useState, type Ref } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { itemName } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { openInItsApp } from '../../lib/native'
import { formatPrice } from '../../lib/price'
import Icon, { type IconName } from '../icons'
import { tr } from '../strings'
import { Avatar, Menu } from '../ui'
import { dayName } from '../util'
import { Nothing } from './parts'
import { hasPlace, waysTo } from './place'
import type { Business, Item } from './data'

// One business as its customers see it, on its own page. It must suit any trade, so nothing here is about hair, nails or teeth.

export function markFor(type: string | null | undefined): IconName {
  if (/barber|hair/.test(type ?? '')) return 'cut'
  if (/beauty|nail|spa|makeup|cosmet|brow|lash|tattoo/.test(type ?? '')) return 'glow'
  if (/clinic|medical|dent|physio|therap|doctor|health/.test(type ?? '')) return 'care'
  if (/^pet|vet/.test(type ?? '')) return 'paw'
  if (/^car\b|garage/.test(type ?? '')) return 'car'
  if (/fitness|gym|sport/.test(type ?? '')) return 'fit'
  if (/lesson|tutor|school/.test(type ?? '')) return 'book'
  if (/repair|clean|home/.test(type ?? '')) return 'tool'
  if (/photo/.test(type ?? '')) return 'cam'
  if (/consult|law|account/.test(type ?? '')) return 'bag'
  return 'shop'
}

// The owner's own photo of the service, or a drawn card with the trade's sign on it.
export function ItemArt({ item, type, n = 0, mark = 92 }: { item?: Pick<Item, 'galleryPhotos'>; type?: string | null; n?: number; mark?: number }) {
  const [broken, setBroken] = useState(false)
  const url = item?.galleryPhotos?.[0]?.url
  if (url && !broken) return <img src={mediaUrl(url)} alt="" className="a-art" onError={() => setBroken(true)} />
  return <span aria-hidden="true" className={`a-art drawn n${n % 4}`}><Icon n={markFor(type)} s={mark} /></span>
}

// The strip behind the logo: the trade's own sign, so a page looks finished before any photo is added.
export function Cover({ type }: { type?: string | null }) {
  const n = [...(type ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 4
  return <span aria-hidden="true" className={`a-cover a-art drawn n${n}`}><Icon n={markFor(type)} s={64} /><Icon n={markFor(type)} s={104} /><Icon n={markFor(type)} s={64} /></span>
}

// One service: what it is, how long, how much. Without `onClick` it is only shown (a product, work on request).
export function ServiceRow({ item, type, n, lang, onClick, label }: { label?: string; item: Pick<Item, 'nameEn' | 'nameAr' | 'nameHe' | 'durationMinutes' | 'price' | 'galleryPhotos'>; type?: string | null; n: number; lang: string; onClick?: () => void }) {
  const body = (
    <>
      <span className="a-thumb"><ItemArt item={item} type={type} n={n} mark={30} /></span>
      <span className="flex-1 min-w-0"><span className="block text-[17px] font-semibold wrap-anywhere">{itemName(item, lang)}</span>{!!item.durationMinutes && <span className="block a-mu mt-0.5">{item.durationMinutes} {tr(lang, 'min')}</span>}</span>
      {item.price !== null && <bdi className="a-money">{formatPrice(item.price)}</bdi>}
      {onClick && <Icon n="next" s={18} flip className="opacity-60" />}
    </>
  )
  return onClick ? <button type="button" className="a-card flex items-center gap-3.5 w-full text-start" aria-label={label ?? `${itemName(item, lang)}, ${tr(lang, 'bookBtn')}`} onClick={onClick}>{body}</button>
    : <div className="a-card flex items-center gap-3.5">{body}</div>
}

// "Open now, until 19:00", or when it opens next. From the days the server sent, today first.
export function OpenNow({ b, lang }: { b: Business; lang: string }) {
  const [today, ...days] = b.openingHours ?? []
  if (!today) return null
  const now = format(new Date(), 'HH:mm')
  const open = !!today.startTime && now >= today.startTime && now < today.endTime!
  const next = today.startTime && now < today.startTime ? today : days.find((d) => d.startTime)
  if (!open && !next) return null
  return (
    <p className="m-0 mt-1 flex items-center gap-2 text-[15px]">
      <i className="w-2.5 h-2.5 rounded-full flex-none" style={{ background: open ? 'var(--ok)' : 'var(--off)' }} />
      <span><b className="font-semibold">{tr(lang, open ? 'openNow' : 'closedNow')}</b> · {open ? <>{tr(lang, 'untilT')} <bdi dir="ltr">{today.endTime}</bdi></>
        : <>{tr(lang, 'opensT')} {next === today ? tr(lang, 'today') : dayName(next!.date, lang)}, <bdi dir="ltr">{next!.startTime}</bdi></>}</span>
    </p>
  )
}

// The top of a business's page, like a profile: who they are, then every way to reach them.
export function Front({ b, sub, lang, books, busy, onFollow, onPosts, onReviews, acts }: {
  b: Business; sub?: string; lang: string; books: boolean; busy: boolean; onFollow: () => void; onPosts: () => void; onReviews: () => void; acts?: Ref<HTMLDivElement>
}) {
  const navigate = useNavigate()
  const [ways, setWays] = useState<Element | null>(null)
  const insta = b.instagram, whats = b.publicWhatsApp?.replace(/\D/g, '')
  return (
    <div className="flex flex-col gap-4 px-5">
      <Cover type={b.businessTypeKey} />
      <div className="flex items-end gap-4 a-over">
        <span className="a-ring flex-none"><Avatar name={b.name} url={b.logo} s={84} /></span>
        <div className="a-stats">
          {!!b.postCount && <button type="button" onClick={onPosts}><b>{b.postCount}</b>{tr(lang, 'tabPosts')}</button>}
          <span><b>{b.followerCount ?? 0}</b>{tr(lang, b.followerCount === 1 ? 'follower1' : 'followersW')}</span>
          <button type="button" onClick={onReviews}><b><Icon n="star" s={16} className="a-star" />{b.ratingCount > 0 ? b.ratingAverage.toFixed(1) : tr(lang, 'newW')}</b>{tr(lang, 'ratingW')}</button>
        </div>
      </div>
      <div>
        {sub && <p className="m-0 font-semibold">{sub}</p>}
        <OpenNow b={b} lang={lang} />
        {b.description && <p className="m-0 mt-1 text-[15px] leading-snug whitespace-pre-wrap wrap-anywhere" dir="auto">{b.description}</p>}
      </div>
      <div ref={acts} className="a-acts">
        {books && <button type="button" className="a-btn wide" onClick={() => navigate(`/${b.slug}/book`)}><Icon n="cal" s={20} />{tr(lang, 'bookBtn')}</button>}
        <button type="button" className={`a-btn soft ${b.takesMessages === false ? 'wide' : ''}`} aria-pressed={b.isFollowed} disabled={busy} onClick={onFollow}><Icon n={b.isFollowed ? 'check' : 'plus'} s={18} />{tr(lang, b.isFollowed ? 'followsIt' : 'followIt')}</button>
        {b.takesMessages !== false && <button type="button" className="a-btn soft" onClick={() => navigate(`/account/chats/${b.slug}`)}><Icon n="chat" s={18} />{tr(lang, 'message')}</button>}
      </div>
      {(whats || insta || hasPlace(b)) && (
        <div className="flex justify-center gap-6">
          {whats && <button type="button" className="a-reach" onClick={() => openInItsApp(`https://wa.me/${whats}`)}><span><Icon n="whats" /></span>WhatsApp</button>}
          {insta && <button type="button" className="a-reach" onClick={() => openInItsApp(`https://www.instagram.com/${encodeURIComponent(insta)}/`)}><span><Icon n="insta" /></span>Instagram</button>}
          {hasPlace(b) && <button type="button" className="a-reach" aria-haspopup="menu" onClick={(e) => setWays(e.currentTarget)}><span><Icon n="pin" /></span>{tr(lang, 'directions')}</button>}
        </div>
      )}
      {ways && <Menu at={ways} label={tr(lang, 'directions')} onClose={() => setWays(null)} items={waysTo(b)} />}
    </div>
  )
}

export function Offers({ b, lang }: { b: Business; lang: string }) {
  const navigate = useNavigate()
  const books = b.acceptsBookings !== false
  const services = b.items.filter((i) => i.isBookable), shown = b.items.filter((i) => !i.isBookable)
  if (b.items.length === 0) return <Nothing icon="tag" title={tr(lang, 'noServices')} />
  return (
    <>
      {!books && services.length > 0 && <p className="a-card a-mu m-0">{tr(lang, 'bookingUnavailable')}</p>}
      {services.map((s, i) => <ServiceRow key={s.id} item={s} type={b.businessTypeKey} n={i} lang={lang} onClick={books ? () => navigate(`/${b.slug}/book?itemId=${s.id}`) : undefined} />)}
      {/* What the business shows but doesn't book: products, or work done on request. */}
      {shown.length > 0 && <h2 className="a-h2">{tr(lang, 'alsoHere')}</h2>}
      {shown.map((s, i) => <ServiceRow key={s.id} item={s} type={b.businessTypeKey} n={i + 2} lang={lang} />)}
    </>
  )
}
