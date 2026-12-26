import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { addDays, format, parseISO } from 'date-fns'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import type { PresetSchedule, SchedulePreset } from '../../components/admin/PresetEditorModal'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { dateLocale, formatDay } from '../../lib/dateLocale'
import { presetForDate } from '../../lib/effectiveSchedule'
import { itemName } from '../../lib/i18n'
import { localToday } from '../../lib/localDate'
import Icon from '../icons'
import { tr } from '../strings'
import { Head, LoadFailed, Loading, Sheet } from '../ui'
import { fullName, useRange, useSchedule, type OwnerAppt } from './data'

// Tall enough for a half-hour booking to be a full-size button.
const HOUR = 96
const min = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5)
const iso = (d: Date) => format(d, 'yyyy-MM-dd')
// Nothing can be booked in a half hour that is already over, as on the website.
function isOver(day: string, m: number) {
  const now = new Date()
  return day < localToday() || (day === localToday() && m <= now.getHours() * 60 + now.getMinutes())
}
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const colour = (a: OwnerAppt) => a.status === 'COMPLETED' ? 'var(--cal-done)' : a.pendingCancellationApproval ? 'var(--cal-ask)' : a.recurringSeriesId ? 'var(--cal-rec)' : 'var(--cal)'
const LEGEND = [['var(--cal)', 'calLegendAppointment'], ['var(--cal-rec)', 'calLegendRecurring'], ['var(--cal-ask)', 'calLegendCancelRequest'], ['var(--cal-done)', 'calLegendCompleted']] as const

// Two bookings at once (an owner can book over a taken time) stand side by side.
function lanes(list: OwnerAppt[]) {
  const ends: number[] = []
  const lane = new Map<string, number>()
  for (const a of list) {
    let i = ends.findIndex((e) => e <= min(a.startTime))
    if (i < 0) i = ends.length
    ends[i] = min(a.endTime); lane.set(a.id, i)
  }
  return { lane, count: Math.max(1, ends.length) }
}

export default function Calendar() {
  const { language: lang } = useAuth()
  const navigate = useNavigate()
  const [date, setDate] = useState(localToday())
  const [adding, setAdding] = useState<{ time?: string } | null>(null)
  const [info, setInfo] = useState<{ blocked: boolean; startTime: string | null; endTime: string | null; reason: string | null } | null>(null)
  const day = parseISO(date)
  const week = addDays(day, -day.getDay())
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const range = useRange(iso(week), iso(days[6]))
  const { data: schedule } = useSchedule()
  const { data: presets = [] } = useQuery<SchedulePreset[]>({ queryKey: ['schedule-presets'], queryFn: () => api.get('/admin/schedule/presets').then((r) => r.data) })
  const { data: change } = useQuery<PresetSchedule | null>({ queryKey: ['preset-schedule'], queryFn: () => api.get('/admin/schedule/preset-schedule').then((r) => r.data.schedule) })
  const all = range.data ?? []
  const todays = all.filter((a) => a.date.slice(0, 10) === date)

  // The hours that really apply that day: a scheduled preset wins over the weekly ones.
  const preset = presetForDate(date, change, presets)?.preset
  const hours = (preset?.days ?? schedule?.workingHours)?.find((h) => h.dayOfWeek === day.getDay() && h.isActive)
  const breaks = hours ? (preset?.breaks ?? schedule?.breaks ?? []).filter((b) => b.dayOfWeek === day.getDay()) : []
  const blocks = (schedule?.blockedSlots ?? []).filter((b) => b.date.slice(0, 10) === date)
  const wholeDay = blocks.find((b) => !b.startTime)
  const from = Math.floor(Math.min(hours ? min(hours.startTime) : 9 * 60, ...todays.map((a) => min(a.startTime))) / 60)
  const to = Math.ceil(Math.max(hours ? min(hours.endTime) : 17 * 60, ...todays.map((a) => min(a.endTime))) / 60)
  const y = (t: string) => ((min(t) - from * 60) / 60) * HOUR
  const { lane, count } = lanes(todays)
  const closed = !!schedule && (!hours || !!wholeDay)

  return (
    <div className="a-screen tabbed">
      <Head lang={lang} big title={tr(lang, 'tCal')} right={
        <>
          <button type="button" className="a-btn soft" style={{ minHeight: 44 }} onClick={() => setDate(localToday())}>{tr(lang, 'today')}</button>
          <button type="button" className="a-ic accent" aria-label={tr(lang, 'newAppointment')} onClick={() => setAdding({})}><Icon n="plus" /></button>
        </>} />
      <div className="a-body">
        <div className="flex items-center">
          <button type="button" className="a-btn link" aria-label={tr(lang, 'prevWeek')} onClick={() => setDate(iso(addDays(day, -7)))}><Icon n="back" s={18} flip /></button>
          <span className="flex-1 text-center text-[15px] font-medium">{format(day, 'LLLL yyyy', { locale: dateLocale(lang) })}</span>
          <button type="button" className="a-btn link" aria-label={tr(lang, 'nextWeek')} onClick={() => setDate(iso(addDays(day, 7)))}><Icon n="next" s={18} flip /></button>
        </div>
        <div className="a-week">
          {days.map((d) => (
            <button key={iso(d)} type="button" className={`a-day ${iso(d) === date ? 'on' : ''}`} aria-pressed={iso(d) === date} aria-label={formatDay(d, lang, 'long')} onClick={() => setDate(iso(d))}>
              <span>{format(d, lang === 'EN' ? 'EEE' : 'EEEEEE', { locale: dateLocale(lang) })}</span><b>{format(d, 'd')}</b>{all.some((a) => a.date.slice(0, 10) === iso(d)) && <i />}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted">
          {LEGEND.map(([c, k]) => <span key={k} className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />{tr(lang, k)}</span>)}
        </div>
        {closed && <button type="button" className="a-card" onClick={() => navigate('/admin/schedule')}><b className="font-semibold">{tr(lang, wholeDay ? 'calBlocked' : 'calClosedTitle')}</b><span className="block a-mu mt-1">{wholeDay ? wholeDay.reason : tr(lang, 'calClosedBody')}</span></button>}
        {range.isLoading ? <Loading lang={lang} /> : range.isError && !range.data ? <LoadFailed lang={lang} onRetry={() => void range.refetch()} /> : (!closed || todays.length > 0) && (
          <div className="relative" style={{ height: (to - from) * HOUR + 16 }}>
            {Array.from({ length: to - from + 1 }, (_, i) => (
              <div key={i} className="absolute inset-x-0 flex" style={{ top: i * HOUR }}>
                <bdi dir="ltr" className="w-[42px] a-mu text-[13px]">{String(from + i).padStart(2, '0')}:00</bdi>
                {i < to - from && (
                  <span className="flex-1 border-t border-line flex flex-col" style={{ height: HOUR }}>
                    {[0, 30].map((m) => { const at = (from + i) * 60 + m; return <button key={m} type="button" tabIndex={-1} aria-hidden="true" className="flex-1" disabled={isOver(date, at + 30)} onClick={() => setAdding({ time: hhmm(at) })} /> })}
                  </span>
                )}
              </div>
            ))}
            {[...breaks.map((b) => ({ ...b, blocked: false, reason: null, label: tr(lang, 'calBreak') })), ...blocks.filter((b) => b.startTime).map((b) => ({ blocked: true, reason: b.reason, startTime: b.startTime!, endTime: b.endTime!, label: b.reason || tr(lang, 'calBlocked') }))].map((b, i) => (
              <button key={i} type="button" onClick={() => setInfo(b)} className="absolute end-0 rounded-[14px] px-2 flex items-center gap-2 text-start text-sm text-muted overflow-hidden" style={{ insetInlineStart: 44, top: y(b.startTime) + 2, height: Math.max(24, y(b.endTime) - y(b.startTime) - 4), background: 'var(--up)' }}><bdi dir="ltr">{b.startTime.slice(0, 5)}</bdi>{b.label}</button>
            ))}
            {todays.map((a) => {
              const height = Math.max(34, y(a.endTime) - y(a.startTime) - 4)
              const ask = a.pendingCancellationApproval && a.status === 'CONFIRMED'
              return (
                <button key={a.id} type="button" onClick={() => navigate(`/admin/appointments/${a.id}`)} className="absolute rounded-[14px] px-3 text-start text-sm overflow-hidden flex items-center gap-2"
                  style={{ top: y(a.startTime) + 2, height, insetInlineStart: `calc(44px + (100% - 44px) * ${(lane.get(a.id) ?? 0) / count})`, width: `calc((100% - 44px) / ${count} - 3px)`, background: colour(a), color: ask ? '#1c1304' : '#fff' }}>
                  <bdi dir="ltr" className="font-semibold">{a.startTime}</bdi><span className="font-semibold truncate max-w-[60%]">{fullName(a.customer)}</span><span className="truncate opacity-90 flex-1">{itemName(a.item, lang)}</span>
                  {a.recurringSeriesId && <Icon n="repeat" s={15} />}
                </button>
              )
            })}
          </div>
        )}
      </div>
      {info && (
        <Sheet title={tr(lang, info.blocked ? 'calBlocked' : 'calBreak')} onClose={() => setInfo(null)}>
          <p className="m-0 font-semibold">{formatDay(day, lang, 'long')}, <bdi dir="ltr">{info.startTime?.slice(0, 5)} – {info.endTime?.slice(0, 5)}</bdi></p>
          {info.reason && <p className="m-0 wrap-anywhere">{tr(lang, 'calReason')}: {info.reason}</p>}
          <p className="a-mu m-0">{tr(lang, info.blocked ? 'calBlockedBody' : 'calBreakBody')}</p>
          <button type="button" className="a-btn lg soft" onClick={() => navigate('/admin/schedule')}>{tr(lang, 'calEditInSchedule')}</button>
        </Sheet>
      )}
      {adding && <NewAppointmentModal lang={lang} defaultDate={date} defaultTime={adding.time} onClose={() => setAdding(null)} />}
    </div>
  )
}
