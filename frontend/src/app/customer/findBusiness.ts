import { customerApi } from '../../lib/customerApi'
import type { Point } from '../where'
import type { Business, BusinessResult } from './data'

export type Found = { business: BusinessResult; approximate: boolean; km: number | null }
export type City = { name: string }
export type Answer = { items: Found[]; places: City[]; here: City | null }
// By a text, a city or among the followed ones (`mine`), closest first when `from` is known. With
// none of them only `here` is asked for: the town the customer is in.
export type Ask = { from?: Point | null; query?: string; city?: string; mine?: boolean; lang: string }

// The customer's own position goes to our server rounded to about 100 metres.
const cut = (n: number) => Number(n.toFixed(3))

export async function search({ from, query, city, mine, lang }: Ask): Promise<Answer> {
  const at = from && { lat: cut(from.lat), lng: cut(from.lng) }
  try {
    return (await customerApi.post<Answer>('/businesses/map', {
      lat: at?.lat ?? 0, lng: at?.lng ?? 0, km: 0, lang, mine,
      ...(at && { fromLat: at.lat, fromLng: at.lng }), ...(query && { query }), ...(city && { city }),
    })).data
  } catch (err) {
    const status = (err as { response?: { status?: number } }).response?.status
    if (status !== 404 && status !== 405) throw err
    return askOlder({ from, query, city, mine, lang })
  }
}

// ponytail: for the live server until it has /businesses/map; delete with the next app update after that.
const infos = new Map<string, Promise<Business | null>>()
async function askOlder({ from, query, city, mine }: Ask): Promise<Answer> {
  if (!query && !city && !mine) return { items: [], places: [], here: null }
  const list = mine ? (await customerApi.get<BusinessResult[]>('/businesses/followed')).data
    : (await customerApi.get<{ items: BusinessResult[] }>('/businesses/search', { params: { query, city, pageSize: 30 } })).data.items
  const items = await Promise.all(list.filter((b) => !city || b.city === city).map(async (business): Promise<Found> => {
    if (!from) return { business, approximate: false, km: null }
    if (!infos.has(business.slug)) infos.set(business.slug, customerApi.get<Business>(`/${business.slug}/info`).then((r) => r.data, () => null))
    const info = await infos.get(business.slug)!
    const km = info?.latitude != null && info.longitude != null ? Math.round(kmBetween(from, { lat: info.latitude, lng: info.longitude }) * 10) / 10 : null
    return { business, approximate: false, km }
  }))
  const cities = query ? (await customerApi.get<string[]>('/businesses/cities').catch(() => ({ data: [] as string[] }))).data : []
  const places = cities.filter((c) => c.toLowerCase().includes(query!.toLowerCase())).slice(0, 5).map((name) => ({ name }))
  return { items: items.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9)), places, here: null }
}

function kmBetween(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)))
}

// What was looked for last, on this phone only. Forgotten on sign-out (lib/customerAuth).
export type Recent = { slug: string; name: string } | { city: string }
const RECENT = 'searchRecent'
export function recents(): Recent[] {
  try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as Recent[] } catch { return [] }
}
const idOf = (r: Recent) => ('slug' in r ? r.slug : `/${r.city}`)
export const remember = (r: Recent) => localStorage.setItem(RECENT, JSON.stringify([r, ...recents().filter((x) => idOf(x) !== idOf(r))].slice(0, 6)))
