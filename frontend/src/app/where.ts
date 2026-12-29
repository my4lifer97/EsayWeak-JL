import { useCallback, useEffect, useRef, useState } from 'react'
import { tr } from './strings'

export type Point = { lat: number; lng: number }

// Where the phone is. `exact` is for an owner marking their business; a customer's own position is
// rounded to about 100 metres before it goes anywhere.
export function whereAmI(exact = false, age = exact ? 0 : 300_000, wait = exact ? 15_000 : 10_000): Promise<Point> {
  return new Promise((done, fail) => {
    if (!navigator.geolocation) { fail(new Error('no location')); return }
    const cut = (n: number) => Number(n.toFixed(exact ? 6 : 3))
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => done({ lat: cut(coords.latitude), lng: cut(coords.longitude) }), fail,
      { enableHighAccuracy: exact, timeout: wait, maximumAge: age })
  })
}

// Set once the customer has let the app use their location, so it isn't asked about on every visit.
const ON = 'nearOn'
// Kept while the app is open, so a screen they come back to doesn't start by looking for them again.
let last: Point | null = null

// Where the customer is, found only after they tapped something that says so (`now`, or `find`).
export function useWhere(now = false) {
  const [state, setState] = useState<'ask' | 'wait' | 'off' | Point>(() => (now || localStorage.getItem(ON) ? last ?? 'wait' : 'ask'))
  const looking = useRef<Promise<Point | null> | null>(null)
  // More taps while it is looking wait for the same answer. The rough place is
  // usually there at once, but some phones only have the exact one: whichever comes first.
  const find = useCallback(() => (looking.current ??= (async () => {
    setState((s) => (typeof s === 'object' ? s : 'wait'))
    try {
      const got = await Promise.any([whereAmI(false, 60_000), whereAmI(true, 60_000, 10_000)]).catch((err: AggregateError) => { throw err.errors[0] })
      const at = { lat: Number(got.lat.toFixed(3)), lng: Number(got.lng.toFixed(3)) }
      localStorage.setItem(ON, '1')
      last = at
      setState((s) => (typeof s === 'object' && s.lat === at.lat && s.lng === at.lng ? s : at))
      return at
    } catch (err) {
      setState('off')
      last = null
      // Location switched off for a moment is not a no: only a refusal is asked about again.
      if ((err as { code?: number }).code === 1) localStorage.removeItem(ON)
      return null
    } finally { looking.current = null }
  })()), [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (typeof state === 'object' || state === 'wait') void find() }, [])
  return { state, at: typeof state === 'object' ? state : null, find }
}

// "350 m", "4.2 km", with ~ when only the business's city is known.
export const distance = (n: { km: number; approximate: boolean }, lang: string) =>
  (n.approximate ? '~' : '') + (n.km < 1 ? `${Math.max(100, Math.round(n.km * 10) * 100)} ${tr(lang, 'meters')}` : `${n.km < 10 ? n.km : Math.round(n.km)} ${tr(lang, 'km')}`)
