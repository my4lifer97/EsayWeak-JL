import { useState } from 'react'
import { formatPrice } from '../../lib/price'
import { Link, useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import { t, itemName } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import BackButton from '../../components/BackButton'
import LanguageSwitcher from '../../components/customer/LanguageSwitcher'
import ThemeToggle from '../../components/ThemeToggle'
import AppointmentCard, { type Appointment } from '../../components/customer/AppointmentCard'
import BusinessReviews from '../../components/customer/BusinessReviews'
import { PostCard, PostGrid, type Post } from '../../components/customer/BusinessPosts'
import StarRating from '../../components/customer/StarRating'
import NotFoundPage from '../NotFoundPage'
import RouteErrorPage from '../../components/RouteErrorPage'
import { useDocumentTitle } from '../../lib/documentTitle'
import { appLink } from '../../lib/appLinks'

type BusinessInfo = {
  slug: string; name: string; description: string | null; logo: string | null
  language: string; isRTL: boolean; activeDays: number[]; openDates?: string[]
  items: { id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null; isBookable: boolean }[]
  isFollowed: boolean
  city: string | null; addressLine: string | null; mapUrl: string | null
  ratingCount: number; ratingAverage: number
  // The next 7 days, today first; null times = closed.
  openingHours?: { date: string; dayOfWeek: number; startTime: string | null; endTime: string | null }[]
  // False for a disabled business, an expired subscription or an ended trial.
  acceptsBookings?: boolean
  postCount?: number
}

export default function BusinessPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const { isAuthenticated, language: lang } = useCustomerAuth()
  const [followLoading, setFollowLoading] = useState(false)
  const [showAppointments, setShowAppointments] = useState(false)

  const { data: business, isLoading, error: businessError } = useQuery<BusinessInfo>({
    queryKey: ['business', slug],
    queryFn: () => customerApi.get(`/${slug}/info`).then((r) => r.data),
  })
  useDocumentTitle(business?.name)

  // A link someone shared from the app: /:slug?post=<id> opens on that post.
  const postId = useSearchParams()[0].get('post')
  const { data: posts = [], isLoading: postsLoading } = useQuery<Post[]>({
    queryKey: ['business-posts', slug],
    queryFn: () => customerApi.get(`/businesses/${slug}/posts`).then((r) => r.data),
    enabled: !!business?.postCount,
  })
  const post = posts.find((p) => p.id === postId)

  const { data: myAppointments = [] } = useQuery<Appointment[]>({
    queryKey: ['business-appointments', slug],
    queryFn: () => customerApi.get(`/customer/appointments?filter=all&businessSlug=${slug}`).then((r) => r.data),
    enabled: isAuthenticated && !!slug,
  })
  const activeAppointments = myAppointments.filter((a) => a.status === 'CONFIRMED')

  function invalidateAppointments() {
    queryClient.invalidateQueries({ queryKey: ['business-appointments', slug] })
  }

  // The customer's own language choice drives the UI everywhere, overriding this specific
  // business's configured storefront language (confirmed default behavior for this app).
  const dir = lang === 'AR' || lang === 'HE' ? 'rtl' : 'ltr'

  async function toggleFollow() {
    // Following needs a customer session (WhatsApp-link only) -- the button is disabled for
    // logged-out visitors, so this is just a guard, not a redirect (there's no sign-in page).
    if (!isAuthenticated) return
    setFollowLoading(true)
    try {
      if (business?.isFollowed) await customerApi.delete(`/businesses/${slug}/follow`)
      else await customerApi.post(`/businesses/${slug}/follow`)
      queryClient.invalidateQueries({ queryKey: ['business', slug] })
    } catch {
      // Silent before, with an unhandled rejection (QA run 7). Refetched so the button shows the truth.
      queryClient.invalidateQueries({ queryKey: ['business', slug] })
    } finally { setFollowLoading(false) }
  }

  if (isLoading || (postId && postsLoading)) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center">
        <div className="text-muted">{t(lang, 'loading')}</div>
      </div>
    )
  }
  // An unknown slug gets the real 404 page; any other failure (500, offline) isn't "not found".
  if (!business) return (businessError as { response?: { status?: number } } | null)?.response?.status === 404 ? <NotFoundPage /> : <RouteErrorPage />

  const books = business.acceptsBookings !== false && business.items.some((i) => i.isBookable)
  const app = appLink()
  const top = (
    <div className="flex items-center justify-between mb-6">
      <BackButton lang={lang} />
      <div className="flex items-center gap-2">
        <LanguageSwitcher />
        <ThemeToggle lang={lang} />
      </div>
    </div>
  )
  // Stays at the bottom of the screen: the app, and on a shared post also booking here on the website.
  const bar = (app || (post && books)) && (
    <div className="sticky bottom-0 bg-cream border-t border-line p-3">
      <div className="max-w-lg mx-auto space-y-2">
        {post && books && (
          <Link to={`/${slug}/book`} className="block w-full text-center bg-coral hover:bg-coral-dark text-on-coral font-bold py-3.5 rounded-2xl transition-colors">
            {t(lang, 'bookAppointment')}
          </Link>
        )}
        {app && (
          <a href={app} className="block w-full text-center bg-surface border border-coral/40 text-coral-dark hover:bg-coral-tint font-semibold py-3 rounded-2xl transition-colors">
            {t(lang, 'bookInApp')}
          </a>
        )}
      </div>
    </div>
  )

  if (post) {
    const others = posts.filter((p) => p !== post)
    return (
      <div className="min-h-screen bg-cream text-ink" dir={dir}>
        <div className="max-w-lg mx-auto px-4 py-10">
          {top}
          <PostCard post={post} slug={slug!} name={business.name} logo={business.logo} lang={lang} />
          <Link to={`/${slug}`} className="block text-center text-coral-dark hover:text-coral font-semibold py-4">{t(lang, 'toBusinessPage')}</Link>
          {others.length > 0 && (
            <>
              <h2 className="text-sm font-semibold text-muted mb-2">{t(lang, 'morePosts')}</h2>
              <PostGrid posts={others} slug={slug!} lang={lang} />
            </>
          )}
        </div>
        {bar}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-cream text-ink" dir={dir}>
      <div className="max-w-lg mx-auto px-4 py-10">
        {top}
        {postId && <p className="text-muted text-sm text-center bg-surface border border-line rounded-2xl p-4 mb-6">{t(lang, 'postGone')}</p>}
        <div className="text-center mb-8">
          {business.logo ? (
            <img src={mediaUrl(business.logo)} alt={business.name}
              className="w-24 h-24 rounded-full object-cover mx-auto mb-4 border border-line" />
          ) : (
            <div className="text-5xl mb-4">✂️</div>
          )}
          <h1 className="text-3xl font-bold text-ink wrap-anywhere">{business.name}</h1>
          {business.ratingCount > 0 && (
            <div className="flex justify-center mt-2">
              <StarRating value={business.ratingAverage} count={business.ratingCount} size="sm" lang={lang} />
            </div>
          )}
          {business.description && (
            <p className="text-muted mt-2 text-sm wrap-anywhere">{business.description}</p>
          )}
          {(business.city || business.addressLine || business.mapUrl) && (
            <div className="text-muted text-sm mt-3 space-y-0.5 wrap-anywhere">
              {(business.city || business.addressLine) && (
                <div>📍 <bdi>{[business.addressLine, business.city].filter(Boolean).join(', ')}</bdi></div>
              )}
              {business.mapUrl && (
                <a href={business.mapUrl} target="_blank" rel="noopener noreferrer"
                  className="text-coral-dark hover:text-coral">
                  {t(lang, 'viewOnMap')}
                </a>
              )}
            </div>
          )}
        </div>

        {business.openingHours && business.openingHours.some((d) => d.startTime) && (
          <div className="bg-surface border border-line rounded-2xl p-4 mb-4">
            <h2 className="text-ink font-semibold mb-2">{t(lang, 'openingHours')}</h2>
            <ul className="text-sm space-y-1">
              {business.openingHours.map((d, i) => (
                <li key={d.date} className={`flex justify-between gap-4 ${i === 0 ? 'text-ink font-medium' : 'text-muted'}`}>
                  <span>{new Date(`${d.date}T00:00:00`).toLocaleDateString(lang === 'AR' ? 'ar' : lang === 'HE' ? 'he' : 'en', { weekday: 'long' })}</span>
                  {d.startTime && d.endTime
                    ? <bdi dir="ltr">{d.startTime} – {d.endTime}</bdi>
                    : <span>{t(lang, 'dayClosedLabel')}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-3">
          {business.acceptsBookings === false && business.items.some((i) => i.isBookable) && (
            <p className="text-muted text-sm text-center bg-surface border border-line rounded-2xl p-4">{t(lang, 'bookingUnavailable')}</p>
          )}
          {books && (
            <button onClick={() => navigate(`/${slug}/book`)}
              className="flex items-center justify-center gap-2 w-full bg-coral hover:bg-coral-dark text-on-coral font-bold py-4 rounded-2xl transition-colors">
              ✂️ {t(lang, 'bookAppointment')}
            </button>
          )}

          <button
            disabled={followLoading}
            onClick={isAuthenticated ? toggleFollow : () => navigate(`/login?next=${encodeURIComponent(`/${slug}`)}`)}
            className={`w-full font-semibold py-3 rounded-2xl transition-colors disabled:opacity-50 ${
              business.isFollowed
                ? 'bg-teal-tint text-ink border border-line hover:bg-teal-tint/70'
                : 'bg-surface border border-coral/40 text-coral-dark hover:bg-coral-tint'
            }`}>
            {business.isFollowed ? t(lang, 'following') : t(lang, 'followBusiness')}
          </button>

          {activeAppointments.length > 0 && (
            <button
              onClick={() => setShowAppointments(!showAppointments)}
              className="w-full font-semibold py-3 rounded-2xl border border-line text-ink hover:bg-surface transition-colors">
              {t(lang, 'myBookingsWithBusiness')}
            </button>
          )}

        </div>

        {showAppointments && activeAppointments.length > 0 && (
          <div className="space-y-3 mt-4">
            {activeAppointments.map((appt) => (
              <AppointmentCard key={appt.id} appt={appt} lang={lang} showBusinessName={false} onChanged={invalidateAppointments} />
            ))}
          </div>
        )}

        {/* What a customer can actually book -- shown before the booking button leads anywhere,
            so a visitor knows what's offered, how long it takes, and what it costs first. */}
        {business.items.some((i) => i.isBookable) && (
          <div className="mt-6">
            <h2 className="text-sm font-semibold text-muted uppercase tracking-wide mb-2">{t(lang, 'ourServices')}</h2>
            <div className="space-y-2">
              {business.items.filter((i) => i.isBookable).map((i) => (
                <div key={i.id} className="bg-surface border border-line rounded-xl px-4 py-3 flex justify-between items-center gap-3">
                  <div className="min-w-0">
                    <div className="text-ink text-sm font-medium wrap-anywhere">{itemName(i, lang)}</div>
                    {i.durationMinutes !== null && (
                      <div className="text-muted text-xs mt-0.5">{i.durationMinutes} {t(lang, 'min')}</div>
                    )}
                  </div>
                  {i.price !== null && <span className="text-coral-dark text-sm font-semibold">{formatPrice(i.price)}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Showcase items -- no booking flow, just what the business offers. */}
        {business.items.some((i) => !i.isBookable) && (
          <div className="space-y-2 mt-6">
            {business.items.filter((i) => !i.isBookable).map((i) => (
              <div key={i.id} className="bg-surface border border-line rounded-xl px-4 py-3 flex justify-between items-center gap-3">
                <span className="text-ink text-sm min-w-0 wrap-anywhere">{itemName(i, lang)}</span>
                {i.price !== null && <span className="text-coral-dark text-sm font-semibold">{formatPrice(i.price)}</span>}
              </div>
            ))}
          </div>
        )}

        {posts.length > 0 && (
          <div className="mt-6">
            <h2 className="text-sm font-semibold text-muted mb-2">{t(lang, 'postsTitle')}</h2>
            <PostGrid posts={posts} slug={slug!} lang={lang} />
          </div>
        )}

        <BusinessReviews
          slug={slug!}
          lang={lang}
          isAuthenticated={isAuthenticated}
          openForm={location.hash === '#reviews'}
        />
      </div>
      {bar}
    </div>
  )
}
