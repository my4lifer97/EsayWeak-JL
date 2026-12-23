import { useNavigate, useLocation, useParams } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import BusinessReviews from '../../components/customer/BusinessReviews'
import { useCustomerAuth } from '../../lib/customerAuth'
import { itemName } from '../../lib/i18n'
import { openExternal } from '../../lib/native'
import { formatPrice } from '../../lib/price'
import { formatDay } from '../../lib/dateLocale'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, BackBtn, Cover, Head, LoadFailed, Loading, Stars, useBack } from '../ui'
import { typeLabel, useBookings, useBusiness, useTypes, isOpen, type Business as BusinessInfo, type Item } from './data'
import { HeartBtn, useFollow } from './parts'

export const meta = (i: Pick<Item, 'durationMinutes' | 'price'>, lang: string) =>
  [i.durationMinutes ? `${i.durationMinutes} ${tr(lang, 'min')}` : '', i.price !== null ? formatPrice(i.price) : ''].filter(Boolean).join(' · ')

// The map link the owner saved, else a map search for the address.
export function openMap(b: { mapUrl: string | null; addressLine: string | null; city: string | null }) {
  void openExternal(b.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([b.addressLine, b.city].filter(Boolean).join(', '))}`)
}
export const hasPlace = (b: { mapUrl: string | null; addressLine: string | null; city: string | null }) => !!(b.mapUrl || b.addressLine || b.city)

export default function Business() {
  const { slug = '' } = useParams()
  const { isAuthenticated, language: lang } = useCustomerAuth()
  const navigate = useNavigate()
  const { hash } = useLocation()
  const back = useBack(isAuthenticated ? '/browse' : '/')
  const { data: b, isLoading, error, refetch } = useBusiness(slug)
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  const reviews = useRef<HTMLDivElement>(null)
  useEffect(() => { if (b && hash === '#reviews') reviews.current?.scrollIntoView?.() }, [b, hash])

  if (!b) {
    const missing = (error as { response?: { status?: number } } | null)?.response?.status === 404
    return (
      <div className="a-screen">
        <Head lang={lang} back="/browse" />
        {isLoading ? <Loading lang={lang} /> : missing ? <p className="a-mu text-center py-10">{tr(lang, 'noBusinessesMatch')}</p> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
      </div>
    )
  }

  const services = b.items.filter((i) => i.isBookable)
  const shown = b.items.filter((i) => !i.isBookable)
  const books = b.acceptsBookings !== false
  return (
    <div className="a-screen">
      <div className="relative">
        <Cover type={b.businessTypeKey} name={b.name} h={210} />
        <div className="absolute inset-x-4 flex justify-between" style={{ top: 'calc(16px + var(--sat))' }}>
          <span className="rounded-full" style={{ ['--up' as string]: '#121110', ['--color-ink' as string]: '246 241 234' }}><BackBtn lang={lang} onClick={back} /></span>
          <HeartBtn on={b.isFollowed} busy={busy} lang={lang} onClick={() => void toggle(b.slug, b.isFollowed)} />
        </div>
      </div>
      <div className="a-body relative" style={{ marginTop: -36 }}>
        <div className="a-card">
          <div className="flex items-center gap-3">
            <Avatar name={b.name} url={b.logo} s={56} />
            <div className="min-w-0">
              <h1 className="m-0 text-[22px] font-bold wrap-anywhere">{b.name}</h1>
              <div className="a-mu mt-0.5">{[typeLabel(types, b.businessTypeKey, lang), b.city, b.followerCount ? `${b.followerCount} ${tr(lang, 'followerCountSuffix')}` : ''].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
          {b.description && <p className="m-0 mt-3 text-[15px] leading-snug wrap-anywhere">{b.description}</p>}
          <button type="button" className="a-btn soft w-full mt-3.5" onClick={() => navigate(`/account/chats/${b.slug}`)}><Icon n="chat" s={18} />{tr(lang, 'message')}</button>
        </div>

        {b.ratingCount > 0 && (
          <button type="button" className="a-card flex items-center gap-2.5" onClick={() => reviews.current?.scrollIntoView({ behavior: 'smooth' })}>
            <Stars value={b.ratingAverage} /><b className="font-semibold">{b.ratingAverage.toFixed(1)}</b>
            <span className="a-mu flex-1">{b.ratingCount} {tr(lang, b.ratingCount === 1 ? 'reviewsCountSuffixSingular' : 'reviewsCountSuffix')}</span>
            <Icon n="next" s={18} flip className="opacity-60" />
          </button>
        )}
        {isAuthenticated && <MineHere slug={b.slug} lang={lang} />}

        {!books && services.length > 0 && <p className="a-card a-mu m-0">{tr(lang, 'bookingUnavailable')}</p>}
        {services.length > 0 && <h2 className="a-h2">{tr(lang, 'services')}</h2>}
        {services.map((s) => (
          <div key={s.id} className="a-card flex items-center gap-3">
            <span className="flex-1 min-w-0"><span className="block text-[17px] font-medium wrap-anywhere">{itemName(s, lang)}</span><span className="a-mu">{meta(s, lang)}</span></span>
            {books && <button type="button" className="a-btn" onClick={() => navigate(`/${b.slug}/book?itemId=${s.id}`)}>{tr(lang, 'bookBtn')}</button>}
          </div>
        ))}
        {shown.length > 0 && <h2 className="a-h2">{tr(lang, 'alsoHere')}</h2>}
        {shown.length > 0 && (
          <div className="a-rows">
            {shown.map((s) => <div key={s.id} className="a-row"><span className="flex-1 min-w-0 wrap-anywhere">{itemName(s, lang)}</span><span className="a-mu">{s.price !== null && formatPrice(s.price)}</span></div>)}
          </div>
        )}

        <Hours b={b} lang={lang} />
        <Place b={b} lang={lang} />
        <div ref={reviews} className="a-legacy" style={{ padding: 0, scrollMarginTop: 60 }}>
          <BusinessReviews slug={b.slug} lang={lang} isAuthenticated={isAuthenticated} openForm={hash === '#reviews'} />
        </div>
      </div>
    </div>
  )
}

export function Hours({ b, lang }: { b: BusinessInfo; lang: string }) {
  if (!b.openingHours?.some((d) => d.startTime)) return null
  return (
    <>
      <h2 className="a-h2">{tr(lang, 'openingHours')}</h2>
      <div className="a-card flex flex-col gap-2.5 text-[15px]">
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
  if (!hasPlace(b)) return null
  return (
    <button type="button" className="a-card flex items-center gap-3" onClick={() => openMap(b)}>
      <Icon n="pin" className="a-ac" />
      <span className="flex-1 min-w-0"><bdi className="block wrap-anywhere">{[b.addressLine, b.city].filter(Boolean).join(', ') || tr(lang, 'viewOnMap')}</bdi><span className="a-mu">{tr(lang, 'directions')}</span></span>
      <Icon n="next" s={18} flip className="opacity-60" />
    </button>
  )
}

function MineHere({ slug, lang }: { slug: string; lang: string }) {
  const navigate = useNavigate()
  const { data = [] } = useBookings('upcoming')
  const mine = data.filter((a) => a.businessSlug === slug && isOpen(a))
  if (mine.length === 0) return null
  return (
    <button type="button" className="a-card flex items-center gap-3" onClick={() => navigate(mine.length === 1 ? `/account/bookings/${mine[0].id}` : '/account/bookings')}>
      <Icon n="cal" className="a-ac" /><span className="flex-1">{tr(lang, 'myBookingsWithBusiness')}</span><span className="a-mu">{mine.length}</span>
      <Icon n="next" s={18} flip className="opacity-60" />
    </button>
  )
}
