import { Platform } from 'react-native'

// The phone's own "new event" window, filled in. It asks for no permission (iOS 17 and later), and nothing is saved until
// the person taps Add there. Left out on a computer, and while the package is not installed yet: the PC that runs the app
// fetches the code a while before it installs new packages.
// "legacy" on purpose: Expo Go has only that part (expo-calendar 58).
type Cal = { createEventInCalendarAsync: (e: { title: string; startDate: Date; endDate: Date; location?: string }) => Promise<unknown> }
let cal: Cal | null = null
try { if (Platform.OS !== 'web') cal = require('expo-calendar/legacy') as Cal } catch { cal = null }

export const hasPhoneCalendar = !!cal

export async function addToPhoneCalendar({ date, start, end, title, place }: { date: string; start: string; end?: string; title: string; place?: string }) {
  const at = (time: string) => new Date(`${date.slice(0, 10)}T${time}:00`)
  const from = at(start), to = end && end > start ? at(end) : new Date(+from + 30 * 60_000)
  await cal!.createEventInCalendarAsync({ title, startDate: from, endDate: to, ...(place && { location: place }) })
}
