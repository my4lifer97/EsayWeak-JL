import axios from 'axios'
import { emit } from './bus'
import { API_URL } from './config'
import { getToken, setToken } from './store'

export const api = axios.create({ baseURL: `${API_URL}/api` })

// Why the owner was signed out: read by the guard and the sign-in screen.
export const OWNER_SESSION_ENDED = 'owner-session-ended'
export const OWNER_MUST_CHANGE = 'owner-must-change-password'

api.interceptors.request.use((config) => {
  const token = getToken('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  // The server words its errors in this language.
  if (!config.headers['X-Lang']) config.headers['X-Lang'] = localStorage.getItem('lang') ?? 'EN'
  return config
})

api.interceptors.response.use((r) => r, (err) => {
  // A 401 from the sign-in itself is a wrong password, not an ended session.
  const isLogin = err.config?.url?.includes('/auth/login')
  const status = err.response?.status, data = err.response?.data
  // An answer to a request of the login before this one says nothing about this one.
  const sent = String(err.config?.headers?.Authorization ?? '').replace('Bearer ', '')
  if (!isLogin && sent && sent === getToken('token')) {
    if (status === 401 || (status === 403 && data?.accountDisabled)) {
      setToken('token', null)
      localStorage.removeItem('user')
      emit(OWNER_SESSION_ENDED, { disabled: status === 403 })
    } else if (status === 403 && data?.mustChangePassword) emit(OWNER_MUST_CHANGE)
  }
  return Promise.reject(err)
})
