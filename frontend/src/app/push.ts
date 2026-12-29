import { useEffect, useSyncExternalStore } from 'react'
import type { AxiosInstance } from 'axios'
import { api } from '../lib/api'
import { customerApi } from '../lib/customerApi'
import { isIPhoneApp, isNativeApp } from '../lib/native'
import { showArrived } from './PushBanner'
import { tr } from './strings'
import type { Side } from './util'

// Phone notifications. Each side (customer, owner) turns them on for itself on this phone; the
// phone's address then goes to the backend, which decides what to send (PushService).

// Set by vite.config.ts: whether this build has the Firebase file. Without it Android's plugin
// crashes the app on register(), so nothing about notifications is shown or called.
// iPhone: not yet. Apple's own key is missing, and the plugin there gives Apple's token, not Firebase's.
export const pushAvailable = () => !!import.meta.env.VITE_PUSH && isNativeApp() && !isIPhoneApp()

const key = (side: Side) => `push:${side}`
const http = (side: Side): AxiosInstance => (side === 'owner' ? api : customerApi)
const base = (side: Side) => (side === 'owner' ? '/admin/push-devices' : '/customer/push-devices')

// 'on', 'off' (turned off or "not now") or null while never answered.
const listeners = new Set<() => void>()
function store(side: Side, value: 'on' | 'off') {
  localStorage.setItem(key(side), value)
  listeners.forEach((l) => l())
}
const watch = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const usePushState = (side: Side) => useSyncExternalStore(watch, () => localStorage.getItem(key(side)))
export const declinePush = (side: Side) => store(side, 'off')

// Hands over the module, never the plugin itself: a Capacitor plugin answers every name, `then` too,
// so awaiting one waits forever (the "Turn on" button stayed grey).
const plugin = () => import('@capacitor/push-notifications')

let token = ''
async function register(side: Side, lang: string) {
  const { PushNotifications: push } = await plugin()
  await push.createChannel?.({ id: 'torlink', name: tr(lang, 'setAl'), importance: 4, visibility: 0 }).catch(() => {})
  token = await new Promise<string>((resolve, reject) => {
    const got = push.addListener('registration', (t) => { void done(); resolve(t.value) })
    const bad = push.addListener('registrationError', (e) => { void done(); reject(new Error(e.error)) })
    // Google never answers on a phone without its services or a connection.
    const late = setTimeout(() => { void done(); reject(new Error('timeout')) }, 30_000)
    const done = async () => { clearTimeout(late); await (await got).remove(); await (await bad).remove() }
    void Promise.all([got, bad]).then(() => push.register()).catch(reject)
  })
  await http(side).post(base(side), { token, language: lang })
}

// Asks the phone's own permission question. 'denied': the phone won't ask again, only its settings help.
export async function enablePush(side: Side, lang: string): Promise<'on' | 'denied' | 'failed'> {
  try {
    if ((await (await plugin()).PushNotifications.requestPermissions()).receive !== 'granted') return 'denied'
    await register(side, lang)
    store(side, 'on')
    return 'on'
  } catch { return 'failed' }
}

export async function disablePush(side: Side) {
  store(side, 'off')
  if (token) await http(side).post(`${base(side)}/remove`, { token }).catch(() => {})
}

// Before signing out, while the session can still say so. Never holds the sign-out up for long.
export async function forgetPush(side: Side) {
  if (!pushAvailable() || localStorage.getItem(key(side)) !== 'on') return
  localStorage.removeItem(key(side))
  if (token) await http(side).post(`${base(side)}/remove`, { token }, { timeout: 2500 }).catch(() => {})
}

// On each start and language change: the phone's address may have changed, and texts follow the language.
export function useKeepPush(side: Side, lang: string) {
  useEffect(() => {
    if (!pushAvailable() || localStorage.getItem(key(side)) !== 'on') return
    void (async () => {
      if ((await (await plugin()).PushNotifications.checkPermissions()).receive === 'granted') await register(side, lang)
    })().catch(() => {})
  }, [side, lang])
}

// Only a screen of the app itself.
function appUrl(data: unknown) {
  const url = (data as { url?: unknown } | undefined)?.url
  return typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url : undefined
}

// A tap on a notification opens its screen, also when the app was closed. One that arrives while the
// app is open means the screen is out of date: refresh reads it again.
export async function listenForPush(navigate: (path: string) => void, refresh: () => void) {
  if (!pushAvailable()) return
  const { PushNotifications: push } = await plugin()
  await push.addListener('pushNotificationReceived', ({ title, body, data }) => {
    refresh()
    const url = appUrl(data)
    if (title || body) showArrived({ title: title ?? '', text: body ?? '', url })
  })
  await push.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const url = appUrl(notification.data)
    if (url) navigate(url)
  })
}
