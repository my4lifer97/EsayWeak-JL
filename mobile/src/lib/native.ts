import { Linking, Platform } from 'react-native'
import * as WebBrowser from 'expo-web-browser'

// Apple allows no other way to pay inside an iPhone app.
export const isIPhoneApp = () => Platform.OS === 'ios'
// A web page over the app, with its own Done button.
export async function openExternal(url: string) { await WebBrowser.openBrowserAsync(url) }
// Google Maps, Waze, WhatsApp, Instagram, a call or a mail: the phone opens the app itself.
export function openInItsApp(url: string) { void Linking.openURL(url).catch(() => {}) }
// The app's own page in the phone's settings, where a refused permission is given back.
export const openPhoneSettings = () => { void Linking.openSettings().catch(() => {}) }
export const call = (phone: string) => openInItsApp(`tel:${phone}`)
