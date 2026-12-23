import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Capacitor is mocked: isNativePlatform() decides whether this behaves like the app or the website.
const nativeState = { native: false }
const browserOpen = vi.fn()
const appListeners: Record<string, (e: { canGoBack: boolean }) => void> = {}
const exitApp = vi.fn()

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => nativeState.native, getPlatform: () => (nativeState.native ? 'android' : 'web') } }))
vi.mock('@capacitor/browser', () => ({ Browser: { open: (o: { url: string }) => browserOpen(o) } }))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (name: string, fn: (e: { canGoBack: boolean }) => void) => { appListeners[name] = fn; return Promise.resolve({ remove: vi.fn() }) },
    exitApp: () => exitApp(),
  },
}))

function clickLink(href: string, target?: string) {
  const a = document.createElement('a')
  a.href = href
  if (target) a.target = target
  a.textContent = 'link'
  document.body.appendChild(a)
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  a.dispatchEvent(event)
  a.remove()
  return event
}

describe('native app shell', () => {
  beforeEach(() => {
    vi.resetModules()
    browserOpen.mockReset()
    exitApp.mockReset()
    document.documentElement.className = ''
  })
  afterEach(() => { nativeState.native = false })

  it('does nothing on the website', async () => {
    nativeState.native = false
    const { setUpNativeApp, isNativeApp } = await import('./native')
    await setUpNativeApp(vi.fn())

    expect(isNativeApp()).toBe(false)
    expect(document.documentElement.classList.contains('native-app')).toBe(false)
    expect(appListeners.backButton).toBeUndefined()
  })

  it('in the app: outside links open in the browser, our own target=_blank links open in place, normal links are left to the router', async () => {
    nativeState.native = true
    const navigate = vi.fn()
    const { setUpNativeApp } = await import('./native')
    await setUpNativeApp(navigate)

    expect(document.documentElement.classList.contains('native-app')).toBe(true)

    const outside = clickLink('https://maps.google.com/?q=shop')
    expect(outside.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(browserOpen).toHaveBeenCalledWith({ url: 'https://maps.google.com/?q=shop' }))

    const legal = clickLink('/terms?lang=HE', '_blank')
    expect(legal.defaultPrevented).toBe(true)
    expect(navigate).toHaveBeenCalledWith('/terms?lang=HE')

    const inside = clickLink('/browse')
    expect(inside.defaultPrevented).toBe(false)

    const phone = clickLink('tel:+972501234567')
    expect(phone.defaultPrevented).toBe(false)
  })

  it('in the app: the back button goes back, or leaves the app on the first screen', async () => {
    nativeState.native = true
    const { setUpNativeApp } = await import('./native')
    await setUpNativeApp(vi.fn())
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})

    appListeners.backButton({ canGoBack: true })
    expect(back).toHaveBeenCalled()

    appListeners.backButton({ canGoBack: false })
    expect(exitApp).toHaveBeenCalled()
  })
})
