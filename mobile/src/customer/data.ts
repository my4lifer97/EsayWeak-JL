import { useInfiniteQuery, useQueries, useQuery, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import type { Appointment } from './types'
import { customerApi } from '../lib/customerApi'
import { localToday } from '../lib/localDate'
import type { ChatRow } from '../shared/Chat'

export type { Appointment }
export type Photo = { id: string; url: string }
export type Item = {
  id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null
  photoMode: 'None' | 'OwnerGallery' | 'CustomerUpload' | 'Both'; isBookable: boolean; galleryPhotos: Photo[]
  // The service's own picture: an address, or a ready one (pictures.ts). Missing from an older server.
  photo?: string | null
}
export type Business = {
  slug: string; name: string; description: string | null; logo: string | null; items: Item[]
  activeDays: number[]; openDates?: string[]; isFollowed: boolean; waitlistEnabled: boolean
  city: string | null; addressLine: string | null; mapUrl: string | null; ratingCount: number; ratingAverage: number
  openingHours?: { date: string; startTime: string | null; endTime: string | null }[]
  acceptsBookings?: boolean; businessTypeKey?: string | null; followerCount?: number
  // Missing until the server has them.
  instagram?: string | null; publicWhatsApp?: string | null; takesMessages?: boolean; latitude?: number | null; longitude?: number | null; postCount?: number; coverPhoto?: string | null; cancelHoursBefore?: number | null
}
export type BusinessResult = {
  slug: string; description: string | null; followerCount: number; name: string; logo: string | null; isFollowed: boolean
  businessTypeKey: string | null; city: string | null; ratingAverage: number; ratingCount: number
}
export type BusinessType = { id: string; key: string; displayNameEn: string; displayNameAr: string; displayNameHe: string }

export type Post = { id: string; isVideo: boolean; url: string; coverUrl: string | null; caption: string | null; createdAt: string; pinned?: boolean
  // The photos and videos after the first, in a post with several.
  moreUrls?: string[] | null
  // Missing on an older server, which has no likes and comments. commentsOpen: for the owner, this post's own switch.
  likeCount?: number; liked?: boolean; commentCount?: number; commentsOpen?: boolean
}

const get = <T,>(url: string) => () => customerApi.get<T>(url).then((r) => r.data)

const business = (slug: string) => ({ queryKey: ['business', slug], queryFn: get<Business>(`/${slug}/info`) })
export const useBusiness = (slug: string, enabled = true) => useQuery({ enabled, ...business(slug) })
export const useBusinesses = (slugs: string[]) => useQueries({ queries: slugs.map(business) })
export const useBookings = (filter: 'upcoming' | 'past' | 'all') =>
  useQuery({ queryKey: ['my-bookings', filter], queryFn: get<Appointment[]>(`/customer/appointments?filter=${filter}`), refetchInterval: 10_000 })
export const usePosts = (slug: string, enabled = true) => useQuery({ enabled, queryKey: ['posts', slug], queryFn: get<Post[]>(`/businesses/${slug}/posts`) })
export const useFollowed = () => useQuery({ queryKey: ['followed-businesses'], queryFn: get<BusinessResult[]>('/businesses/followed') })
export const useTypes = () => useQuery({ queryKey: ['business-types'], queryFn: get<BusinessType[]>('/business-types'), staleTime: 3_600_000 })

type Conversation = Omit<ChatRow, 'id' | 'name'> & { businessSlug: string; businessName: string }
export const useChats = () => useQuery({
  queryKey: ['app-chats', 'customer', 'list'],
  queryFn: () => customerApi.get<Conversation[]>('/customer/chats')
    .then((r) => r.data.map((c): ChatRow => ({ ...c, id: c.businessSlug, name: c.businessName }))),
  refetchInterval: 10_000,
})

export type FeedPost = Post & { businessSlug: string; businessName: string; logo: string | null }
// The posts of the businesses they follow, newest first, a page at a time.
const FEED = 10
export const useFeed = () => useInfiniteQuery({
  queryKey: ['feed'], initialPageParam: '',
  queryFn: ({ pageParam }) => get<FeedPost[]>(`/customer/feed?take=${FEED}${pageParam && `&before=${encodeURIComponent(pageParam)}`}`)(),
  getNextPageParam: (last) => (last.length === FEED ? last[FEED - 1].createdAt : undefined),
})
// Changes a post wherever it is shown, without loading it again.
export function patchPost(client: QueryClient, id: string, change: (p: Post) => Partial<Post>) {
  const all = <T extends Post>(list: T[]) => list.map((p) => (p.id === id ? { ...p, ...change(p) } : p))
  client.setQueriesData<InfiniteData<FeedPost[]>>({ queryKey: ['feed'] }, (d) => d && { ...d, pages: d.pages.map(all) })
  client.setQueriesData<Post[]>({ queryKey: ['posts'] }, (d) => d && all(d))
}

export function typeLabel(types: BusinessType[] | undefined, key: string | null | undefined, lang: string) {
  const type = types?.find((x) => x.key === key)
  return type && (lang === 'AR' ? type.displayNameAr : lang === 'HE' ? type.displayNameHe : type.displayNameEn)
}

export type MyPlace = { slug: string; name: string; logo?: string | null; last?: Appointment; followed?: boolean }

// The customer's own businesses: the one they booked with last comes first, then the one before it, then the ones they only follow.
export function useMyPlaces() {
  const all = useBookings('all')
  const followed = useFollowed()
  const at = (a: Appointment) => a.date + a.startTime
  const open = (all.data ?? []).filter(isOpen).sort((a, b) => at(a).localeCompare(at(b)))
  const past = (all.data ?? []).filter((a) => a.status === 'COMPLETED').sort((a, b) => at(b).localeCompare(at(a)))
  const made = (a: Appointment) => a.createdAt ?? at(a)
  const booked = [...open, ...past].sort((a, b) => made(b).localeCompare(made(a)))
  const places = new Map<string, MyPlace>()
  // Not where they can no longer book: closed for bookings, or closed to this customer.
  for (const a of booked) if (a.canBook !== false && !places.has(a.businessSlug)) places.set(a.businessSlug, { slug: a.businessSlug, name: a.businessName })
  for (const p of places.values()) p.last = past.find((a) => a.businessSlug === p.slug)
  for (const b of followed.data ?? []) places.set(b.slug, { ...places.get(b.slug), slug: b.slug, name: b.name, logo: b.logo, followed: true })
  return {
    // "My businesses" everywhere: the followed ones only, as on Businesses (booking follows by itself). Quick book also offers
    // those booked before and no longer followed.
    mine: [...places.values()].filter((p) => p.followed),
    // Not one the customer has asked to cancel. It stays in My bookings until the owner answers.
    next: open.find((a) => a.status === 'CONFIRMED'), places: [...places.values()], isLoading: all.isLoading || followed.isLoading, failed: all.isLoadingError || followed.isLoadingError,
    retry: () => { void all.refetch(); void followed.refetch() },
  }
}

// Asked to cancel counts as still coming up until its day is over: the owner hasn't answered yet.
export const isOpen = (a: Appointment) => a.status === 'CONFIRMED' || (a.status === 'CANCELLATION_PENDING' && a.date.slice(0, 10) >= localToday())

// The first free time for a service, looked for day by day among the next open days.
const DAYS_AHEAD = 14
export const useFirstFree = (b: Business | undefined, itemId: string | undefined) => useQuery({
  queryKey: ['book-day', b?.slug, itemId, 'first'], enabled: !!b && !!itemId && !!b.openDates?.length,
  queryFn: async () => {
    for (const date of b!.openDates!.slice(0, DAYS_AHEAD)) {
      const { slots } = await get<{ slots: { start: string; available: boolean }[] }>(`/${b!.slug}/availability/full?date=${date}&itemId=${itemId}`)()
      const free = slots.find((s) => s.available)
      if (free) return { date, time: free.start }
    }
    return null
  },
})
