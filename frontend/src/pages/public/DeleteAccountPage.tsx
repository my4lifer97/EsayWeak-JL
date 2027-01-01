import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCustomerAuth } from '../../lib/customerAuth'
import { customerApi } from '../../lib/customerApi'
import { apiError } from '../../lib/apiError'
import { t } from '../../lib/i18n'
import CustomerAccountNav from '../../components/customer/CustomerAccountNav'
import BackButton from '../../components/BackButton'
import InlineConfirm from '../../components/customer/InlineConfirm'

// A customer deleting their own account (DELETE /api/customer/account). Public, so it can also be
// the account-deletion link on the Google Play listing: a signed-out visitor is asked to sign in first.
export default function DeleteAccountPage() {
  const { language: lang, isAuthenticated, logout } = useCustomerAuth()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleted, setDeleted] = useState(false)

  async function deleteAccount() {
    setBusy(true)
    setError(null)
    try {
      await customerApi.delete('/customer/account')
      logout()
      setDeleted(true)
    } catch (err) {
      setError(apiError(err) ?? t(lang, 'deleteAccountFailed'))
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }

  return (
    <div className="min-h-screen bg-cream text-ink" dir={lang === 'AR' || lang === 'HE' ? 'rtl' : 'ltr'}>
      <CustomerAccountNav />
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-4">
        <BackButton lang={lang} />
        <h1 className="text-2xl font-bold text-ink">{t(lang, 'deleteAccountTitle')}</h1>

        {deleted ? (
          <p className="bg-surface border border-line rounded-xl p-4">{t(lang, 'deleteAccountDone')}</p>
        ) : (
          <>
            <div className="bg-surface border border-line rounded-xl p-4 space-y-2 text-sm">
              <p>{t(lang, 'deleteAccountWhatGoes')}</p>
              <p className="text-muted">{t(lang, 'deleteAccountWhatStays')}</p>
            </div>

            {!isAuthenticated ? (
              <Link to="/login?next=/account/delete" className="inline-block bg-coral hover:bg-coral-dark text-on-coral font-semibold px-4 py-2 rounded-lg transition-colors">
                {t(lang, 'deleteAccountSignIn')}
              </Link>
            ) : confirming ? (
              <InlineConfirm lang={lang} question={t(lang, 'deleteAccountConfirm')} busy={busy}
                yesLabel={t(lang, 'deleteAccountYes')} noLabel={t(lang, 'confirmCancelNo')}
                onYes={deleteAccount} onNo={() => setConfirming(false)} />
            ) : (
              <button type="button" onClick={() => setConfirming(true)}
                className="bg-red-600 hover:bg-red-700 text-white font-semibold px-4 py-2 rounded-lg transition-colors">
                {t(lang, 'deleteAccountButton')}
              </button>
            )}
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          </>
        )}
      </div>
    </div>
  )
}
