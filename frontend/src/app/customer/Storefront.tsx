import { Children, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { itemName } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { openExternal } from '../../lib/native'
import { formatPrice } from '../../lib/price'
import Icon, { type IconName } from '../icons'
import { tr } from '../strings'
import { Avatar } from '../ui'
import { hasPlace, openMap } from './place'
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

// A row that scrolls sideways, with dots for where in it you are.
export function Slider({ children }: { children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const count = Children.count(children)
  function moved() {
    const el = row.current
    const room = el ? el.scrollWidth - el.clientWidth : 0
    // Negative from right to left.
    if (el && room > 0) setAt(Math.round((Math.abs(el.scrollLeft) / room) * (count - 1)))
  }
  return (
    <div>
      <div ref={row} className="a-slider" onScroll={moved}>{children}</div>
      {count > 2 && count <= 12 && <div className="a-dots" aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} className={i === at ? 'on' : ''} />)}</div>}
    </div>
  )
}

// The top of a business's page, like a profile: who they are, then every way to reach them.
export function Front({ b, sub, lang, books, busy, onFollow, onPosts, onReviews }: {
  b: Business; sub?: string; lang: string; books: boolean; busy: boolean; onFollow: () => void; onPosts: () => void; onReviews: () => void
}) {
  const navigate = useNavigate()
  const insta = b.instagram, whats = b.publicWhatsApp?.replace(/\D/g, '')
  return (
    <div className="flex flex-col gap-4 px-5">
      <div className="flex items-center gap-4">
        <span className="a-ring flex-none"><Avatar name={b.name} url={b.logo} s={84} /></span>
        <div className="a-stats">
          {b.postCount !== undefined && <button type="button" onClick={onPosts}><b>{b.postCount}</b>{tr(lang, 'tabPosts')}</button>}
          <span><b>{b.followerCount ?? 0}</b>{tr(lang, 'followersW')}</span>
          <button type="button" onClick={onReviews}><b><Icon n="star" s={16} className="a-star" />{b.ratingCount > 0 ? b.ratingAverage.toFixed(1) : '–'}</b>{tr(lang, 'ratingW')}</button>
        </div>
      </div>
      <div>
        {sub && <p className="m-0 font-semibold">{sub}</p>}
        {b.description && <p className="m-0 mt-1 text-[15px] leading-snug whitespace-pre-wrap wrap-anywhere" dir="auto">{b.description}</p>}
      </div>
      <div className="a-acts">
        {books && <button type="button" className="a-btn wide" onClick={() => navigate(`/${b.slug}/book`)}><Icon n="cal" s={20} />{tr(lang, 'bookBtn')}</button>}
        <button type="button" className="a-btn soft" aria-pressed={b.isFollowed} disabled={busy} onClick={onFollow}><Icon n={b.isFollowed ? 'check' : 'plus'} s={18} />{tr(lang, b.isFollowed ? 'followsIt' : 'followIt')}</button>
        <button type="button" className="a-btn soft" onClick={() => navigate(`/account/chats/${b.slug}`)}><Icon n="chat" s={18} />{tr(lang, 'message')}</button>
      </div>
      {(whats || insta || hasPlace(b)) && (
        <div className="flex justify-center gap-6">
          {whats && <button type="button" className="a-reach" onClick={() => void openExternal(`https://wa.me/${whats}`)}><span><Icon n="whats" /></span>WhatsApp</button>}
          {insta && <button type="button" className="a-reach" onClick={() => void openExternal(`https://www.instagram.com/${encodeURIComponent(insta)}/`)}><span><Icon n="insta" /></span>Instagram</button>}
          {hasPlace(b) && <button type="button" className="a-reach" onClick={() => openMap(b)}><span><Icon n="pin" /></span>{tr(lang, 'directions')}</button>}
        </div>
      )}
    </div>
  )
}

export function Offers({ b, lang }: { b: Business; lang: string }) {
  const navigate = useNavigate()
  const books = b.acceptsBookings !== false
  const services = b.items.filter((i) => i.isBookable), shown = b.items.filter((i) => !i.isBookable)
  return (
    <>
      {!books && services.length > 0 && <p className="a-card a-mu m-0">{tr(lang, 'bookingUnavailable')}</p>}
      {services.length > 0 && (
        <section>
          <div className="flex items-center mb-3">
            <h2 className="a-h2 flex-1">{tr(lang, 'available')}</h2>
            {books && services.length > 2 && <button type="button" className="a-btn link" onClick={() => navigate(`/${b.slug}/book`)}>{tr(lang, 'seeAll')}</button>}
          </div>
          <Slider>
            {services.map((s, i) => (
              <button key={s.id} type="button" className="a-tall" disabled={!books} aria-label={`${itemName(s, lang)}${books ? `, ${tr(lang, 'bookBtn')}` : ''}`} onClick={() => navigate(`/${b.slug}/book?itemId=${s.id}`)}>
                <ItemArt item={s} type={b.businessTypeKey} n={i} />
                {!!s.durationMinutes && <span className="top"><Icon n="clock" s={14} />{s.durationMinutes} {tr(lang, 'min')}</span>}
                <span className="end"><b>{itemName(s, lang)}</b>{s.price !== null && <bdi className="a-money">{formatPrice(s.price)}</bdi>}</span>
              </button>
            ))}
          </Slider>
        </section>
      )}
      {/* What the business shows but doesn't book: products, or work done on request. */}
      {shown.length > 0 && (
        <section>
          <h2 className="a-h2 mb-3">{tr(lang, 'alsoHere')}</h2>
          <Slider>
            {shown.map((s, i) => (
              <div key={s.id} className="a-tall">
                <ItemArt item={s} type={b.businessTypeKey} n={i + 2} />
                {s.price !== null && <span className="top"><bdi>{formatPrice(s.price)}</bdi></span>}
                <span className="end"><b>{itemName(s, lang)}</b></span>
              </div>
            ))}
          </Slider>
        </section>
      )}
    </>
  )
}
