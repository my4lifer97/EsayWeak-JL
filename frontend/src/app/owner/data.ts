import { useQuery } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { api } from '../../lib/api'
import { localToday } from '../../lib/localDate'
import type { ChatRow } from '../shared/Chat'

export type OwnerAppt = {
  id: string; date: string; startTime: string; endTime: string; status: string; notes: string | null
  customer: { id: string; name: string; familyName: string; phone: string }
  item: { id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null }
  price: number | null; photoUrl: string | null; recurringSeriesId: string | null
  pendingCancellationApproval: boolean; attendanceStatus: string | null
}
export type OwnerItem = { id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null; isBookable: boolean }
export type Settings = {
  name: string; phone: string | null; description: string | null; slug: string; logo: string | null; language: 'EN' | 'AR' | 'HE'
  whatsAppNumber: string | null; trialEndsAt: string; subscriptionStatus: string; paidUntil: string | null
  maxBookingsPerDay: number | null; maxBookingsPerWeek: number | null; waitlistEnabled: boolean; requireApprovalOnCustomerCancel: boolean
  cancelApprovalNotifyViaWhatsApp: boolean; cancelApprovalWhatsAppNumber: string | null
  cancelApprovalNotifyViaEmail: boolean; cancelApprovalEmail: string | null; ownerEmail: string
  city: string | null; addressLine: string | null; mapUrl: string | null; isListed: boolean
  // Missing until the server has them.
  instagram?: string | null; publicWhatsApp?: string | null; latitude?: number | null; longitude?: number | null
}
export type Schedule = {
  workingHours: { dayOfWeek: number; startTime: string; endTime: string; isActive: boolean }[]
  breaks: { id: string; dayOfWeek: number; startTime: string; endTime: string }[]
  blockedSlots: { id: string; date: string; startTime: string | null; endTime: string | null; reason: string | null }[]
}

const get = <T,>(url: string) => () => api.get<T>(url).then((r) => r.data)

// The keys the website's own owner pages use, so both refresh each other.
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: get<Settings>('/admin/settings') })
export const useServices = () => useQuery({ queryKey: ['services'], queryFn: get<OwnerItem[]>('/admin/items') })
export const useSchedule = () => useQuery({ queryKey: ['schedule'], queryFn: get<Schedule>('/admin/schedule') })

// Appointments between two days (yyyy-MM-dd), cancelled ones left out.
export const useRange = (from: string, to: string) => useQuery({
  queryKey: ['appointments', 'range', from, to],
  queryFn: () => api.get<OwnerAppt[]>(`/admin/appointments?startDate=${from}&endDate=${to}&take=500`)
    .then((r) => r.data.filter((a) => a.status !== 'CANCELLED').sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))),
  refetchInterval: 30_000,
})
export const useComing = () => useRange(localToday(), format(addDays(new Date(), 60), 'yyyy-MM-dd'))

type Conversation = Omit<ChatRow, 'id'> & { accountId: string }
export const useOwnerChats = (q = '') => useQuery({
  queryKey: ['app-chats', 'owner', 'list', q],
  queryFn: () => api.get<Conversation[]>('/admin/app-chats', { params: { q: q || undefined } }).then((r) => r.data.map((c): ChatRow => ({ ...c, id: c.accountId }))),
  refetchInterval: 10_000,
})

export const fullName = (c: { name: string; familyName: string }) => `${c.name} ${c.familyName}`.trim()
export const statusOf = (a: OwnerAppt) => (a.pendingCancellationApproval && a.status === 'CONFIRMED' ? 'CANCELLATION_PENDING' : a.status)
