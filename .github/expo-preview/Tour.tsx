// Copied into the app only for the pictures (expo.yml): signs in with made-up data and walks through the screens.
import { useEffect } from 'react'
import { router, type Href } from 'expo-router'
import { API_URL } from './lib/config'
import { setToken } from './lib/store'

const LANG = process.env.EXPO_PUBLIC_TOUR_LANG ?? 'HE'
localStorage.setItem('theme', process.env.EXPO_PUBLIC_TOUR_THEME ?? 'dark')
localStorage.setItem('lang', LANG)
localStorage.setItem('customerLang', LANG)
localStorage.setItem('customerUser', JSON.stringify({ id: '1', name: 'דנה', familyName: 'לוי', phone: '+972500000009' }))
localStorage.setItem('user', JSON.stringify({ id: '1', name: 'Cedar Barbers', email: 'cedar@example.com', slug: 'cedar', mustChangePassword: false }))
setToken('token', 'x'); setToken('customerToken', 'x')

const PAGES = ['/account/home', '/account/bookings', '/account/bookings/m1', '/account/chats', '/account/chats/cedar', '/account/notifications', '/account/quick', '/account/me', '/account/search', '/browse', '/cedar', '/cedar?tab=services', '/cedar?tab=info', '/cedar?post=p1', '/cedar/book', '/login', '/',
  '/admin/dashboard', '/admin/calendar', '/admin/chats', '/admin/app-chats/a3', '/admin/notifications', '/admin/business', '/admin/schedule', '/admin/customers', '/admin/customers/c9', '/admin/appointments', '/admin/appointments/t1', '/admin/services', '/admin/services?edit=94fbe7d8eadd40f08fb98b09e3303ad6', '/admin/recurring', '/admin/reviews', '/admin/support', '/admin/settings', '/admin/settings/info', '/admin/settings/booking', '/admin/login', '/request-business-account']
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export default function Tour() {
  useEffect(() => {
    void (async () => {
      await wait(4000)
      for (const [i, to] of PAGES.entries()) {
        router.replace(to as Href)
        await wait(3000)
        await fetch(`${API_URL}/shot?name=${String(i).padStart(2, '0')}${to.replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`).catch(() => {})
      }
      await fetch(`${API_URL}/shot?name=done`).catch(() => {})
    })()
  }, [])
  return null
}
