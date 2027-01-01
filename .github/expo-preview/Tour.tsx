// Copied into the app only for the pictures (expo.yml): signs in with made-up data and walks through the screens.
import { useEffect } from 'react'
import { router } from 'expo-router'
import { API_URL } from './lib/config'
import { goTo } from './kit/nav'
import { setToken } from './lib/store'
import { useQueryClient } from '@tanstack/react-query'
import { sendPost } from './owner/sending'

const LANG = process.env.EXPO_PUBLIC_TOUR_LANG ?? 'HE'
localStorage.setItem('theme', process.env.EXPO_PUBLIC_TOUR_THEME ?? 'dark')
localStorage.setItem('lang', LANG)
localStorage.setItem('customerLang', LANG)
localStorage.setItem('customerUser', JSON.stringify({ id: '1', name: 'דנה', familyName: 'לוי', phone: '+972500000009' }))
localStorage.setItem('user', JSON.stringify({ id: '1', name: 'Cedar Barbers', email: 'cedar@example.com', slug: 'cedar', mustChangePassword: false }))
setToken('token', 'x'); setToken('customerToken', 'x')

const PAGES = ['/account/home', '/account/bookings', '/account/bookings/m1', '/account/chats', '/account/chats/cedar', '/account/notifications', '/account/quick', '/account/me', '/account/search', '/browse', '/cedar', '/cedar?tab=services', '/cedar?tab=info', '/cedar?post=p1', '/cedar/book', '/login', '/',
  '/admin/dashboard', '/admin/calendar', '/admin/chats', '/admin/app-chats/a3', '/admin/notifications', '/admin/business', '/admin/schedule', '/admin/customers', '/admin/customers/c9', '/admin/appointments', '/admin/appointments/t1', '/admin/services', '/admin/services?edit=94fbe7d8eadd40f08fb98b09e3303ad6', '/admin/recurring', '/admin/reviews', '/admin/support', '/admin/settings', '/admin/settings/info', '/admin/settings/booking', '/request-business-account',
  // Again, now that everything has been loaded once. The last one is where the taps (taps.yaml) begin.
  '/account/home', '/account/chats', '/account/chats/cedar', '/account/notifications', '/account/bookings', '/account/bookings/m1']
const ONLY = new RegExp(process.env.EXPO_PUBLIC_TOUR_ONLY ?? '')
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export default function Tour() {
  const client = useQueryClient()
  useEffect(() => {
    void (async () => {
      await wait(4000)
      for (const [i, to] of PAGES.filter((p, i) => ONLY.test(p) || false).entries()) {
        goTo(router as never, to, !/m1|cedar$|a3|c9|t1/.test(to))
        await wait(3000)
        await fetch(`${API_URL}/shot?name=${String(i).padStart(2, '0')}${to.replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`).catch(() => {})
      }
      await fetch(`${API_URL}/shot?name=done`).catch(() => {})
      // The second round of taps (taps-owner.yaml) starts on another screen: expo.yml says which.
      for (;;) {
        await wait(2000)
        const { to } = await fetch(`${API_URL}/next`).then((r) => r.json()).catch(() => ({}))
        if (to) goTo(router as never, to, true)
        if (to === '/admin/business') {
          const file = (n: number) => ({ uri: `${API_URL}/api/uploads/posts/x/${n}.jpg`, name: 'photo.jpg', type: 'image/jpeg' })
          await wait(3000)
          sendPost({ slug: 'cedar', files: [file(3), file(1)], caption: 'New one', open: true }, client, LANG)
        }
      }
    })()
  }, [])
  return null
}
