import { useState, type FormEvent } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { t, type TKey } from '../../lib/i18n'
import OwnerAuthShell from '../../components/admin/OwnerAuthShell'
import WithEmail from '../../components/WithEmail'

type View = 'email' | 'reset'

export default function ForgotPasswordPage() {
  const { forgotPassword, resetPassword, language: lang } = useAuth()
  const navigate = useNavigate()
  const [view, setView] = useState<View>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [devCode, setDevCode] = useState<string | null>(null)
  const [error, setError] = useState<TKey | ''>('')
  const [loading, setLoading] = useState(false)

  async function handleRequestCode(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const data = await forgotPassword(email)
      if (data.devCode) { setDevCode(data.devCode); setCode(data.devCode) }
      setView('reset')
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      setError(status === 429 ? 'authWaitForCode' : 'authSendResetFailed')
    } finally {
      setLoading(false)
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (newPassword !== confirmNewPassword) {
      setError('authPasswordsMismatch')
      return
    }
    setLoading(true)
    try {
      await resetPassword(email, code, newPassword)
      navigate('/admin/dashboard')
    } catch {
      setError('authInvalidCode')
    } finally {
      setLoading(false)
    }
  }

  async function handleResend() {
    setError('')
    setLoading(true)
    try {
      const data = await forgotPassword(email)
      if (data.devCode) { setDevCode(data.devCode); setCode(data.devCode) }
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      setError(status === 429 ? 'authWaitForCode' : 'authResendFailed')
    } finally {
      setLoading(false)
    }
  }

  const errorBox = error && (
    <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3">
      {t(lang, error)}
    </div>
  )

  return (
    <OwnerAuthShell>
      <h1 className="text-2xl font-bold text-ink mb-2 text-center">{t(lang, 'authResetTitle')}</h1>
      <p className="text-muted text-center mb-8">
        {view === 'email' ? t(lang, 'authEnterAccountEmail') : <WithEmail text={t(lang, 'authResetCodeSent')} email={email} />}
      </p>

      {view === 'email' && (
        <form onSubmit={handleRequestCode} className="space-y-4">
          {errorBox}
          <input
            type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder={t(lang, 'authEmail')}
            className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral"
          />
          <button type="submit" disabled={loading}
            className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-bold py-3 rounded-xl transition-colors">
            {loading ? '...' : t(lang, 'authSendResetCode')}
          </button>
        </form>
      )}

      {view === 'reset' && (
        <div>
          {devCode && (
            <div className="bg-yellow-50 border border-yellow-200 dark:bg-yellow-900/30 dark:border-yellow-700/50 rounded-lg px-3 py-2 text-xs text-yellow-800 dark:text-yellow-300 mb-4 text-center">
              {t(lang, 'authDevCode')} <span className="font-mono font-bold">{devCode}</span>
            </div>
          )}
          <form onSubmit={handleReset} className="space-y-4">
            {/* Tells the password manager whose password this is, so it stops autofilling the
                saved email into the code box (an address like "name185@..." left "185" after the digit filter). */}
            <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
            <input
              type="text" inputMode="numeric" autoComplete="one-time-code" required autoFocus dir="ltr"
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="w-full bg-surface border border-line rounded-xl px-4 py-4 text-ink text-center text-2xl tracking-widest font-mono placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral"
            />
            <input
              type="password" autoComplete="new-password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t(lang, 'authNewPassword')}
              className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral"
            />
            <input
              type="password" autoComplete="new-password" required value={confirmNewPassword} onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder={t(lang, 'authConfirmNewPassword')}
              className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral"
            />
            {errorBox}
            <button type="submit" disabled={loading || code.length < 6}
              className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-bold py-3 rounded-xl transition-colors">
              {loading ? '...' : t(lang, 'authResetPassword')}
            </button>
            <button type="button" onClick={handleResend} disabled={loading}
              className="w-full text-muted hover:text-ink text-sm py-1 transition-colors">
              {t(lang, 'authResendCode')}
            </button>
          </form>
        </div>
      )}

      <p className="text-muted text-center mt-6 text-sm">
        <Link to="/admin/login" className="text-coral-dark hover:underline">{t(lang, 'authBackToSignIn')}</Link>
      </p>
    </OwnerAuthShell>
  )
}
