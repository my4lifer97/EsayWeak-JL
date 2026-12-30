import { useCallback, useEffect, useRef, useState } from 'react'
import * as Location from 'expo-location'
import { tr } from './strings'

export type Point = { lat: number; lng: number }
export class Refused extends Error {}

// Where the phone is. `exact` is for an owner marking their business; a customer's own position is
// rounded to about 100 metres before it goes anywhere.
export async function whereAmI(exact = false): Promise<Point> {
  const { granted } = await Location.requestForegroundPermissionsAsync()
  if (!granted) throw new Refused()
  const cut = (n: number) => Number(n.toFixed(exact ? 6 : 3))
  const known = exact ? null : await Location.getLastKnownPositionAsync({ maxAge: 60_000 }).catch(() => null)
  const got = known ?? await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: exact ? Location.Accuracy.High : Location.Accuracy.Balanced }),
    new Promise<never>((_, fail) => setTimeout(() => fail(new Error('no location')), 12_000)),
  ]).catch(async (err: unknown) => {
    // Indoors the phone may not finish measuring; a good place from the last minutes is as right.
    const recent = exact ? await Location.getLastKnownPositionAsync({ maxAge: 300_000, requiredAccuracy: 60 }).catch(() => null) : null
    if (recent) return recent
    throw err
  })
  return { lat: cut(got.coords.latitude), lng: cut(got.coords.longitude) }
}

// Set once the customer has let the app use their location, so it isn't asked about on every visit.
const ON = 'nearOn'
let last: Point | null = null

// Where the customer is, found only after they tapped something that says so (`now`, or `find`).
export function useWhere(now = false) {
  const [state, setState] = useState<'ask' | 'wait' | 'off' | Point>(() => (now || localStorage.getItem(ON) ? last ?? 'wait' : 'ask'))
  const looking = useRef<Promise<Point | null> | null>(null)
  // More taps while it is looking wait for the same answer.
  const find = useCallback(() => {
    async function look() {
      setState((s) => (typeof s === 'object' ? s : 'wait'))
      try {
        const at = await whereAmI()
        localStorage.setItem(ON, '1')
        last = at
        setState((s) => (typeof s === 'object' && s.lat === at.lat && s.lng === at.lng ? s : at))
        return at
      } catch (err) {
        setState('off')
        last = null
        // Location switched off for a moment is not a no: only a refusal is asked about again.
        if (err instanceof Refused) localStorage.removeItem(ON)
        return null
      } finally { looking.current = null }
    }
    return looking.current ??= look()
  }, [])
  const [start] = useState(state)
  useEffect(() => { if (start !== 'ask') void find() }, [start, find])
  return { state, at: typeof state === 'object' ? state : null, find }
}

// "350 m", "4.2 km", with ~ when only the business's city is known.
export const distance = (n: { km: number; approximate: boolean }, lang: string) =>
  (n.approximate ? '~' : '') + (n.km < 1 ? `${Math.max(100, Math.round(n.km * 10) * 100)} ${tr(lang, 'meters')}` : `${n.km < 10 ? n.km : Math.round(n.km)} ${tr(lang, 'km')}`)
