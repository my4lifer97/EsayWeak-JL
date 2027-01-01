import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { usePlatformAdminAuth } from '../../lib/platformAdminAuth'
import { platformAdminApi } from '../../lib/platformAdminApi'
import ThemeToggle from '../../components/ThemeToggle'

export default function PlatformAdminLoginPage() {
  const { login, bootstrap, isAuthenticated } = usePlatformAdminAuth()
  const navigate = useNavigate()
  const [bootstrapAvailable, setBootstrapAvailable] = useState<boolean | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    platformAdminApi.get('/platform-admin/bootstrap-available')
      .then(({ data }) => setBootstrapAvailable(data.available))
      .catch(() => setBootstrapAvailable(false))
  }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      if (bootstrapAvailable) await bootstrap(email, password, name)
      else await login(email, password)
      navigate('/platform-admin')
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: { error?: string } } })?.response
      if (resp?.status === 429) setError(resp.data?.error ?? 'Too many sign-in attempts. Try again later.')
      // Only a 401 means the details were wrong; a network error or a 500 used to say so too.
      else if (!resp?.status || resp.status >= 500) setError('Could not reach the server. Try again.')
      else setError(bootstrapAvailable ? 'Could not create admin account' : 'Invalid email or password')
    } finally {
      setLoading(false)
    }
  }

  if (isAuthenticated) return <Navigate to="/platform-admin" replace />
  if (bootstrapAvailable === null) return null

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center p-4 relative">
      <div className="absolute top-4 end-4"><ThemeToggle /></div>
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold text-ink mb-2 text-center">Platform Admin</h1>
        <p className="text-muted text-center mb-8">
          {bootstrapAvailable ? 'Create the admin account' : 'Sign in'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3">
              {error}
            </div>
          )}
          {bootstrapAvailable && (
            <input
              type="text" required value={name} onChange={(e) => setName(e.target.value)}
              placeholder="Name"
              className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral"
            />
          )}
          <input
            type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral"
          />
          <input
            type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder="Password" minLength={bootstrapAvailable ? 8 : undefined}
            className="w-full bg-surface border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:ring-2 focus:ring-coral"
          />
          <button
            type="submit" disabled={loading}
            className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-bold py-3 rounded-xl transition-colors"
          >
            {loading ? '...' : bootstrapAvailable ? 'Create Admin Account' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  )
}
