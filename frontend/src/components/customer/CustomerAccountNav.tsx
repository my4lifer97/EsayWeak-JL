import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useCustomerAuth } from '../../lib/customerAuth'
import { t } from '../../lib/i18n'
import LanguageSwitcher from './LanguageSwitcher'
import ThemeToggle from '../ThemeToggle'
import { isNativeApp } from '../../lib/native'

export default function CustomerAccountNav() {
  const { language: lang, isAuthenticated, logout } = useCustomerAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const links = [
    { to: '/browse', key: 'navBrowse' as const },
    { to: '/account/bookings', key: 'navBookings' as const },
    // The app opens on the customer side; owners sign in from here. The website has its home page for that.
    ...(isNativeApp() ? [{ to: '/admin/login', key: 'navForBusinesses' as const }] : []),
  ]

  function handleSignOut() {
    logout()
    // No manual sign-in page exists anymore -- a fresh session only starts from a WhatsApp
    // booking link, so there's nowhere to send them to log back in. Browse is still open to
    // anonymous visitors.
    navigate('/browse')
  }

  return (
    <nav className="border-b border-line px-4 py-3 bg-surface">
      <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
        <Link to="/browse" className="font-bold text-ink">✂️</Link>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {links.map((l) => (
            <Link key={l.to} to={l.to}
              className={`text-sm transition-colors ${location.pathname === l.to ? 'text-ink font-medium' : 'text-muted hover:text-ink'}`}>
              {t(lang, l.key)}
            </Link>
          ))}
          {isAuthenticated ? (
            <button onClick={handleSignOut} className="text-muted hover:text-ink text-sm transition-colors">
              {t(lang, 'signOutPortal')}
            </button>
          ) : (
            <Link to="/login" className="text-muted hover:text-ink text-sm transition-colors">
              {t(lang, 'navLogin')}
            </Link>
          )}
          <LanguageSwitcher />
          <ThemeToggle lang={lang} />
        </div>
      </div>
    </nav>
  )
}
