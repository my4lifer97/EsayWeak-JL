import { Outlet, Link, useLocation } from 'react-router-dom'
import { useCustomerAuth } from '../lib/customerAuth'
import { t } from '../lib/i18n'

// A customer signs in with their phone number and a code (see CustomerLoginPage); without a session
// this page says so and links there, instead of a redirect.
export default function CustomerProtectedRoute() {
  const { isAuthenticated, language: lang } = useCustomerAuth()
  // `next` keeps the query: a waitlist link's ?itemId=&date=&time= is the slot being offered.
  const location = useLocation()

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-cream text-ink flex items-center justify-center px-4" dir={lang === 'AR' || lang === 'HE' ? 'rtl' : 'ltr'}>
        <div className="text-center max-w-sm space-y-4">
          <p className="text-muted">{t(lang, 'signInToContinue')}</p>
          <Link
            to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}
            className="inline-block bg-coral hover:bg-coral-dark text-on-coral font-semibold px-5 py-2.5 rounded-xl transition-colors"
          >
            {t(lang, 'navLogin')}
          </Link>
        </div>
      </div>
    )
  }

  return <Outlet />
}
