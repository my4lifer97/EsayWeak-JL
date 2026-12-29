import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { customerApi } from '../../lib/customerApi'
import { apiError } from '../../lib/apiError'
import { dateLocale } from '../../lib/dateLocale'
import { localToday } from '../../lib/localDate'
import { itemName } from '../../lib/i18n'
import { useCustomerAuth } from '../../lib/customerAuth'
import Icon, { type IconName } from '../icons'
import { tr, type AppKey } from '../strings'
import { Avatar, StatusBadge, toast } from '../ui'
import { dayName, dots } from '../util'
import { ItemArt } from './Storefront'
import { isOpen, typeLabel, useTypes, type Appointment, type BusinessResult } from './data'

export function When({ date, time, lang, className = 'text-xl font-semibold' }: { date: string; time: string; lang: string; className?: string }) {
  return <div className={className}>{dayName(date, lang)}, <bdi dir="ltr">{time}</bdi></div>
}

// A booking: the day on the stub, the hour in large beside it. `foot` holds what can be done with it.
export function Ticket({ date, time, title, sub, status, off, lang, onClick, foot }: {
  date: string; time?: string; title: ReactNode; sub?: ReactNode; status?: string; off?: boolean; lang: string; onClick?: () => void; foot?: ReactNode
}) {
  const d = parseISO(date.slice(0, 10)), locale = dateLocale(lang), name = dayName(date, lang)
  const near = name === tr(lang, 'today') || name === tr(lang, 'tomorrow')
  const body = (
    <>
      <span className="stub">{near ? name : format(d, 'EEEE', { locale })}<b>{format(d, 'd')}</b>{format(d, 'MMMM', { locale })}</span>
      <span className="main">
        <span className="flex items-start gap-2"><bdi dir="ltr" className="hour flex-1 text-start">{time ?? '––:––'}</bdi>{status && <StatusBadge lang={lang} status={status} />}</span>
        <span className="block mt-1.5 text-[17px] font-medium wrap-anywhere">{title}</span>
        {sub && <span className="block a-mu wrap-anywhere">{sub}</span>}
      </span>
    </>
  )
  return (
    <div className={`a-ticket ${off ? 'off' : ''}`}>
      {onClick ? <button type="button" className="in" onClick={onClick}>{body}</button> : <div className="in">{body}</div>}
      {foot && <div className="foot">{foot}</div>}
    </div>
  )
}

export function BookingTicket({ appt, lang, foot }: { appt: Appointment; lang: string; foot?: ReactNode }) {
  const navigate = useNavigate()
  return <Ticket date={appt.date} time={appt.startTime} title={appt.businessName} sub={itemName(appt.item, lang)} status={appt.status} off={!isOpen(appt)} lang={lang}
    onClick={() => navigate(`/account/bookings/${appt.id}`)} foot={foot} />
}

export function useFollow() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { isAuthenticated, language: lang } = useCustomerAuth()
  const [busy, setBusy] = useState(false)
  async function toggle(slug: string, following: boolean) {
    if (!isAuthenticated) { navigate(`/login?next=${encodeURIComponent(`/${slug}`)}`); return }
    setBusy(true)
    try {
      if (following) await customerApi.delete(`/businesses/${slug}/follow`)
      else await customerApi.post(`/businesses/${slug}/follow`)
    } catch (err) {
      toast(apiError(err) ?? tr(lang, 'somethingWentWrong'))
    } finally {
      setBusy(false)
      for (const key of ['business', 'business-search', 'followed-businesses']) void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }
  return { toggle, busy }
}

export function HeartBtn({ on, busy, lang, onClick }: { on: boolean; busy: boolean; lang: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} aria-label={tr(lang, on ? 'unfollow' : 'follow')} disabled={busy} onClick={onClick}
      className={`a-ic round ${on ? 'a-ac' : ''}`}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20C5 15.500 3.500 12 3.500 9a4.300 4.300 0 0 1 8.500-1.200A4.300 4.300 0 0 1 20.500 9c0 3-1.500 6.500-8.500 11z" />
      </svg>
    </button>
  )
}

// A business in a two-column grid. Its own logo is its picture.
export function BusinessTile({ b, n, lang, far }: { b: BusinessResult; n: number; lang: string; far?: string }) {
  const navigate = useNavigate()
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  return (
    <div className="a-tile">
      <button type="button" onClick={() => navigate(`/${b.slug}`)}>
        <span className="pic"><ItemArt type={b.businessTypeKey} n={n} mark={76} /><span className="a-ring"><Avatar name={b.name} url={b.logo} s={64} /></span></span>
        <span className="block p-3.5">
          <span className="block text-[16px] leading-tight font-semibold wrap-anywhere">{b.name}</span>
          <span className="block a-mu mt-1">{dots(typeLabel(types, b.businessTypeKey, lang), b.city)}</span>
          {far && <span className="flex items-center gap-1 mt-1 text-sm font-semibold a-ac"><Icon n="pin" s={15} /><bdi>{far}</bdi></span>}
          {b.description && !far && <span className="block a-mu truncate a-line" dir="auto">{b.description}</span>}
          <span className="flex items-center gap-1 mt-1.5 text-sm min-h-[20px]">
            {b.ratingCount > 0 && <><Icon n="star" s={15} className="a-star" /><b className="font-semibold">{b.ratingAverage.toFixed(1)}</b><span className="text-muted">({b.ratingCount})</span></>}
            {b.followerCount > 0 && <span className="text-muted">{b.followerCount} {tr(lang, b.followerCount === 1 ? 'follower1' : 'followerCountSuffix')}</span>}
          </span>
        </span>
      </button>
      <HeartBtn on={b.isFollowed} busy={busy} lang={lang} onClick={() => void toggle(b.slug, b.isFollowed)} />
    </div>
  )
}

// A business in a list: every row the same height and order, so the eye runs down the names.
export function BusinessLine({ b, lang, far }: { b: BusinessResult; lang: string; far?: string }) {
  const navigate = useNavigate()
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  return (
    <li>
      <button type="button" className="go" onClick={() => navigate(`/${b.slug}`)}>
        <Avatar name={b.name} url={b.logo} s={54} />
        <span className="flex-1 min-w-0">
          <b><bdi>{b.name}</bdi></b>
          <span className="block a-mu truncate">{dots(typeLabel(types, b.businessTypeKey, lang), b.city)}</span>
          {(far || b.ratingCount > 0) && (
            <span className="flex items-center gap-3 mt-0.5 text-sm">
              {far && <span className="flex items-center gap-1 font-semibold a-ac"><Icon n="pin" s={15} /><bdi>{far}</bdi></span>}
              {b.ratingCount > 0 && <span className="flex items-center gap-1"><Icon n="star" s={15} className="a-star" /><b className="font-semibold">{b.ratingAverage.toFixed(1)}</b><span className="text-muted">({b.ratingCount})</span></span>}
            </span>
          )}
        </span>
      </button>
      <HeartBtn on={b.isFollowed} busy={busy} lang={lang} onClick={() => void toggle(b.slug, b.isFollowed)} />
    </li>
  )
}

const DAYS = 60 // as far ahead as can be booked
const SHOWN = 21

// Days to pick from, three weeks at a time and starting with this week, so it never opens on a
// month that is already over. Closed days are greyed out.
export function DayPick({ value, onPick, lang, open }: { value: string; onPick: (iso: string) => void; lang: string; open: (iso: string, weekday: number) => boolean }) {
  const locale = dateLocale(lang)
  const today = parseISO(localToday()), start = addDays(today, -today.getDay())
  const last = Math.floor((today.getDay() + DAYS - 1) / SHOWN)
  const [page, setPage] = useState(() => (value ? Math.min(last, Math.max(0, Math.floor(differenceInCalendarDays(parseISO(value), start) / SHOWN))) : 0))
  const days = Array.from({ length: SHOWN }, (_, i) => addDays(start, page * SHOWN + i))
  const months = [...new Set([days[0], days[SHOWN - 1]].map((d) => format(d, 'LLLL', { locale })))].join(' – ')
  return (
    <div>
      <div className="flex items-center">
        <span className="flex-1 text-[17px] font-semibold">{months}</span>
        <button type="button" className="a-ic" aria-label={tr(lang, 'sooner')} disabled={page === 0} style={{ opacity: page === 0 ? 0.35 : 1 }} onClick={() => setPage(page - 1)}><Icon n="back" s={20} flip /></button>
        <button type="button" className="a-ic -me-3" aria-label={tr(lang, 'later')} disabled={page === last} style={{ opacity: page === last ? 0.35 : 1 }} onClick={() => setPage(page + 1)}><Icon n="next" s={20} flip /></button>
      </div>
      <div className="a-weeks">
        {days.slice(0, 7).map((d) => <span key={d.getDay()} aria-hidden="true">{format(d, lang === 'EN' ? 'EEEEEE' : 'EEEEE', { locale })}</span>)}
        {days.map((d) => {
          const iso = format(d, 'yyyy-MM-dd'), away = differenceInCalendarDays(d, today)
          return (
            <button key={iso} type="button" className={`a-day ${value === iso ? 'on' : ''}`} aria-pressed={value === iso} aria-label={format(d, 'EEEE d MMMM', { locale })}
              disabled={away < 0 || away >= DAYS || !open(iso, d.getDay())} onClick={() => onPick(iso)}>
              <b>{format(d, 'd')}</b>{d.getDate() === 1 && <span>{format(d, 'MMM', { locale })}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const PARTS: [AppKey, string][] = [['morning', '12:00'], ['afternoon', '17:00'], ['evening', '99']]

// Times in rows of morning, afternoon and evening.
export function Times<T extends { start: string }>({ slots, lang, children }: { slots: T[]; lang: string; children: (slot: T) => ReactNode }) {
  return (
    <div>
      {PARTS.map(([key, until], i) => {
        const some = slots.filter((s) => s.start < until && (i === 0 || s.start >= PARTS[i - 1][1]))
        return some.length > 0 && <div key={key} className="a-part"><span>{tr(lang, key)}</span><div className="a-slots">{some.map(children)}</div></div>
      })}
    </div>
  )
}

// Nothing to show: a round sign, why, and what can be done about it.
export function Nothing({ icon, title, sub, action }: { icon: IconName; title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="a-none">
      <span className="sign"><Icon n={icon} s={38} /></span>
      <span className="text-[19px] font-semibold">{title}</span>
      {sub && <span className="a-mu">{sub}</span>}
      {action && <span className="mt-3">{action}</span>}
    </div>
  )
}
