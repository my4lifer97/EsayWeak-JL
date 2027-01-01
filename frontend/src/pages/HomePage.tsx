import { Link } from 'react-router-dom'
import { useCustomerAuth } from '../lib/customerAuth'
import { t } from '../lib/i18n'
import LanguageSwitcher from '../components/customer/LanguageSwitcher'
import ThemeToggle from '../components/ThemeToggle'
import LegalLinks from '../components/LegalLinks'
import { BRAND_NAME } from '../lib/brand'

export default function HomePage() {
  const { language: lang } = useCustomerAuth()
  const dir = lang === 'AR' || lang === 'HE' ? 'rtl' : 'ltr'

  const FEATURES = [
    { icon: '📅', title: t(lang, 'homeFeature1Title'), desc: t(lang, 'homeFeature1Desc') },
    { icon: '💬', title: t(lang, 'homeFeature2Title'), desc: t(lang, 'homeFeature2Desc') },
    { icon: '🤖', title: t(lang, 'homeFeature3Title'), desc: t(lang, 'homeFeature3Desc') },
    { icon: '🌍', title: t(lang, 'homeFeature4Title'), desc: t(lang, 'homeFeature4Desc') },
    { icon: '📱', title: t(lang, 'homeFeature5Title'), desc: t(lang, 'homeFeature5Desc') },
    { icon: '🧾', title: t(lang, 'homeFeature6Title'), desc: t(lang, 'homeFeature6Desc') },
    { icon: '🔁', title: t(lang, 'homeFeature7Title'), desc: t(lang, 'homeFeature7Desc') },
    { icon: '⏳', title: t(lang, 'homeFeature8Title'), desc: t(lang, 'homeFeature8Desc') },
    { icon: '👤', title: t(lang, 'homeFeature9Title'), desc: t(lang, 'homeFeature9Desc') },
    { icon: '🚫', title: t(lang, 'homeFeature10Title'), desc: t(lang, 'homeFeature10Desc') },
    { icon: '🔍', title: t(lang, 'homeFeature11Title'), desc: t(lang, 'homeFeature11Desc') },
  ]

  const pricingItems = [
    t(lang, 'homePricingItem1'), t(lang, 'homePricingItem2'), t(lang, 'homePricingItem3'),
    t(lang, 'homePricingItem4'), t(lang, 'homePricingItem5'), t(lang, 'homePricingItem6'),
    t(lang, 'homePricingItem7'),
  ]

  return (
    <div className="min-h-screen bg-cream text-ink" dir={dir}>
      <nav className="flex flex-wrap items-center justify-between gap-y-3 px-4 sm:px-6 py-4 border-b border-line max-w-6xl mx-auto">
        <div className="font-bold text-xl">📅 {BRAND_NAME}</div>
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-4">
          <LanguageSwitcher />
          <ThemeToggle />
          {/* Customers had no way in from here: browse the directory, or sign in to their bookings. */}
          <Link to="/browse" className="text-muted hover:text-ink text-sm transition-colors">{t(lang, 'homeBrowse')}</Link>
          <Link to="/login?next=/account/bookings" className="text-muted hover:text-ink text-sm transition-colors">{t(lang, 'homeCustomerLogin')}</Link>
          <Link to="/admin/login" className="text-muted hover:text-ink text-sm transition-colors">{t(lang, 'homeSignIn')}</Link>
          <Link to="/request-business-account" className="bg-coral hover:bg-coral-dark text-on-coral text-sm font-medium px-4 py-2 rounded-lg transition-colors">{t(lang, 'homeGetStarted')}</Link>
        </div>
      </nav>

      <section className="text-center py-24 px-4 max-w-3xl mx-auto">
        <div className="inline-block bg-coral-tint border border-coral/30 text-coral-dark text-sm font-medium px-4 py-1.5 rounded-full mb-6">
          {t(lang, 'homeTrialBadge')}
        </div>
        <h1 className="text-5xl font-bold leading-tight mb-6">{t(lang, 'homeHeadline1')}<br /><span className="text-coral-dark">{t(lang, 'homeHeadline2')}</span></h1>
        <p className="text-muted text-xl mb-10 leading-relaxed">{t(lang, 'homeSubheadline')}</p>
        <div className="flex gap-4 justify-center flex-wrap">
          <Link to="/request-business-account" className="bg-coral hover:bg-coral-dark text-on-coral font-bold px-8 py-4 rounded-2xl text-lg transition-colors">{t(lang, 'homeStartTrial')}</Link>
          <Link to="/admin/login" className="bg-teal-tint hover:bg-teal-tint/70 text-ink font-semibold px-8 py-4 rounded-2xl text-lg transition-colors">{t(lang, 'homeSignIn')}</Link>
        </div>
      </section>

      <section className="py-20 px-4 max-w-5xl mx-auto">
        <h2 className="text-3xl font-bold text-center mb-12">{t(lang, 'homeFeaturesTitle')}</h2>
        <div className="grid md:grid-cols-3 gap-6">
          {FEATURES.map((f) => (
            <div key={f.title} className="bg-surface border border-line rounded-2xl p-6">
              <div className="text-3xl mb-4">{f.icon}</div>
              <h3 className="font-semibold text-lg mb-2">{f.title}</h3>
              <p className="text-muted text-sm leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="py-20 px-4 max-w-md mx-auto text-center">
        <h2 className="text-3xl font-bold mb-4">{t(lang, 'homePricingTitle')}</h2>
        <p className="text-muted mb-10">{t(lang, 'homePricingSubtitle')}</p>
        <div className="bg-surface border border-coral/40 rounded-2xl p-8">
          <div className="text-5xl font-bold mb-2">₪120<span className="text-xl text-muted font-normal">{t(lang, 'homePricingPerMonth')}</span></div>
          <p className="text-muted mb-8">{t(lang, 'homePricingPerBusiness')}</p>
          <ul className="text-start space-y-3 mb-8">
            {pricingItems.map((item) => (
              <li key={item} className="flex items-center gap-3 text-sm">
                <span className="text-green-600 dark:text-green-400">✓</span>
                <span className="text-ink">{item}</span>
              </li>
            ))}
          </ul>
          <Link to="/request-business-account" className="block w-full bg-coral hover:bg-coral-dark text-on-coral font-bold py-3.5 rounded-xl transition-colors">
            {t(lang, 'homePricingCta')}
          </Link>
        </div>
        <div className="flex items-center justify-center gap-3 mt-6 text-muted text-xs">
          <span>{t(lang, 'homeTrialBadge')}</span>
        </div>
        <div className="flex items-center justify-center gap-2 mt-3 flex-wrap">
          {['VISA', 'Mastercard', 'AMEX'].map((brand) => (
            <span key={brand} className="bg-surface border border-line text-muted text-xs font-semibold px-3 py-1.5 rounded-lg tracking-wide">
              {brand}
            </span>
          ))}
        </div>
      </section>

      <footer className="border-t border-line py-8 text-center text-muted text-sm">
        {t(lang, 'homeFooter')}
        <LegalLinks lang={lang} className="mt-3" />
      </footer>
    </div>
  )
}
