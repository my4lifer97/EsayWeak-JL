import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import 'expo-sqlite/localStorage/install'

// Settings sit in localStorage (expo-sqlite gives the phone one). A sign-in token is kept in the
// phone's keychain instead; a browser, used only for tests, has none.
const web = Platform.OS === 'web'
export type TokenKey = 'token' | 'customerToken'
const now: Partial<Record<TokenKey, string | null>> = {}

export function getToken(key: TokenKey): string | null {
  if (now[key] === undefined) {
    try { now[key] = web ? localStorage.getItem(key) : SecureStore.getItem(key) } catch { now[key] = null }
  }
  return now[key] ?? null
}
export function setToken(key: TokenKey, value: string | null) {
  now[key] = value
  if (web) { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); return }
  if (value) SecureStore.setItem(key, value)
  else void SecureStore.deleteItemAsync(key).catch(() => {})
}

// Dark is the app's own look, and both sides start in Hebrew.
if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'dark')
if (!localStorage.getItem('lang')) localStorage.setItem('lang', localStorage.getItem('customerLang') ?? 'HE')
