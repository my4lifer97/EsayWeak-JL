import { useQuery } from '@tanstack/react-query'
import type { Appointment } from '../../components/customer/AppointmentCard'
import { customerApi } from '../../lib/customerApi'
import type { ChatRow } from '../shared/Chat'

export type { Appointment }
export type Photo = { id: string; url: string }
export type Item = {
  id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null
  photoMode: 'None' | 'OwnerGallery' | 'CustomerUpload' | 'Both'; isBookable: boolean; galleryPhotos: Photo[]
}
export type Business = {
  slug: string; name: string; description: string | null; logo: string | null; items: Item[]
  activeDays: number[]; openDates?: string[]; isFollowed: boolean; waitlistEnabled: boolean
  city: string | null; addressLine: string | null; mapUrl: string | null; ratingCount: number; ratingAverage: number
  openingHours?: { date: string; startTime: string | null; endTime: string | null }[]
  acceptsBookings?: boolean; businessTypeKey?: string | null; followerCount?: number
}
export type BusinessResult = {
  slug: string; description: string | null; followerCount: number; name: string; logo: string | null; isFollowed: boolean
  businessTypeKey: string | null; city: string | null; ratingAverage: number; ratingCount: number
}
export type BusinessType = { id: string; key: string; displayNameEn: string; displayNameAr: string; displayNameHe: string }

const get = <T,>(url: string) => () => customerApi.get<T>(url).then((r) => r.data)

export const useBusiness = (slug: string, enabled = true) => useQuery({ enabled, queryKey: ['business', slug], queryFn: get<Business>(`/${slug}/info`) })
export const useBookings = (filter: 'upcoming' | 'past' | 'all') =>
  useQuery({ queryKey: ['my-bookings', filter], queryFn: get<Appointment[]>(`/customer/appointments?filter=${filter}`) })
export const useFollowed = () => useQuery({ queryKey: ['followed-businesses'], queryFn: get<BusinessResult[]>('/businesses/followed') })
export const useTypes = () => useQuery({ queryKey: ['business-types'], queryFn: get<BusinessType[]>('/business-types'), staleTime: 3_600_000 })

type Conversation = Omit<ChatRow, 'id' | 'name'> & { businessSlug: string; businessName: string }
export const useChats = () => useQuery({
  queryKey: ['app-chats', 'customer', 'list'],
  queryFn: () => customerApi.get<Conversation[]>('/customer/chats')
    .then((r) => r.data.map((c): ChatRow => ({ ...c, id: c.businessSlug, name: c.businessName }))),
  refetchInterval: 10_000,
})

export function typeLabel(types: BusinessType[] | undefined, key: string | null | undefined, lang: string) {
  const type = types?.find((x) => x.key === key)
  return type && (lang === 'AR' ? type.displayNameAr : lang === 'HE' ? type.displayNameHe : type.displayNameEn)
}

// Asked to cancel counts as still coming up: the owner hasn't answered yet.
export const isOpen = (a: Appointment) => a.status === 'CONFIRMED' || a.status === 'CANCELLATION_PENDING'
