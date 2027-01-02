import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { format, addDays, parseISO } from 'date-fns'
import { ar, he, enUS } from 'date-fns/locale'
import { api } from '../../lib/api'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { t, itemName } from '../../lib/i18n'
import { ownHours, presetForDate, type DateHours } from '../../lib/effectiveSchedule'
import type { PresetSchedule, SchedulePreset } from './PresetEditorModal'
import AppointmentDetailsModal from './AppointmentDetailsModal'
import { DateWindow, HourWindow, isBreak, isFrozen } from './DayHours'
import { fullName, type Appointment } from './ownerData'
import { toast } from './toast'
import { apiError } from '../../lib/apiError'
import { formatDay } from '../../lib/dateLocale'

type WorkingHour = { dayOfWeek: number; startTime: string; endTime: string; isActive: boolean }
type Break = { id: string; dayOfWeek: number; startTime: string; endTime: string }
type BlockedSlot = { id: string; date: string; startTime: string | null; endTime: string | null; reason: string | null }
type Schedule = { workingHours: WorkingHour[]; breaks: Break[]; blockedSlots: BlockedSlot[]; dateHours?: DateHours[] }

// What the owner clicked on when it isn't an appointment -- drives the info popup.
type ScheduleSelection =
  | { kind: 'closed'; date: Date }
  | { kind: 'break'; date: Date; startTime: string; endTime: string }
  | { kind: 'blocked'; slot: BlockedSlot; rangeStart: Date; rangeEnd: Date }

// Diagonal stripes mark time customers can't book (closed / blocked), so it reads as
// "unavailable" at a glance and never gets mistaken for a solid appointment block.
const hatch = (rgba: string) => ({
  backgroundImage: `repeating-linear-gradient(135deg, ${rgba} 0 6px, transparent 6px 12px)`,
})
const CLOSED_STYLE = { className: 'bg-stone-400/15 text-muted', style: hatch('rgba(120,113,108,0.18)') }
const BLOCKED_STYLE = { className: 'bg-rose-500/10 border border-rose-400/60 text-rose-700 dark:text-rose-300', style: hatch('rgba(244,63,94,0.14)') }
const BREAK_CLASS = 'bg-teal/15 border border-teal/50 text-teal'

// A blocked range is stored as one BlockedSlot per day, so rebuild the range the clicked day
// belongs to: consecutive days sharing the same times and reason.
function blockedRange(slot: BlockedSlot, all: BlockedSlot[]) {
  const key = (b: BlockedSlot) => `${b.startTime}|${b.endTime}|${b.reason ?? ''}`
  const dates = new Set(all.filter((b) => key(b) === key(slot)).map((b) => b.date.slice(0, 10)))
  let start = parseISO(slot.date.slice(0, 10))
  let end = start
  while (dates.has(format(addDays(start, -1), 'yyyy-MM-dd'))) start = addDays(start, -1)
  while (dates.has(format(addDays(end, 1), 'yyyy-MM-dd'))) end = addDays(end, 1)
  return { rangeStart: start, rangeEnd: end }
}

const STATUS_COLORS: Record<string, string> = {
  CONFIRMED: 'bg-cal',
  COMPLETED: 'bg-cal-done',
  CANCELLED: 'bg-gray-700',
}

// Whether the minute `m` of the day `dayStr` ("yyyy-MM-dd") has already gone by (browser clock).
function isPast(dayStr: string, m: number) {
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return dayStr < today || (dayStr === today && m <= now.getHours() * 60 + now.getMinutes())
}

function timeToMinutes(t: string) {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export default function WeeklyCalendar({
  appointments, weekStart, weekOffset, onWeekChange, lang, onSlotClick,
}: {
  appointments: Appointment[]; weekStart: string; weekOffset: number
  onWeekChange: (offset: number) => void; lang: string
  // Clicking an empty spot on the board (like Outlook) -- date is yyyy-MM-dd, time HH:mm.
  onSlotClick?: (date: string, time: string) => void
}) {
  const [selected, setSelected] = useState<Appointment | null>(null)
  const [scheduleSel, setScheduleSel] = useState<ScheduleSelection | null>(null)
  const [hour, setHour] = useState<{ date: string; time: string; closes: string } | null>(null)
  // The date whose own hours are being changed.
  const [ownDate, setOwnDate] = useState<string | null>(null)
  // The line that shows where the clock stands.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])

  // Same query key as the Schedule page, so its data is shared and refetched on every visit.
  const { data: schedule } = useQuery<Schedule>({
    queryKey: ['schedule'],
    queryFn: () => api.get('/admin/schedule').then((r) => r.data),
  })

  // Same query keys as the Schedule page -- lets each column use the hours of whatever preset
  // actually applies on that date (a scheduled range), not just the live weekly template.
  const { data: presets = [] } = useQuery<SchedulePreset[]>({
    queryKey: ['schedule-presets'],
    queryFn: () => api.get('/admin/schedule/presets').then((r) => r.data),
  })
  const { data: scheduledChange } = useQuery<PresetSchedule | null>({
    queryKey: ['preset-schedule'],
    queryFn: () => api.get('/admin/schedule/preset-schedule').then((r) => r.data.schedule),
  })

  const weekStartDate = parseISO(weekStart)
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStartDate, i))
  const dateLocale = lang === 'AR' ? ar : lang === 'HE' ? he : enUS
  // 07:00-21:00 by default, widened to whole hours to fit this week's opening hours and
  // appointments -- a 06:00 or 22:00 booking used to be clipped off the board entirely.
  let earliest = 7 * 60
  let latest = 21 * 60
  for (const day of days) {
    const { hours, closed } = dayInfo(day)
    if (hours && !closed) {
      earliest = Math.min(earliest, timeToMinutes(hours.startTime))
      latest = Math.max(latest, timeToMinutes(hours.endTime))
    }
  }
  for (const a of appointments) {
    earliest = Math.min(earliest, timeToMinutes(a.startTime))
    latest = Math.max(latest, timeToMinutes(a.endTime) || 24 * 60)
  }
  const startMinute = Math.floor(earliest / 60) * 60
  const endMinute = Math.min(Math.ceil(latest / 60) * 60, 24 * 60)
  const totalMinutes = endMinute - startMinute
  const nowMinute = now.getHours() * 60 + now.getMinutes()
  const HOURS = Array.from({ length: totalMinutes / 60 }, (_, i) => i + startMinute / 60)
  // Half-hour cells, matching the 30-minute slots the booking modal offers.
  const HALF_HOURS = Array.from({ length: totalMinutes / 30 }, (_, i) => startMinute + i * 30)
  const minutesToTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

  // Clamps a time range to the visible window; null if it falls entirely outside.
  function span(start: string, end: string) {
    const s = Math.max(timeToMinutes(start), startMinute)
    const e = Math.min(timeToMinutes(end), endMinute)
    return e <= s ? null : { top: (s - startMinute) * 1.2, height: (e - s) * 1.2 }
  }

  function dayInfo(day: Date) {
    const dayStr = format(day, 'yyyy-MM-dd')
    const own = ownHours(dayStr, schedule?.dateHours)
    const match = own ? null : presetForDate(dayStr, scheduledChange, presets)
    const hours = own ?? (match
      ? match.preset.days.find((h) => h.dayOfWeek === day.getDay())
      : schedule?.workingHours.find((h) => h.dayOfWeek === day.getDay()))
    // Only call a day closed once the schedule has loaded and has hours configured --
    // otherwise every column would flash grey while the request is in flight.
    const closed = !!schedule && schedule.workingHours.length > 0 && (!hours || !hours.isActive)
    const blockedToday = schedule?.blockedSlots.filter((b) => b.date.slice(0, 10) === dayStr) ?? []
    const fullDayBlock = blockedToday.find((b) => !b.startTime)
    const partialBlocks = blockedToday.filter((b) => b.startTime && b.endTime)
    const breaks: Break[] = own ? own.breaks.map((b, i) => ({ ...b, id: `${dayStr}-${i}`, dayOfWeek: day.getDay() })) : match
      ? match.preset.breaks.filter((b) => b.dayOfWeek === day.getDay()).map((b, i) => ({ ...b, id: `${match.preset.id}-${i}` }))
      : schedule?.breaks.filter((b) => b.dayOfWeek === day.getDay()) ?? []
    // Name of the scheduled preset covering this date (not the Default it reverts to afterward).
    const presetName = match?.inRange ? match.preset.name : null
    return { dayStr, hours, closed, fullDayBlock, partialBlocks, breaks, presetName }
  }

  function selectBlocked(slot: BlockedSlot) {
    setScheduleSel({ kind: 'blocked', slot, ...blockedRange(slot, schedule?.blockedSlots ?? []) })
  }

  // A free time was clicked. Inside the opening hours it can also become a break, up to whatever
  // comes next that day.
  function pickSlot(day: Date, time: string) {
    const { dayStr, hours, breaks, partialBlocks } = dayInfo(day)
    const next = [hours?.endTime, ...breaks.map((b) => b.startTime), ...partialBlocks.map((b) => b.startTime!),
      ...appointments.filter((a) => a.date.slice(0, 10) === dayStr && a.status === 'CONFIRMED').map((a) => a.startTime)]
      .filter((x): x is string => !!x && x > time).sort()[0]
    if (!hours || time < hours.startTime || time >= hours.endTime || !next) onSlotClick?.(dayStr, time)
    else setHour({ date: dayStr, time, closes: next })
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => onWeekChange(weekOffset - 1)}
          className="text-muted hover:text-ink px-3 py-1.5 rounded-lg hover:bg-cream transition-colors">
          {t(lang, 'previous')}
        </button>
        <span className="text-ink font-medium">
          {format(weekStartDate, 'MMM d', { locale: dateLocale })} – {format(addDays(weekStartDate, 6), 'MMM d, yyyy', { locale: dateLocale })}
        </span>
        <button onClick={() => onWeekChange(weekOffset + 1)}
          className="text-muted hover:text-ink px-3 py-1.5 rounded-lg hover:bg-cream transition-colors">
          {t(lang, 'next')}
        </button>
      </div>

      {/* Below md, 8 squished columns are unreadable, so the grid gets a fixed min-width and
          scrolls horizontally within its own box instead of shrinking illegibly -- avoids
          forcing the owner to rotate the phone to landscape just to read the board. */}
      {/* Forced ltr: the hour-labels column is first in DOM/grid-track order, and a CSS grid
          places its first track at the inline-start edge -- in an rtl document that's the
          right side, pushing the time axis to the right instead of the left. Locking this
          subtree to ltr keeps track 1 (hours) pinned left regardless of app language; the
          Hebrew/Arabic day names inside still render correctly since per-character bidi
          shaping is independent of the container's `dir`. It's on the scroll box itself, not
          just the grid: an rtl scroll box opens scrolled to its inline-start (right) edge,
          i.e. on Saturday instead of Sunday on a phone. */}
      <div className="bg-surface rounded-2xl border border-line overflow-x-auto" dir="ltr">
        <div className="min-w-[640px]">
          <div className="grid grid-cols-8 border-b border-line">
            <div className="p-3" />
            {days.map((d) => {
              const { dayStr, closed, fullDayBlock, presetName } = dayInfo(d)
              const off = closed || !!fullDayBlock
              return (
                <button key={d.toISOString()} type="button" disabled={dayStr < format(now, 'yyyy-MM-dd') || !schedule} onClick={() => setOwnDate(dayStr)} title={t(lang, 'dayEdit')}
                  className={`p-3 text-center border-s border-line enabled:hover:bg-cream transition-colors ${off ? 'bg-stone-400/10' : ''}`}>
                  <div className="text-xs text-muted uppercase">{format(d, 'EEE', { locale: dateLocale })}</div>
                  <div className={`text-lg font-semibold mt-0.5 ${
                    format(d, 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd') ? 'text-coral-dark' : off ? 'text-muted' : 'text-ink'
                  }`}>{format(d, 'd')}</div>
                  {fullDayBlock ? (
                    <div className="text-[10px] font-medium text-rose-600 dark:text-rose-400 truncate">{t(lang, 'calBlocked')}</div>
                  ) : closed ? (
                    <div className="text-[10px] font-medium text-muted truncate">{t(lang, 'dayClosedLabel')}</div>
                  ) : null}
                  {presetName && (
                    <div className="mt-1 inline-block max-w-full text-[10px] font-medium bg-coral-tint text-coral-dark px-1.5 py-0.5 rounded truncate" title={presetName}>
                      {presetName}
                    </div>
                  )}
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-8 relative" style={{ height: `${totalMinutes * 1.2}px` }}>
            <div className="relative border-e border-line">
              {HOURS.map((h) => (
                <div key={h} className="text-xs text-muted text-end pe-2 absolute w-full"
                  style={{ top: `${(h * 60 - startMinute) * 1.2}px` }}>
                  {String(h).padStart(2, '0')}:00
                </div>
              ))}
            </div>
            {days.map((day) => {
              const { dayStr, hours, closed, fullDayBlock, partialBlocks, breaks } = dayInfo(day)
              const dayAppts = appointments.filter((a) => a.date.slice(0, 10) === dayStr)
              const open = hours && !closed && !fullDayBlock
              const beforeOpen = open ? span('00:00', hours.startTime) : null
              const afterClose = open ? span(hours.endTime, '23:59') : null
              return (
                <div key={dayStr} className="relative border-s border-line">
                  {HOURS.map((h) => (
                    <div key={h} className="absolute w-full border-t border-line/60"
                      style={{ top: `${(h * 60 - startMinute) * 1.2}px`, height: `${60 * 1.2}px` }} />
                  ))}
                  {/* Empty time cells open the new-appointment modal at that time. They sit under
                      the schedule layers and appointments, which keep their own click popups. */}
                  {/* Not cells already over: nothing can be booked in the past (QA run 6). */}
                  {onSlotClick && !closed && !fullDayBlock && HALF_HOURS.filter((m) => !isPast(dayStr, m + 30)).map((m) => (
                    <button key={m} type="button" onClick={() => pickSlot(day, minutesToTime(m))}
                      aria-label={`${t(lang, 'newAppointment')} ${minutesToTime(m)}`}
                      className="group absolute inset-x-0 hover:bg-coral/10 transition-colors text-start px-1.5"
                      style={{ top: `${(m - startMinute) * 1.2}px`, height: `${30 * 1.2}px` }}>
                      <span className="hidden group-hover:inline text-[11px] font-medium text-coral-dark">+ {minutesToTime(m)}</span>
                    </button>
                  ))}
                  {/* Schedule layers sit under the appointments (z-10), so an appointment booked
                      before a day got closed/blocked is still visible and clickable. */}
                  {beforeOpen && <div className="absolute inset-x-0 bg-stone-400/10 pointer-events-none" style={beforeOpen} title={t(lang, 'calOutsideHours')} />}
                  {afterClose && <div className="absolute inset-x-0 bg-stone-400/10 pointer-events-none" style={afterClose} title={t(lang, 'calOutsideHours')} />}
                  {fullDayBlock ? (
                    <button onClick={() => selectBlocked(fullDayBlock)}
                      className={`absolute inset-0.5 rounded-md p-1.5 text-start hover:opacity-80 transition-opacity ${BLOCKED_STYLE.className}`}
                      style={BLOCKED_STYLE.style}>
                      <div className="text-xs font-semibold truncate">⛔ {t(lang, 'calBlocked')}</div>
                      {fullDayBlock.reason && <div className="text-[11px] truncate">{fullDayBlock.reason}</div>}
                    </button>
                  ) : closed ? (
                    <button onClick={() => setScheduleSel({ kind: 'closed', date: day })}
                      className={`absolute inset-0.5 rounded-md p-1.5 text-start hover:opacity-80 transition-opacity ${CLOSED_STYLE.className}`}
                      style={CLOSED_STYLE.style}>
                      <div className="text-xs font-semibold truncate">🔒 {t(lang, 'dayClosedLabel')}</div>
                    </button>
                  ) : (
                    <>
                      {breaks.map((br) => {
                        const pos = span(br.startTime, br.endTime)
                        return pos && (
                          <button key={br.id} onClick={() => setScheduleSel({ kind: 'break', date: day, startTime: br.startTime, endTime: br.endTime })}
                            className={`absolute inset-x-0.5 rounded-md px-1.5 py-0.5 text-start overflow-hidden hover:opacity-80 transition-opacity ${BREAK_CLASS}`}
                            style={{ top: pos.top, height: Math.max(pos.height, 20) }}>
                            <div className="text-xs font-medium truncate">☕ {t(lang, 'calBreak')}</div>
                          </button>
                        )
                      })}
                      {partialBlocks.map((b) => {
                        const pos = span(b.startTime!, b.endTime!)
                        return pos && (
                          <button key={b.id} onClick={() => selectBlocked(b)}
                            className={`absolute inset-x-0.5 rounded-md px-1.5 py-0.5 text-start overflow-hidden hover:opacity-80 transition-opacity ${isBreak(b.reason) ? BREAK_CLASS : BLOCKED_STYLE.className}`}
                            style={{ ...(isBreak(b.reason) ? {} : BLOCKED_STYLE.style), top: pos.top, height: Math.max(pos.height, 20) }}>
                            <div className="text-xs font-medium truncate">
                              {isBreak(b.reason) ? `☕ ${t(lang, 'calBreak')}` : isFrozen(b.reason) ? `❄️ ${t(lang, 'frozen')}` : `⛔ ${b.reason || t(lang, 'calBlocked')}`}
                            </div>
                          </button>
                        )
                      })}
                    </>
                  )}
                  {dayStr === format(now, 'yyyy-MM-dd') && nowMinute >= startMinute && nowMinute < endMinute && (
                    <div className="absolute inset-x-0 z-20 h-0.5 bg-red-500 pointer-events-none" style={{ top: (nowMinute - startMinute) * 1.2 }}>
                      <span className="absolute -top-[3px] -start-1 w-2 h-2 rounded-full bg-red-500" />
                    </div>
                  )}
                  {dayAppts.map((appt) => {
                    const top = (timeToMinutes(appt.startTime) - startMinute) * 1.2
                    const height = (timeToMinutes(appt.endTime) - timeToMinutes(appt.startTime)) * 1.2
                    // A pending cancellation-approval request takes priority over both the
                    // recurring and normal status colors -- it needs the owner's attention
                    // above anything else on the board. Recurring appointments get their own color
                    // (instead of the default confirmed blue) so they stand out as "reserved every
                    // week" at a glance -- completed/cancelled still show their own status color.
                    const color = appt.pendingCancellationApproval
                      ? 'bg-cal-ask'
                      : appt.recurringSeriesId && appt.status === 'CONFIRMED'
                      ? 'bg-cal-rec'
                      : STATUS_COLORS[appt.status] ?? 'bg-cal'
                    return (
                      // Its own direction: the board is always left to right, and cut a Hebrew name at its start.
                      <button key={appt.id} onClick={() => setSelected(appt)} dir={lang === 'EN' ? 'ltr' : 'rtl'}
                        title={appt.pendingCancellationApproval ? t(lang, 'cancellationRequestedBadge') : appt.recurringSeriesId ? t(lang, 'partOfSeries') : undefined}
                        className={`absolute inset-x-0.5 z-10 rounded-md px-1.5 py-1 text-start overflow-hidden ${appt.pendingCancellationApproval ? 'text-[#172027]' : 'text-white'} ${color} hover:opacity-80 transition-opacity`}
                        style={{ top, height: Math.max(height, 24) }}>
                        {/* One line, not two — a short appointment's block (min 24px) only has
                            room for a single text-xs line; a second stacked line gets silently
                            clipped by overflow-hidden, hiding the service name entirely. */}
                        <div className="text-xs font-medium truncate">
                          {appt.pendingCancellationApproval ? '⚠️ ' : appt.recurringSeriesId && '🔁 '}<bdi>{fullName(appt.customer)}</bdi> · {itemName(appt.item, lang)}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2 mt-3 text-xs text-muted">
        <LegendSwatch className="bg-cal" label={t(lang, 'calLegendAppointment')} />
        <LegendSwatch className="bg-cal-rec" label={t(lang, 'calLegendRecurring')} />
        <LegendSwatch className="bg-cal-ask" label={t(lang, 'calLegendCancelRequest')} />
        <LegendSwatch className="bg-cal-done" label={t(lang, 'calLegendCompleted')} />
        <LegendSwatch className={BREAK_CLASS} label={t(lang, 'calBreak')} />
        <LegendSwatch className={BLOCKED_STYLE.className} style={BLOCKED_STYLE.style} label={t(lang, 'calBlocked')} />
        <LegendSwatch className={CLOSED_STYLE.className} style={CLOSED_STYLE.style} label={t(lang, 'dayClosedLabel')} />
      </div>

      {scheduleSel && (
        <ScheduleInfoModal sel={scheduleSel} lang={lang} onClose={() => setScheduleSel(null)} />
      )}

      {selected && <AppointmentDetailsModal key={selected.id} id={selected.id} initial={selected} lang={lang} onClose={() => setSelected(null)} />}
      {hour && (
        <HourWindow lang={lang} {...hour} onClose={() => setHour(null)}
          onBook={() => { setHour(null); onSlotClick?.(hour.date, hour.time) }} />
      )}
      {ownDate && <DateWindow lang={lang} date={ownDate} onClose={() => setOwnDate(null)} />}
    </div>
  )
}

function LegendSwatch({ className, style, label }: { className: string; style?: CSSProperties; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block w-3.5 h-3.5 rounded ${className}`} style={style} />
      {label}
    </span>
  )
}

function ScheduleInfoModal({ sel, lang, onClose }: {
  sel: ScheduleSelection; lang: string; onClose: () => void
}) {
  const fmt = (d: Date) => formatDay(d, lang, 'long')
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const slot = sel.kind === 'blocked' ? sel.slot : null
  const own = slot && isBreak(slot.reason) ? 'break' : slot && isFrozen(slot.reason) ? 'frozen' : null
  const oneDay = sel.kind === 'blocked' && sel.rangeStart.getTime() === sel.rangeEnd.getTime()
  async function remove() {
    setBusy(true)
    try {
      await api.delete(`/admin/schedule/blocked/${slot!.id}`)
      await client.invalidateQueries({ queryKey: ['schedule'] })
      toast(t(lang, 'savedT'))
      onClose()
    } catch (err) { toast(apiError(err) ?? t(lang, 'somethingWentWrong'), true); setBusy(false) }
  }
  const view = sel.kind === 'closed'
    ? { icon: '🔒', title: t(lang, 'calClosedTitle'), accent: 'text-muted', body: t(lang, 'calClosedBody') }
    : own === 'frozen' ? { icon: '❄️', title: t(lang, 'frozen'), accent: 'text-rose-600 dark:text-rose-400', body: t(lang, 'frozenBody') }
    : own === 'break' ? { icon: '☕', title: t(lang, 'calBreak'), accent: 'text-teal', body: t(lang, 'breakOnce') }
    : sel.kind === 'break'
    ? { icon: '☕', title: t(lang, 'calBreak'), accent: 'text-teal', body: t(lang, 'calBreakBody') }
    : { icon: '⛔', title: t(lang, 'calBlocked'), accent: 'text-rose-600 dark:text-rose-400', body: t(lang, 'calBlockedBody') }

  return (
    <div onClick={onClose} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div onClick={(e) => e.stopPropagation()} className="bg-surface rounded-2xl p-6 w-full max-w-sm border border-line">
        <div className="relative mb-4">
          <div className="text-center px-11">
            <h2 className={`font-semibold text-lg ${view.accent}`}>{view.icon} {view.title}</h2>
          </div>
          <button onClick={onClose}
            className="absolute top-1/2 -translate-y-1/2 end-0 w-11 h-11 flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-cream text-2xl leading-none transition-colors"
            aria-label={t(lang, 'close')}>✕</button>
        </div>
        <div className="space-y-2 text-sm mb-4">
          {sel.kind === 'blocked' ? (
            <>
              <Row label={t(lang, 'date')} value={sel.rangeStart.getTime() === sel.rangeEnd.getTime()
                ? fmt(sel.rangeStart)
                : `${fmt(sel.rangeStart)} ${t(lang, 'throughDate')} ${fmt(sel.rangeEnd)}`} />
              <Row label={t(lang, 'time')} value={sel.slot.startTime ? `${sel.slot.startTime} – ${sel.slot.endTime}` : t(lang, 'fullDay')} />
              {sel.slot.reason && !own && <Row label={t(lang, 'calReason')} value={sel.slot.reason} />}
            </>
          ) : (
            <>
              <Row label={t(lang, 'date')} value={fmt(sel.date)} />
              {sel.kind === 'break' && <Row label={t(lang, 'time')} value={`${sel.startTime} – ${sel.endTime}`} />}
            </>
          )}
        </div>
        <p className="text-muted text-sm mb-6">{view.body}</p>
        {/* A date range is taken off on the schedule page, where each of its days is listed. */}
        {oneDay && (
          <button disabled={busy} onClick={() => void remove()}
            className="w-full mb-2 border border-line text-red-600 hover:bg-cream disabled:opacity-50 text-sm font-medium py-2 rounded-lg transition-colors">{t(lang, 'remove')}</button>
        )}
        <Link to="/admin/schedule"
          className="block w-full text-center border border-line text-ink hover:bg-cream text-sm font-medium py-2 rounded-lg transition-colors">
          {t(lang, 'calEditInSchedule')}
        </Link>
      </div>
    </div>
  )
}

function Row({ label, value, valueClass = 'text-ink' }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{label}</span>
      <span className={valueClass}><bdi>{value}</bdi></span>
    </div>
  )
}
