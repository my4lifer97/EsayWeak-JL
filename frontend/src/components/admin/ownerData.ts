import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import type { DateHours } from '../../lib/effectiveSchedule'
import { formatDay } from '../../lib/dateLocale'
import { t } from '../../lib/i18n'
import { localToday } from '../../lib/localDate'
import type { Post } from '../customer/BusinessPosts'
import { toast } from './toast'

// What the owner pages read from the server, under the keys they all share, so a change made on one
// page shows on the others.

export type Appointment = {
  id: string; date: string; startTime: string; endTime: string
  status: string; notes: string | null
  customer: { id: string; name: string; familyName: string; phone: string }
  item: { id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null }
  price: number | null
  photoUrl: string | null
  recurringSeriesId: string | null
  pendingCancellationApproval: boolean
  attendanceStatus: string | null
  // The owner's mark that the customer never came, and their private notes about the customer.
  noShow?: boolean; ownerNotes?: string | null
}

export type OwnerSettings = {
  name: string; slug: string; phone: string | null; logo: string | null; coverPhoto?: string | null; description: string | null
  whatsAppNumber: string | null; waitlistEnabled: boolean; chatbotInquiryEnabled: boolean
  city: string | null; addressLine: string | null; mapUrl: string | null; latitude?: number | null; longitude?: number | null
  instagram?: string | null; publicWhatsApp?: string | null; postComments?: boolean
}

export type OwnerCustomer = {
  id: string; name: string; familyName: string; phone: string; visits: number; lastVisit: string | null; nextVisit: string | null
  accountId?: string | null; blocked?: boolean; noShows?: number; ownerNotes?: string | null
}
export type Follower = { accountId: string; name: string; customerId: string | null; blocked: boolean }
export type OwnerPost = Post & { pinned?: boolean; commentCount?: number; likeCount?: number; commentsOpen?: boolean }
export type OwnerService = { id: string; nameEn: string; nameAr: string; nameHe: string; isBookable: boolean; isActive: boolean; durationMinutes: number | null }
export type WeekHours = { dayOfWeek: number; startTime: string; endTime: string; isActive: boolean }
export type Schedule = {
  workingHours: WeekHours[]
  breaks: { id: string; dayOfWeek: number; startTime: string; endTime: string }[]
  blockedSlots: { id: string; date: string; startTime: string | null; endTime: string | null; reason: string | null }[]
  dateHours?: DateHours[]
}

const get = <T,>(url: string) => () => api.get<T>(url).then((r) => r.data)
export const useOwnerSettings = () => useQuery({ queryKey: ['settings'], queryFn: get<OwnerSettings>('/admin/settings') })
export const useOwnerServices = () => useQuery({ queryKey: ['services'], queryFn: get<OwnerService[]>('/admin/items') })
export const useOwnerSchedule = () => useQuery({ queryKey: ['schedule'], queryFn: get<Schedule>('/admin/schedule') })
export const useOwnerCustomers = () => useQuery({ queryKey: ['owner-customers'], queryFn: get<OwnerCustomer[]>('/admin/customers') })
export const useFollowers = () => useQuery({ queryKey: ['followers'], queryFn: get<Follower[]>('/admin/followers') })
export const useOwnPosts = () => useQuery({ queryKey: ['own-posts'], queryFn: get<OwnerPost[]>('/admin/posts') })

// What is booked from today on, soonest first, without the cancelled ones.
export function useComing() {
  const from = localToday(), to = format(addDays(new Date(), 60), 'yyyy-MM-dd')
  return useQuery({
    queryKey: ['appointments', 'coming', from, to],
    queryFn: () => api.get<Appointment[]>(`/admin/appointments?startDate=${from}&endDate=${to}&take=500`)
      .then((r) => r.data.filter((a) => a.status !== 'CANCELLED').sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))),
    refetchInterval: 15_000,
  })
}

export const UNREAD_KEY = ['app-chats', 'unread']
export const useUnread = () => useQuery({
  queryKey: UNREAD_KEY,
  queryFn: () => api.get<{ count: number; notices?: number }>('/admin/app-chats/unread-count').then((r) => r.data),
  refetchInterval: 10_000,
})

// After a booking was made, moved, cancelled or marked.
export function refreshBookings(client: QueryClient) {
  return Promise.all(['dashboard', 'appointments', 'owner-customers', 'notifications', 'month', 'schedule'].map((key) => client.invalidateQueries({ queryKey: [key] })))
}

export const fullName = (c: { name: string; familyName?: string | null }) => `${c.name} ${c.familyName ?? ''}`.trim()
export const siteUrl = (slug = '') => `${window.location.origin}/${slug}`

// "Today", "Tomorrow", "Yesterday" or the date.
export function dayName(iso: string, lang: string) {
  const day = iso.slice(0, 10)
  const at = (n: number) => format(addDays(new Date(), n), 'yyyy-MM-dd')
  if (day === localToday()) return t(lang, 'today')
  if (day === at(1)) return t(lang, 'tomorrow')
  if (day === at(-1)) return t(lang, 'yesterday')
  return formatDay(new Date(`${day}T00:00:00`), lang, day.slice(0, 4) === localToday().slice(0, 4) ? 'short' : 'shortYear')
}

// Changes only the given settings. True when it was saved.
export function useSaveSettings(lang: string) {
  const client = useQueryClient()
  return async (changes: Partial<OwnerSettings>) => {
    try {
      await api.patch('/admin/settings', changes)
      client.setQueryData<OwnerSettings>(['settings'], (s) => s && { ...s, ...changes })
      await client.invalidateQueries({ queryKey: ['settings'] })
      toast(t(lang, 'savedT'))
      return true
    } catch (err) { toast(apiError(err) ?? t(lang, 'failedToSave'), true); return false }
  }
}

// Closes the business to a customer, or opens it again. No question first: one click undoes it.
export function useBlock(lang: string) {
  const client = useQueryClient()
  return async (accountId: string, blocked: boolean) => {
    try {
      await api.post(`/admin/app-chats/${accountId}/block`, { blocked })
      toast(t(lang, blocked ? 'blockedNow' : 'unblockedNow'))
    } catch (err) { toast(apiError(err) ?? t(lang, 'somethingWentWrong'), true) }
    await Promise.all(['app-chat', 'app-chats', 'owner-customers', 'followers', 'post-comments'].map((key) => client.invalidateQueries({ queryKey: [key] })))
  }
}

export async function copyText(text: string, lang: string) {
  try { await navigator.clipboard.writeText(text); toast(t(lang, 'copied')) } catch { toast(text) }
}

// The phone's own share window where there is one, otherwise the link is copied.
export async function share(url: string, title: string, lang: string) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ url, title }) } catch { /* closed without sharing */ }
  } else await copyText(url, lang)
}
