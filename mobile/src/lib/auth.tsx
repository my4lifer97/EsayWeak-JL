import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, OWNER_MUST_CHANGE, OWNER_SESSION_ENDED } from './api'
import { on } from './bus'
import { clearDrafts } from './drafts'
import { getToken, setToken } from './store'

interface User { id: string; name: string; email: string; slug: string; mustChangePassword: boolean }
interface AuthCtx {
  user: User | null
  login: (email: string, password: string) => Promise<User>
  verifyEmail: (email: string, code: string) => Promise<User>
  resendVerification: (email: string) => Promise<{ devCode?: string }>
  forgotPassword: (email: string) => Promise<{ devCode?: string }>
  resetPassword: (email: string, code: string, newPassword: string) => Promise<User>
  changePassword: (currentPassword: string, newPassword: string) => Promise<User>
  logout: () => void
  isAuthenticated: boolean
  // The platform switched this business off: the sign-in screen says so.
  disabled: boolean
  language: string
  setLang: (l: string) => void
  updateUserName: (name: string) => void
}
const AuthContext = createContext<AuthCtx>(null!)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    try { return getToken('token') ? JSON.parse(localStorage.getItem('user') ?? 'null') : null } catch { return null }
  })
  const [disabled, setDisabled] = useState(false)
  const [language, setLanguage] = useState(() => localStorage.getItem('lang') ?? 'HE')
  const queryClient = useQueryClient()

  // Counts choices, so a slow answer about the saved language can't undo a newer one.
  const langChoice = useRef(0)
  function setLang(l: string) {
    langChoice.current++
    localStorage.setItem('lang', l)
    setLanguage(l)
  }

  // The business's saved language takes over once its owner is signed in.
  const id = user?.id, locked = user?.mustChangePassword
  useEffect(() => {
    if (!id || locked) return
    const before = langChoice.current
    api.get('/admin/settings').then(({ data }) => {
      if (langChoice.current !== before || !data.language) return
      langChoice.current++
      localStorage.setItem('lang', data.language)
      setLanguage(data.language)
    }).catch(() => {})
  }, [id, locked])

  useEffect(() => {
    const off = [
      on(OWNER_SESSION_ENDED, (why) => { setDisabled(!!(why as { disabled: boolean }).disabled); queryClient.clear(); clearDrafts(); setUser(null) }),
      on(OWNER_MUST_CHANGE, () => setUser((u) => u && { ...u, mustChangePassword: true })),
    ]
    return () => off.forEach((stop) => stop())
  }, [queryClient])

  // Everything loaded so far belongs to whoever was signed in before.
  function storeSession(data: { token: string; id: string; name: string; email: string; slug: string; mustChangePassword?: boolean }) {
    queryClient.clear()
    clearDrafts()
    setDisabled(false)
    setToken('token', data.token)
    const u = { id: data.id, name: data.name, email: data.email, slug: data.slug, mustChangePassword: !!data.mustChangePassword }
    localStorage.setItem('user', JSON.stringify(u))
    setUser(u)
    return u
  }
  const post = async (url: string, body: object) => (await api.post(url, body)).data
  const login = async (email: string, password: string) => storeSession(await post('/auth/login', { email, password }))
  const verifyEmail = async (email: string, code: string) => storeSession(await post('/auth/verify-email', { email, code }))
  const resendVerification = (email: string) => post('/auth/resend-verification', { email })
  const forgotPassword = (email: string) => post('/auth/forgot-password', { email })
  const resetPassword = async (email: string, code: string, newPassword: string) => storeSession(await post('/auth/reset-password', { email, code, newPassword }))
  const changePassword = async (currentPassword: string, newPassword: string) => storeSession((await api.patch('/auth/change-password', { currentPassword, newPassword })).data)

  function logout() {
    setToken('token', null)
    localStorage.removeItem('user')
    queryClient.clear()
    clearDrafts()
    setDisabled(false)
    setUser(null)
  }
  function updateUserName(name: string) {
    setUser((u) => {
      if (!u) return u
      const updated = { ...u, name }
      localStorage.setItem('user', JSON.stringify(updated))
      return updated
    })
  }
  return (
    <AuthContext.Provider value={{ user, login, verifyEmail, resendVerification, forgotPassword, resetPassword, changePassword, logout, isAuthenticated: !!user, disabled, language, setLang, updateUserName }}>
      {children}
    </AuthContext.Provider>
  )
}
export const useAuth = () => useContext(AuthContext)
