import { openInItsApp } from '../lib/native'
import type { MenuItem } from '../kit/ui'

type Place = { mapUrl: string | null; addressLine: string | null; city: string | null; latitude?: number | null; longitude?: number | null }

export const hasPlace = (b: Place) => !!(b.mapUrl || b.addressLine || b.city || b.latitude != null)

// Getting there with the app the customer likes: to the exact spot, else to the written address.
// Google Maps opens the link the owner saved when the exact spot is not known.
export function waysTo(b: Place): MenuItem[] {
  const exact = b.latitude != null && b.longitude != null
  const to = encodeURIComponent(exact ? `${b.latitude},${b.longitude}` : [b.addressLine, b.city].filter(Boolean).join(', '))
  const google = (!exact && b.mapUrl) || `https://www.google.com/maps/dir/?api=1&destination=${to}`
  return [
    { icon: 'pin', title: 'Google Maps', onClick: () => openInItsApp(google) },
    ...(to ? [{ icon: 'pin' as const, title: 'Waze', onClick: () => openInItsApp(`https://waze.com/ul?${exact ? 'll' : 'q'}=${to}&navigate=yes`) }] : []),
  ]
}
