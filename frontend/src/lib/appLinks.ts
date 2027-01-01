// Where a visitor gets the phone app. Empty until the app is in that store: the website then shows
// no link to it. Fill in the store's address and push, nothing else is needed here.
export const STORES = { ios: '', android: '' }

// The store of the phone that is looking; on a computer, whichever there is.
export function appLink(userAgent = navigator.userAgent, stores = STORES): string {
  if (/android/i.test(userAgent)) return stores.android
  if (/iphone|ipad|ipod/i.test(userAgent)) return stores.ios
  return stores.ios || stores.android
}
