import { useEffect, useRef, useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { useQuery } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { tr } from '../strings'
import type { Side } from '../util'
import { api } from './api'
import { EXPO_PROJECT_ID } from './config'
import { customerApi } from './customerApi'

// Notifications on this phone. Each side (customer, owner) turns them on for itself. Two ways:
//  - the server sends one through Expo's push service, which also reaches a closed app;
//  - while the app is open it looks by itself and shows what is new, so that nothing depends on
//    that service alone. Expo Go may not get the first kind on every phone.

export const pushAvailable = () => Platform.OS !== 'web'

const key = (side: Side) => `push:${side}`
const http = (side: Side): AxiosInstance => (side === 'owner' ? api : customerApi)
const base = (side: Side) => (side === 'owner' ? '/admin/push-devices' : '/customer/push-devices')

// 'on', 'off' (turned off or "not now") or null while never answered.
const listeners = new Set<() => void>()
function store(side: Side, value: 'on' | 'off' | null) {
  if (value) localStorage.setItem(key(side), value)
  else localStorage.removeItem(key(side))
  listeners.forEach((l) => l())
}
const watch = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const usePushState = (side: Side) => useSyncExternalStore(watch, () => localStorage.getItem(key(side)), () => null)
export const declinePush = (side: Side) => store(side, 'off')

// Also while the app is open: with a banner and a sound.
if (pushAvailable()) Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

async function register(side: Side, lang: string) {
  // Apple may never answer: a simulator, or a phone without a connection.
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer in time')), 12_000))
  const { data: token } = await Promise.race([Notifications.getExpoPushTokenAsync({ projectId: EXPO_PROJECT_ID }), late])
  await http(side).post(base(side), { token, language: lang })
  localStorage.setItem('pushToken', token)
}

// 'open': allowed, but this phone got no address for a closed app. 'denied': only the phone's settings help.
export async function enablePush(side: Side, lang: string): Promise<'on' | 'open' | 'denied' | 'failed'> {
  try {
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('torlink', { name: tr(lang, 'setAl'), importance: Notifications.AndroidImportance.HIGH })
    if (!(await Notifications.requestPermissionsAsync()).granted) return 'denied'
  } catch (err) { console.warn('Could not ask about notifications:', err); return 'failed' }
  store(side, 'on')
  try { await register(side, lang); return 'on' } catch (err) { console.warn('No address for notifications:', err); return 'open' }
}

const remove = (side: Side, timeout?: number) => {
  const token = localStorage.getItem('pushToken')
  return token ? http(side).post(`${base(side)}/remove`, { token }, { timeout }).catch(() => {}) : undefined
}
export async function disablePush(side: Side) { store(side, 'off'); await remove(side) }
// Before signing out, while the session can still say so. Never holds the sign-out up for long.
export async function forgetPush(side: Side) {
  if (localStorage.getItem(key(side)) !== 'on') return
  store(side, null)
  await remove(side, 2500)
}

// On each start and language change: the phone's address may have changed, and texts follow the language.
export function useKeepPush(side: Side, lang: string, signedIn: boolean) {
  const on = usePushState(side) === 'on' && signedIn && pushAvailable()
  useEffect(() => {
    if (!on) return
    void (async () => { if ((await Notifications.getPermissionsAsync()).granted) await register(side, lang) })().catch(() => {})
  }, [on, side, lang])
}

// Only a screen of the app itself.
export function appUrl(data: unknown) {
  const url = (data as { url?: unknown } | null | undefined)?.url
  return typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url : undefined
}

export type News = { title: string; text: string; url: string }
type Counts = { count: number; notices?: number }
type Notice = { title: string; text: string; isNew: boolean; appointmentId: string | null; chatId: string; url: string | null }
type Talk = { accountId?: string; businessSlug?: string; name?: string; businessName?: string; lastText: string; lastFromOwner: boolean; lastAt: string; unread: number }

// What came since the last look: as many notices as there are new ones, and who wrote meanwhile.
export function newsOf(side: Side, lang: string, before: Counts, now: Counts, since: number, notices: Notice[], talks: Talk[]): News[] {
  const more = (now.notices ?? 0) - (before.notices ?? 0)
  const wrote = now.count - (now.notices ?? 0) - (before.count - (before.notices ?? 0))
  const owner = side === 'owner'
  const fresh = more > 0 ? notices.filter((n) => n.isNew).slice(0, Math.min(more, 3)).map((n): News => ({
    title: n.title, text: n.text,
    url: n.appointmentId ? `${owner ? '/admin/appointments' : '/account/bookings'}/${n.appointmentId}` : owner ? n.url ?? '/admin/notifications' : '/account/notifications',
  })) : []
  const written = wrote > 0 ? talks.filter((t) => t.unread > 0 && t.lastFromOwner !== owner)
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt)).filter((t, i) => i === 0 || (i < 3 && Date.parse(t.lastAt) >= since))
    .map((t): News => ({
      title: (owner ? t.name : t.businessName) ?? '', text: t.lastText || tr(lang, 'pushFile'),
      url: owner ? `/admin/app-chats/${t.accountId}` : `/account/chats/${t.businessSlug}`,
    })) : []
  return [...fresh, ...written]
}

// Came through the push service a moment ago: not shown a second time.
const arrived = new Map<string, number>()
export const noteArrived = (url: string) => { arrived.set(url, Date.now()) }
const justArrived = (url: string) => Date.now() - (arrived.get(url) ?? 0) < 60_000

// While the app is open. Right after opening it only remembers the numbers: what came before is
// already marked on the tabs.
export function useLook(side: Side, lang: string, signedIn: boolean, path: string, refresh: () => void) {
  const on = usePushState(side) === 'on' && signedIn && pushAvailable()
  const last = useRef<{ counts: Counts; at: number } | null>(null)
  const latest = useRef({ path, refresh })
  useEffect(() => { latest.current = { path, refresh } })
  const { data, dataUpdatedAt } = useQuery({
    enabled: on,
    queryKey: ['app-chats', side, 'unread'],
    queryFn: () => http(side).get<Counts>(side === 'owner' ? '/admin/app-chats/unread-count' : '/customer/chats/unread-count').then((r) => r.data),
    refetchInterval: 15_000,
  })
  useEffect(() => {
    last.current = null
    const off = AppState.addEventListener('change', (state) => { if (state === 'background') last.current = null })
    return () => off.remove()
  }, [on])
  useEffect(() => {
    if (!on || !data || AppState.currentState !== 'active') return
    const before = last.current
    last.current = { counts: data, at: dataUpdatedAt }
    if (!before || before.at === dataUpdatedAt) return
    const notices = (data.notices ?? 0) > (before.counts.notices ?? 0), talks = data.count - (data.notices ?? 0) > before.counts.count - (before.counts.notices ?? 0)
    if (!notices && !talks) return
    void (async () => {
      const [a, b] = await Promise.all([
        notices ? http(side).get<Notice[]>(side === 'owner' ? '/admin/app-notifications' : '/customer/notifications').then((r) => r.data) : [],
        talks ? http(side).get<Talk[]>(side === 'owner' ? '/admin/app-chats' : '/customer/chats').then((r) => r.data) : [],
      ])
      latest.current.refresh()
      for (const n of newsOf(side, lang, before.counts, data, before.at - 5000, a, b)) {
        // The open chat, or the list of notifications, already shows it.
        if (justArrived(n.url) || latest.current.path === n.url || (notices && latest.current.path === (side === 'owner' ? '/admin/notifications' : '/account/notifications'))) continue
        await Notifications.scheduleNotificationAsync({ content: { title: n.title, body: n.text, data: { url: n.url, own: true }, sound: true }, trigger: Platform.OS === 'android' ? { channelId: 'torlink' } : null })
      }
    })().catch(() => {})
  }, [on, data, dataUpdatedAt, side, lang])
}

export { Notifications }
