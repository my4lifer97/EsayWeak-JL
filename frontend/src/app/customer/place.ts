import { openExternal } from '../../lib/native'

type Place = { mapUrl: string | null; addressLine: string | null; city: string | null; latitude?: number | null; longitude?: number | null }

// The map link the owner saved, else their exact spot, else a map search for the address.
export function openMap(b: Place) {
  const where = b.latitude != null && b.longitude != null ? `${b.latitude},${b.longitude}` : [b.addressLine, b.city].filter(Boolean).join(', ')
  void openExternal(b.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`)
}
export const hasPlace = (b: Place) => !!(b.mapUrl || b.addressLine || b.city || b.latitude != null)
