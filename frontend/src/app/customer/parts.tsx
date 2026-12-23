import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { addDays, format } from 'date-fns'
import { customerApi } from '../../lib/customerApi'
import { apiError } from '../../lib/apiError'
import { dateLocale } from '../../lib/dateLocale'
import { itemName } from '../../lib/i18n'
import { useCustomerAuth } from '../../lib/customerAuth'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, Cover, StatusBadge, toast } from '../ui'
import { dayName } from '../util'
import { typeLabel, useTypes, type Appointment, type BusinessResult } from './data'

export function When({ date, time, lang, className = 'text-xl font-semibold' }: { date: string; time: string; lang: string; className?: string }) {
  return <div className={className}>{dayName(date, lang)}, <bdi dir="ltr">{time}</bdi></div>
}

export function BookingHead({ appt, lang, badge = true }: { appt: Appointment; lang: string; badge?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <Avatar name={appt.businessName} s={48} />
      <span className="flex-1 min-w-0">
        <span className="block text-[17px] font-medium wrap-anywhere">{appt.businessName}</span>
        <span className="block a-mu wrap-anywhere">{itemName(appt.item, lang)}</span>
      </span>
      {badge && <StatusBadge lang={lang} status={appt.status} />}
    </span>
  )
}

export function BookingCard({ appt, lang }: { appt: Appointment; lang: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" className="a-card" onClick={() => navigate(`/account/bookings/${appt.id}`)}>
      <BookingHead appt={appt} lang={lang} />
      <When date={appt.date} time={appt.startTime} lang={lang} className="text-xl font-semibold mt-3" />
    </button>
  )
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
      className="w-11 h-11 rounded-full flex items-center justify-center" style={{ background: '#121110', color: '#ff9a62' }}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20C5 15.500 3.500 12 3.500 9a4.300 4.300 0 0 1 8.500-1.200A4.300 4.300 0 0 1 20.500 9c0 3-1.500 6.500-8.500 11z" />
      </svg>
    </button>
  )
}

export function BusinessCard({ b, lang }: { b: BusinessResult; lang: string }) {
  const navigate = useNavigate()
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  return (
    <div className="relative">
      <button type="button" className="a-card overflow-hidden" style={{ padding: 0 }} onClick={() => navigate(`/${b.slug}`)}>
        <Cover type={b.businessTypeKey} name={b.name} h={112} />
        <span className="flex items-center gap-3 p-4">
          <Avatar name={b.name} url={b.logo} s={44} />
          <span className="flex-1 min-w-0">
            <span className="block text-lg font-semibold wrap-anywhere">{b.name}</span>
            <span className="block a-mu">{[typeLabel(types, b.businessTypeKey, lang), b.city, b.followerCount ? `${b.followerCount} ${tr(lang, 'followerCountSuffix')}` : ''].filter(Boolean).join(' · ')}</span>
            {b.description && <span className="block a-mu truncate a-line" dir="auto">{b.description}</span>}
          </span>
          {b.ratingCount > 0 && <span className="flex items-center gap-1 font-medium"><span className="a-ac flex"><Icon n="star" s={16} /></span>{b.ratingAverage.toFixed(1)}<span className="a-mu font-normal">({b.ratingCount})</span></span>}
        </span>
      </button>
      <span className="absolute top-3 end-3"><HeartBtn on={b.isFollowed} busy={busy} lang={lang} onClick={() => void toggle(b.slug, b.isFollowed)} /></span>
    </div>
  )
}

// A row of days to pick from; closed ones are greyed out.
export function DayStrip({ days, value, onPick, lang, open, marks }: {
  days: number; value?: string; onPick: (iso: string) => void; lang: string; open?: (iso: string, weekday: number) => boolean; marks?: Set<string>
}) {
  const locale = dateLocale(lang)
  return (
    <div className={`a-days ${days > 7 ? 'long' : ''}`}>
      {Array.from({ length: days }, (_, i) => addDays(new Date(), i)).map((d, i) => {
        const iso = format(d, 'yyyy-MM-dd')
        return (
          <button key={iso} type="button" className={`a-day ${value === iso ? 'on' : ''}`} aria-pressed={value === iso} aria-label={format(d, 'EEEE d MMMM', { locale })}
            disabled={open && !open(iso, d.getDay())} onClick={() => onPick(iso)}>
            <span>{format(d, lang === 'EN' ? 'EEE' : 'EEEEEE', { locale })}</span><b>{format(d, 'd')}</b>
            {days > 7 && (i === 0 || d.getDate() === 1) && <span className="text-[11px] -mt-0.5">{format(d, 'MMM', { locale })}</span>}
            {marks?.has(iso) && <i />}
          </button>
        )
      })}
    </div>
  )
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="a-card flex flex-col gap-2 items-start">
      <span className="text-lg font-semibold">{title}</span>
      {sub && <span className="a-mu">{sub}</span>}
      {action && <span className="mt-2">{action}</span>}
    </div>
  )
}
