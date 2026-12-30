import { useCallback } from 'react'
import { useLocalSearchParams, useRouter, type Href } from 'expo-router'

// The app keeps the website's addresses, so a link in a message leads to the matching screen.
const TABS = ['/account/home', '/account/bookings', '/account/chats', '/account/notifications', '/admin/dashboard', '/admin/calendar', '/admin/chats', '/admin/notifications', '/admin/business']
export const isTab = (to: string) => TABS.includes(to.split(/[?#]/)[0])

type Router = ReturnType<typeof useRouter>
export function goTo(router: Router, to: string, replace?: boolean) {
  const href = to.replace('#reviews', to.includes('?') ? '&tab=info&review=1' : '?tab=info&review=1').replace(/#.*$/, '') as Href
  // A tab is there once, under everything else.
  // So is the list of businesses, when the search comes back to it.
  if (isTab(to) || (replace && to.startsWith('/browse'))) router.dismissTo(href)
  else if (replace) router.replace(href)
  else router.push(href)
}
export function useGo() {
  const router = useRouter()
  return useCallback((to: string, replace?: boolean) => goTo(router, to, replace), [router])
}
// Leaves everything that was open: signing in or out. `then` runs once the new screen is there, so
// that ending the session doesn't send the old one to the sign-in page.
export function useStartOver() {
  const router = useRouter()
  return useCallback((to: string, then?: () => void) => { if (router.canDismiss()) router.dismissAll(); router.replace(to as Href); if (then) setTimeout(then, 300) }, [router])
}
export function useBack(fallback: string) {
  const router = useRouter()
  return useCallback(() => { if (router.canGoBack()) router.back(); else router.replace(fallback as Href) }, [router, fallback])
}
// The address's own values, always as one text each.
export function useQ(): Record<string, string | undefined> {
  const all = useLocalSearchParams()
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, (Array.isArray(v) ? v[0] : v) || undefined]))
}
export function usePut() {
  const router = useRouter()
  return useCallback((params: Record<string, string | undefined>) => router.setParams(params), [router])
}
