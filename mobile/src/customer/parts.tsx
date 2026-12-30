import { Fragment, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { dateLocale } from '../lib/dateLocale'
import { itemName } from '../lib/i18n'
import { localToday } from '../lib/localDate'
import { Avatar, B, bdi, Grid, Icon, ltr, StatusBadge, T, toast, useColors, useGo, V } from '../kit/ui'
import { tr, type AnyKey } from '../strings'
import { dayName, dots } from '../util'
import { ItemArt } from './art'
import { isOpen, typeLabel, useTypes, type Appointment, type BusinessResult } from './data'

export const when = (date: string, time: string, lang: string) => `${dayName(date, lang)}, ${ltr(time)}`

// A booking: the day on the stub, the hour in large beside it. `foot` holds what can be done with it.
export type FootBtn = { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }
export function Ticket({ date, time, title, sub, status, off, lang, onPress, foot }: {
  date: string; time?: string; title: string; sub?: string; status?: string; off?: boolean; lang: string; onPress?: () => void; foot?: FootBtn[]
}) {
  const C = useColors()
  const d = parseISO(date.slice(0, 10)), locale = dateLocale(lang), name = dayName(date, lang)
  const near = name === tr(lang, 'today') || name === tr(lang, 'tomorrow')
  const body = (
    <>
      <V c="text-[13px] text-center items-center justify-center" ink={off ? C.muted : C.onAccent} s={{ width: 84, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 4, gap: 1, backgroundColor: off ? C.up : C.accent }}>
        <T maxFontSizeMultiplier={1.1}>{near ? name : format(d, 'EEEE', { locale })}</T><T c="text-[34px] font-bold leading-none" maxFontSizeMultiplier={1.1}>{format(d, 'd')}</T><T maxFontSizeMultiplier={1.1}>{format(d, 'MMMM', { locale })}</T>
      </V>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: 6, paddingEnd: 8, paddingStart: 14 }}>
        <V c="flex items-start gap-2"><T c="flex-1 text-[28px] font-bold leading-none tabular-nums">{ltr(time ?? '––:––')}</T>{status && <StatusBadge lang={lang} status={status} />}</V>
        <T c="mt-1.5 text-[17px] font-medium">{title}</T>
        {!!sub && <T c="a-mu">{sub}</T>}
      </View>
    </>
  )
  return (
    <View style={{ borderRadius: 22, padding: 10, backgroundColor: C.surface, boxShadow: C.lift }}>
      {onPress ? <B c="flex" onPress={onPress}>{body}</B> : <V c="flex">{body}</V>}
      {!!foot?.length && <V c="flex gap-2 pt-2.5">{foot.map((f) => <B key={f.label} disabled={f.disabled} c={`flex-1 items-center justify-center text-[15px] font-semibold text-center ${f.danger ? 'a-red' : 'a-ac'}`} s={{ minHeight: 46, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: C.up, opacity: f.disabled ? 0.5 : 1 }} onPress={f.onPress}>{f.label}</B>)}</V>}
    </View>
  )
}

export function BookingTicket({ appt, lang, foot }: { appt: Appointment; lang: string; foot?: FootBtn[] }) {
  const go = useGo()
  return <Ticket date={appt.date} time={appt.startTime} title={appt.businessName} sub={itemName(appt.item, lang)} status={appt.status} off={!isOpen(appt)} lang={lang} onPress={() => go(`/account/bookings/${appt.id}`)} foot={foot} />
}

export function useFollow() {
  const queryClient = useQueryClient(), go = useGo()
  const { isAuthenticated, language: lang } = useCustomerAuth()
  const [busy, setBusy] = useState(false)
  async function toggle(slug: string, following: boolean) {
    if (!isAuthenticated) { go(`/login?next=${encodeURIComponent(`/${slug}`)}`); return }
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

export function HeartBtn({ on, busy, lang, onPress, flat }: { on: boolean; busy: boolean; lang: string; onPress: () => void; flat?: boolean }) {
  return <B c={`a-ic ${flat ? '' : 'round'} ${on ? 'a-ac' : ''}`} aria-pressed={on} label={tr(lang, on ? 'unfollow' : 'follow')} disabled={busy} onPress={onPress}><Icon n="heart" s={21} fill={on} /></B>
}

const Rating = ({ b }: { b: BusinessResult }) => <V c="flex items-center gap-1 text-sm"><Icon n="star" s={15} c="a-star" /><T c="font-semibold">{b.ratingAverage.toFixed(1)}</T><T c="text-muted">{ltr(`(${b.ratingCount})`)}</T></V>
const Far = ({ far }: { far: string }) => <V c="flex items-center gap-1 text-sm font-semibold a-ac"><Icon n="pin" s={15} /><T>{bdi(far)}</T></V>

// A business in a two-column grid. Its own logo is its picture.
export function BusinessTile({ b, n, lang, far }: { b: BusinessResult; n: number; lang: string; far?: string }) {
  const go = useGo(), C = useColors()
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  return (
    <View style={{ borderRadius: 22, backgroundColor: C.surface, boxShadow: C.lift, flex: 1 }}>
      <B onPress={() => go(`/${b.slug}`)}>
        <View style={{ height: 124, alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden' }}><ItemArt type={b.businessTypeKey} n={n} mark={76} aside /><V c="a-ring" s={{ boxShadow: 'none' }}><Avatar name={b.name} url={b.logo} s={64} /></V></View>
        <V c="p-3.5">
          <T c="text-[16px] leading-tight font-semibold">{b.name}</T>
          <T c="a-mu mt-1">{dots(typeLabel(types, b.businessTypeKey, lang), b.city)}</T>
          {far && <V c="mt-1"><Far far={far} /></V>}
          {b.description && !far && <T auto c="a-mu truncate">{b.description}</T>}
          <V c="flex flex-wrap items-center gap-1 mt-1.5 text-sm min-h-[20px]">
            {b.ratingCount > 0 && <Rating b={b} />}
            {b.followerCount > 0 && <T c="text-muted">{b.followerCount} {tr(lang, b.followerCount === 1 ? 'follower1' : 'followerCountSuffix')}</T>}
          </V>
        </V>
      </B>
      <View style={{ position: 'absolute', top: 8, end: 8 }}><HeartBtn on={b.isFollowed} busy={busy} lang={lang} onPress={() => void toggle(b.slug, b.isFollowed)} /></View>
    </View>
  )
}

// A business in a list: every row the same height and order, so the eye runs down the names.
function BusinessLine({ b, lang, far, first }: { b: BusinessResult; lang: string; far?: string; first: boolean }) {
  const go = useGo()
  const { data: types } = useTypes()
  const { toggle, busy } = useFollow()
  return (
    <V c={`flex items-center gap-1 pe-2 ${first ? '' : 'a-hr'}`}>
      <B c="flex-1 flex items-center" s={{ minHeight: 80, gap: 14, paddingVertical: 12, paddingStart: 14, paddingEnd: 4 }} onPress={() => go(`/${b.slug}`)}>
        <Avatar name={b.name} url={b.logo} s={54} />
        <V c="flex-1">
          <T c="text-[17px] leading-tight font-semibold">{bdi(b.name)}</T>
          <T c="a-mu truncate">{dots(typeLabel(types, b.businessTypeKey, lang), b.city)}</T>
          {(far || b.ratingCount > 0) && <V c="flex items-center gap-3 mt-0.5">{far && <Far far={far} />}{b.ratingCount > 0 && <Rating b={b} />}</V>}
        </V>
      </B>
      <HeartBtn flat on={b.isFollowed} busy={busy} lang={lang} onPress={() => void toggle(b.slug, b.isFollowed)} />
    </V>
  )
}
export const BusinessLines = ({ rows, lang }: { rows: { b: BusinessResult; far?: string }[]; lang: string }) =>
  <V c="a-lines">{rows.map(({ b, far }, i) => <BusinessLine key={b.slug} b={b} far={far} lang={lang} first={i === 0} />)}</V>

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
    <View>
      <V c="flex items-center">
        <T c="flex-1 text-[17px] font-semibold">{months}</T>
        <B c="a-ic" label={tr(lang, 'sooner')} disabled={page === 0} s={{ opacity: page === 0 ? 0.35 : 1 }} onPress={() => setPage(page - 1)}><Icon n="back" s={20} flip /></B>
        <B c="a-ic -me-3" label={tr(lang, 'later')} disabled={page === last} s={{ opacity: page === last ? 0.35 : 1 }} onPress={() => setPage(page + 1)}><Icon n="next" s={20} flip /></B>
      </V>
      <Grid n={7} gap={0}>
        {days.slice(0, 7).map((d) => <T key={`w${d.getDay()}`} c="text-[13px] text-muted text-center pt-2 pb-1">{format(d, lang === 'EN' ? 'EEEEEE' : 'EEEEE', { locale })}</T>)}
        {days.map((d) => {
          const iso = format(d, 'yyyy-MM-dd'), away = differenceInCalendarDays(d, today), no = away < 0 || away >= DAYS || !open(iso, d.getDay())
          return (
            <B key={iso} c={`a-day ${no ? 'no' : ''}`} s={{ maxHeight: 54, alignSelf: 'center', width: '100%', maxWidth: 54 }} on={value === iso} label={format(d, 'EEEE d MMMM', { locale })} disabled={no} onPress={() => onPick(iso)}>
              <T c="text-[16px] font-semibold leading-tight" maxFontSizeMultiplier={1.1}>{format(d, 'd')}</T>{d.getDate() === 1 && <T c="text-[11px] leading-none" maxFontSizeMultiplier={1}>{format(d, 'MMM', { locale })}</T>}
            </B>
          )
        })}
      </Grid>
    </View>
  )
}

const PARTS: [AnyKey, string][] = [['morning', '12:00'], ['afternoon', '17:00'], ['evening', '99']]
// Times in rows of morning, afternoon and evening.
export function Times<S extends { start: string }>({ slots, lang, children }: { slots: S[]; lang: string; children: (slot: S) => ReactNode }) {
  return (
    <View>
      {PARTS.map(([key, until], i) => {
        const some = slots.filter((s) => s.start < until && (i === 0 || s.start >= PARTS[i - 1][1]))
        return some.length > 0 && <V key={key} c="py-1.5"><T c="px-0.5 pb-2 text-sm font-semibold text-muted">{tr(lang, key)}</T><Grid n={4}>{some.map((s) => <Fragment key={s.start}>{children(s)}</Fragment>)}</Grid></V>
      })}
    </View>
  )
}
