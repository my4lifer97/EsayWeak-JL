import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { on } from './bus'
import { customerApi, CUSTOMER_SESSION_EXPIRED, setShownIn } from './customerApi'
import { clearDrafts } from './drafts'
import { getToken, setToken } from './store'

interface CustomerUser { id: string; name: string; familyName: string; phone: string }
// channel: where the code went, 'whatsapp' (that business's bot) or 'sms'.
export interface OtpRequestResult { isNewCustomer: boolean; devOtp?: string; channel?: 'whatsapp' | 'sms'; businessName?: string | null }
interface CustomerAuthCtx {
  user: CustomerUser | null
  loginWithWhatsAppToken: (token: string) => Promise<{ businessSlug: string; itemId: string }>
  requestOtp: (phone: string, businessSlug?: string) => Promise<OtpRequestResult>
  verifyOtp: (phone: string, otp: string, name?: string, familyName?: string) => Promise<void>
  logout: () => void
  isAuthenticated: boolean
  language: string
  setLang: (l: string) => void
  // The owner's own page as customers see it keeps the owner's language; the customer's saved choice is not touched.
  showIn: (l: string | null) => void
}
const CustomerAuthContext = createContext<CustomerAuthCtx>(null!)

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CustomerUser | null>(() => {
    try { return getToken('customerToken') ? JSON.parse(localStorage.getItem('customerUser') ?? 'null') : null } catch { return null }
  })
  const [language, setLanguage] = useState(() => localStorage.getItem('customerLang') ?? 'HE')
  const [shown, setShown] = useState<string | null>(null)
  const queryClient = useQueryClient()

  function showIn(l: string | null) { setShownIn(l); setShown(l) }

  function setLang(l: string) {
    localStorage.setItem('customerLang', l)
    setLanguage(l)
    showIn(null)
  }
  function storeSession(data: { token: string; customerId: string; name: string; familyName: string; phone: string }) {
    queryClient.clear()
    clearDrafts()
    setToken('customerToken', data.token)
    const u: CustomerUser = { id: data.customerId, name: data.name, familyName: data.familyName, phone: data.phone }
    localStorage.setItem('customerUser', JSON.stringify(u))
    setUser(u)
  }
  // The link a business's WhatsApp sent: its token says who the customer is.
  async function loginWithWhatsAppToken(token: string) {
    const { data } = await customerApi.post('/customer/auth/whatsapp', { token })
    storeSession(data)
    if (data.language) setLang(data.language)
    return { businessSlug: data.businessSlug, itemId: data.itemId }
  }
  async function requestOtp(phone: string, businessSlug?: string): Promise<OtpRequestResult> {
    return (await customerApi.post('/customer/auth/otp', { phone, businessSlug })).data
  }
  async function verifyOtp(phone: string, otp: string, name?: string, familyName?: string) {
    storeSession((await customerApi.post('/customer/auth/verify', { phone, otp, name, familyName })).data)
  }
  function logout() {
    setToken('customerToken', null)
    localStorage.removeItem('customerUser')
    localStorage.removeItem('searchRecent') // the last searches
    clearDrafts()
    queryClient.clear()
    setUser(null)
  }
  useEffect(() => on(CUSTOMER_SESSION_EXPIRED, () => { queryClient.clear(); setUser(null) }), [queryClient])

  return (
    <CustomerAuthContext.Provider value={{ user, loginWithWhatsAppToken, requestOtp, verifyOtp, logout, isAuthenticated: !!user, language: shown ?? language, setLang, showIn }}>
      {children}
    </CustomerAuthContext.Provider>
  )
}
export const useCustomerAuth = () => useContext(CustomerAuthContext)
