import { addDays, format, parseISO } from 'date-fns'
import { dateLocale, formatDay } from './lib/dateLocale'
import { localToday } from './lib/localDate'
import { tr } from './strings'

// Where the website lives: what the app shares, and its own links inside a chat.
export const SITE_URL = 'https://torlink.esayweek.co.il'

// Facts on one line with dots between. Each keeps its own direction, so a Hebrew city can't pull the
// number after it to the wrong side in English, nor an English name in Hebrew.
// A part made by dots() stays as it is: isolated twice, it would lose its right-to-left order.
export const dots = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).map((p) => (p!.startsWith('\u2068') ? p : `\u2068${p}\u2069`)).join(' · ')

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

// The choices for the latest time to cancel, in hours before the appointment.
export const CUTS = [1, 2, 3, 6, 12, 24, 48] as const
export function cutText(hours: number, lang: string) {
  const own = CUTS.find((h) => h === hours)
  return own ? tr(lang, `cut${own}`) : tr(lang, 'cutN').replace('{n}', String(hours))
}

export type Side = 'customer' | 'owner'

// Which side of the app this phone used last, so it opens there again.
export function rememberSide(side: Side | null) {
  if (side) localStorage.setItem('appSide', side)
  else localStorage.removeItem('appSide')
}
export const lastSide = () => localStorage.getItem('appSide') as Side | null

const OWN_HOSTS = ['torlink.esayweek.co.il', 'www.esayweek.co.il', 'esayweek.co.il']

// A message cut into plain text and web links, in order.
export function splitLinks(text: string): { text: string; url?: string }[] {
  const parts: { text: string; url?: string }[] = []
  let at = 0
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = m[0].replace(/[.,!?;:)\]،؛؟]+$/, '')
    try { new URL(url) } catch { continue }
    if (m.index > at) parts.push({ text: text.slice(at, m.index) })
    parts.push({ text: url, url })
    at = m.index + url.length
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}

// The screen of the app for one of the website's own addresses, or null for any other site.
export function appPath(url: string): string | null {
  const u = new URL(url)
  return u.protocol === 'https:' && OWN_HOSTS.includes(u.host) ? u.pathname + u.search + u.hash : null
}
