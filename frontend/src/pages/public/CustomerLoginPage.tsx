import { useState } from 'react'
import { toAsciiDigits } from '../../lib/digits'
import { useNavigate, useSearchParams, Link, Navigate } from 'react-router-dom'
import { useCustomerAuth } from '../../lib/customerAuth'
import { t } from '../../lib/i18n'
import { apiError } from '../../lib/apiError'
import BackButton from '../../components/BackButton'
import LanguageSwitcher from '../../components/customer/LanguageSwitcher'
import ThemeToggle from '../../components/ThemeToggle'
import { ConsentNotice } from '../../components/LegalConsent'

type View = 'phone' | 'otp'

export default function CustomerLoginPage() {
  const { language: lang, requestOtp, verifyOtp, isAuthenticated } = useCustomerAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // Only a path inside this site: "//evil.com" or "https://..." sent people elsewhere after login (QA run 6).
  const wanted = params.get('next')
  const next = wanted && wanted.startsWith('/') && !wanted.startsWith('//') && !wanted.startsWith('/\\') ? wanted : '/browse'
  // The business whose WhatsApp bot sends the code: ?business=, else the first part of next
  // (/{slug}/book). The server ignores a name that isn't a business (/browse, /account).
  const businessSlug = params.get('business') || (wanted ? next.split(/[/?#]/)[1] : undefined) || undefined

  const [view, setView] = useState<View>('phone')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [name, setName] = useState('')
  const [familyName, setFamilyName] = useState('')
  const [isNewCustomer, setIsNewCustomer] = useState(false)
  const [devOtp, setDevOtp] = useState<string | null>(null)
  const [sentVia, setSentVia] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setError('')
    try {
      const data = await requestOtp(phone, businessSlug)
      setIsNewCustomer(data.isNewCustomer)
      setSentVia(data.channel === 'whatsapp' ? t(lang, 'otpSentWhatsApp').replace('{business}', data.businessName ?? '') : null)
      if (data.devOtp) { setDevOtp(data.devOtp); setOtp(data.devOtp) }
      setView('otp')
    } catch (err: unknown) {
      // The server's own (translated) reason: an invalid phone, or "please wait" during the 45 s
      // cooldown, which the generic "too many requests" text made sound much worse (QA run 3).
      const status = (err as { response?: { status?: number } })?.response?.status
      setError(apiError(err) ?? t(lang, status === 429 ? 'otpRateLimitError' : 'otpSendFailed'))
    } finally { setLoading(false) }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setError('')
    try {
      await verifyOtp(phone, otp, isNewCustomer ? name : undefined, isNewCustomer ? familyName : undefined)
      navigate(next)
    } catch (err: unknown) {
      setError(apiError(err) ?? t(lang, 'invalidOtp'))
    } finally { setLoading(false) }
  }

  // Already signed in (QA run 2: the form still showed): go straight where the login would lead.
  if (isAuthenticated) return <Navigate to={next} replace />

  return (
    <div className="min-h-screen bg-cream text-ink flex items-center justify-center px-4" dir={lang === 'AR' || lang === 'HE' ? 'rtl' : 'ltr'}>
      <div className="w-full max-w-sm">
        <div className="flex items-center justify-between mb-4">
          <BackButton lang={lang} />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeToggle lang={lang} />
          </div>
        </div>
        <div className="text-center mb-8">
          <Link to="/" className="text-3xl">✂️</Link>
          <h1 className="text-2xl font-bold text-ink mt-3">{t(lang, 'loginTitle')}</h1>
        </div>

        <div className="bg-surface border border-line rounded-2xl p-6">
          {view === 'phone' && (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <p className="text-muted text-sm text-center mb-1">{t(lang, 'enterPhone')}</p>
              <input
                type="tel" dir="ltr" required autoFocus
                value={phone} onChange={(e) => setPhone(e.target.value)}
                placeholder="+1234567890"
                className="w-full bg-cream border border-line rounded-xl px-4 py-3 text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral"
              />
              {error && <p className="text-red-600 text-sm text-center">{error}</p>}
              <button type="submit" disabled={loading || !phone}
                className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-semibold py-3 rounded-xl transition-colors">
                {loading ? '...' : t(lang, 'sendCode')}
              </button>
              <ConsentNotice lang={lang} />
            </form>
          )}

          {view === 'otp' && (
            <div>
              {devOtp ? (
                <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 dark:bg-yellow-900/30 dark:border-yellow-700/50 dark:text-yellow-300 rounded-lg px-3 py-2 text-xs mb-4 text-center">
                  {t(lang, 'devHint')} <span className="font-mono font-bold">{devOtp}</span>
                </div>
              ) : (
                <p className="text-muted text-sm text-center mb-4">{sentVia ?? t(lang, 'otpSent')}</p>
              )}

              <form onSubmit={handleVerifyOtp} className="space-y-4">
                {isNewCustomer && (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="login-name" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'fullName')}</label>
                      <input id="login-name" type="text" required autoFocus value={name} onChange={(e) => setName(e.target.value)}
                        className="w-full bg-cream border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
                    </div>
                    <div>
                      <label htmlFor="login-family-name" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'familyName')}</label>
                      <input id="login-family-name" type="text" required value={familyName} onChange={(e) => setFamilyName(e.target.value)}
                        className="w-full bg-cream border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
                    </div>
                  </div>
                )}

                <input
                  type="text" dir="ltr" inputMode="numeric" autoComplete="one-time-code" required autoFocus={!isNewCustomer}
                  value={otp} onChange={(e) => setOtp(toAsciiDigits(e.target.value).replace(/[^0-9]/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full bg-cream border border-line rounded-xl px-4 py-4 text-ink text-center text-2xl tracking-widest font-mono placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral"
                />

                {error && <p className="text-red-600 text-sm text-center">{error}</p>}

                <button type="submit"
                  disabled={loading || otp.length < 6 || (isNewCustomer && (!name.trim() || !familyName.trim()))}
                  className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-semibold py-3 rounded-xl transition-colors">
                  {loading ? '...' : t(lang, 'verifyCode')}
                </button>

                <button type="button"
                  onClick={() => { setView('phone'); setOtp(''); setName(''); setFamilyName(''); setDevOtp(null); setError('') }}
                  className="w-full text-muted hover:text-ink text-sm py-1 transition-colors">
                  {lang === 'AR' || lang === 'HE' ? '→' : '←'} {t(lang, 'changePhone')}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
