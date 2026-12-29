import { Capacitor } from '@capacitor/core'

// True only inside the Android/iOS app (Capacitor). Everything app-only checks this, so the
// website behaves exactly as before.
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

export const isIPhoneApp = () => Capacitor.getPlatform() === 'ios'

// Opens a link outside the app: the system browser or the app that handles it (maps, WhatsApp).
// On the website it is an ordinary new tab.
export async function openExternal(url: string): Promise<void> {
  if (isNativeApp()) {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

// For a place another app is made for (Google Maps, Waze, WhatsApp, Instagram): in the app the phone
// opens that app itself, or the browser when it isn't installed. openExternal would show the web page.
export function openInItsApp(url: string): void {
  if (isNativeApp()) window.location.href = url // Capacitor hands another site's address to the phone; the page stays
  else window.open(url, '_blank', 'noopener,noreferrer')
}

// Wires the app shell once, at startup (main.tsx). Does nothing on the website.
//  - Android back button: close an open sheet, else back in history, or leave the app on the first screen.
//  - Links: a link to another site (maps, photos on the API host, wa.me) or with target="_blank"
//    can't open a new tab inside the app's WebView, so it goes to openExternal; a target="_blank"
//    link to one of our own pages (terms, privacy) opens in place instead.
//  - The "native-app" class on <html> lets CSS keep content clear of the status bar.
export async function setUpNativeApp(navigate: (path: string) => void, onResume?: () => void): Promise<void> {
  if (!isNativeApp()) return
  document.documentElement.classList.add('native-app')
  // On iPhone, env(safe-area-inset-*) only has values with viewport-fit=cover; the website's tag stays
  // as it is. Android goes without: the page then sits between the phone's bars, which stay dark
  // (styles.xml, capacitor.config.ts), the same on every Android and WebView version.
  const viewport = document.querySelector('meta[name="viewport"]')
  if (isIPhoneApp() && viewport && !viewport.getAttribute('content')?.includes('viewport-fit')) {
    viewport.setAttribute('content', `${viewport.getAttribute('content')}, viewport-fit=cover`)
  }

  const { App } = await import('@capacitor/app')
  if (onResume) await App.addListener('resume', onResume)
  await App.addListener('backButton', ({ canGoBack }) => {
    // An open sheet takes it first (app/ui.tsx).
    if (!window.dispatchEvent(new Event('app-back', { cancelable: true }))) return
    if (canGoBack) window.history.back()
    else void App.exitApp()
  })

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return
    const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!anchor) return
    const url = new URL(anchor.href, window.location.href)
    // mailto:, tel: and the like: the WebView already hands them to the phone.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return
    const external = url.origin !== window.location.origin
    if (!external && anchor.target !== '_blank') return
    event.preventDefault()
    if (external) void openExternal(url.href)
    else navigate(url.pathname + url.search + url.hash)
  }, true)
}

// iPhone: the app's own dark switch, not the phone's, decides whether the status bar needs light
// icons. Android's bars are always dark with light icons (capacitor.config.ts).
export async function setBarStyle(theme: 'light' | 'dark'): Promise<void> {
  if (!isIPhoneApp()) return
  const { SystemBars, SystemBarsStyle } = await import('@capacitor/core')
  await SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {})
}
