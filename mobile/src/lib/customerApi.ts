import axios from 'axios'
import { emit } from './bus'
import { API_URL } from './config'
import { getToken, setToken } from './store'

export const customerApi = axios.create({ baseURL: `${API_URL}/api` })
export const CUSTOMER_SESSION_EXPIRED = 'customer-session-expired'

// The language of the customer screens while an owner looks at their page as customers see it.
let shownIn: string | null = null
export const setShownIn = (lang: string | null) => { shownIn = lang }

customerApi.interceptors.request.use((config) => {
  const token = getToken('customerToken')
  if (token) config.headers.Authorization = `Bearer ${token}`
  config.headers['X-Lang'] = shownIn ?? localStorage.getItem('customerLang') ?? 'HE'
  return config
})

customerApi.interceptors.response.use((r) => r, (err) => {
  // The sign-in's own 401s are wrong codes.
  const isAuth = err.config?.url?.includes('/customer/auth/')
  const sent = String(err.config?.headers?.Authorization ?? '').replace('Bearer ', '')
  if (err.response?.status === 401 && !isAuth && sent && sent === getToken('customerToken')) {
    setToken('customerToken', null)
    localStorage.removeItem('customerUser')
    emit(CUSTOMER_SESSION_EXPIRED)
  }
  return Promise.reject(err)
})
