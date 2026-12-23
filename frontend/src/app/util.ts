import { addDays, format, parseISO } from 'date-fns'
import { dateLocale, formatDay } from '../lib/dateLocale'
import { localToday } from '../lib/localDate'
import { tr } from './strings'

export const isRtl = (lang: string) => lang === 'AR' || lang === 'HE'

// "Today" / "Tomorrow", else "Wed, Oct 28". The time is added by the screens inside <bdi dir="ltr">.
export function dayName(iso: string, lang: string) {
  const day = iso.slice(0, 10)
  const today = localToday()
  if (day === today) return tr(lang, 'today')
  if (day === format(addDays(parseISO(today), 1), 'yyyy-MM-dd')) return tr(lang, 'tomorrow')
  return formatDay(parseISO(day), lang, 'short')
}

// Chat list and bubble time: the hour today, "Yesterday", else the date. Server times are UTC.
export function messageTime(iso: string, lang: string) {
  const d = new Date(iso)
  const day = format(d, 'yyyy-MM-dd')
  if (day === localToday()) return format(d, 'HH:mm')
  if (day === format(addDays(new Date(), -1), 'yyyy-MM-dd')) return tr(lang, 'yesterday')
  return format(d, 'd MMM', { locale: dateLocale(lang) })
}

// "Good morning" by the phone's clock.
export function greeting(lang: string) {
  const h = new Date().getHours()
  return tr(lang, h >= 5 && h < 12 ? 'gm' : h >= 12 && h < 17 ? 'ga' : 'ge')
}

export type Side = 'customer' | 'owner'

// Which side of the app this phone used last, so it opens there again.
export function rememberSide(side: Side | null) {
  if (side) localStorage.setItem('appSide', side)
  else localStorage.removeItem('appSide')
}
export const lastSide = () => localStorage.getItem('appSide') as Side | null
