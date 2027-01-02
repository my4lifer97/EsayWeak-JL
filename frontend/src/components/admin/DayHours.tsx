import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { parseISO } from 'date-fns'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { formatDay } from '../../lib/dateLocale'
import { ownHours, presetForDate } from '../../lib/effectiveSchedule'
import { t } from '../../lib/i18n'
import { useConfirmDialog } from '../ConfirmDialog'
import { refreshBookings, useOwnerSchedule } from './ownerData'
import type { PresetSchedule, SchedulePreset } from './PresetEditorModal'
import { cancelConflicts, confirmScheduleConflicts, type ScheduleConflict } from './scheduleConflicts'
import { toast } from './toast'
import { INPUT, LINK, Modal, PRIMARY, SECONDARY, Switch } from './ui'

// What the calendar does with one date or one hour of it, as in the phone app.

type Range = { startTime: string; endTime: string }
const later = (time: string, minutes: number) => {
  const at = Math.min(Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + minutes, 1439)
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
}
// A break on one date is a blocked time with this as its reason, in the language it was made in.
// So is the time of an appointment that was cancelled and frozen.
const isReason = (key: 'calBreak' | 'frozen', reason: string | null) => ['EN', 'HE', 'AR'].some((l) => t(l, key) === reason)
export const isBreak = (reason: string | null) => isReason('calBreak', reason)
export const isFrozen = (reason: string | null) => isReason('frozen', reason)

// Asks about the appointments a change would leave outside the hours, then saves and cancels them if wanted.
function useGuardedSave(lang: string) {
  const client = useQueryClient()
  const [ask, dialog] = useConfirmDialog(lang)
  async function guarded(url: string, body: object, save: () => Promise<unknown>) {
    try {
      const { data: conflicts } = await api.post<ScheduleConflict[]>(url, body)
      const choice = await confirmScheduleConflicts(ask, lang, conflicts)
      if (!choice.proceed) return false
      await save()
      const failed = choice.cancel ? await cancelConflicts(conflicts) : 0
      await refreshBookings(client)
      toast(failed ? t(lang, 'conflictsCancelFailed').replace('{count}', String(failed)) : t(lang, 'savedT'), failed > 0)
      return true
    } catch (err) { toast(apiError(err) ?? t(lang, 'somethingWentWrong'), true); return false }
  }
  return { guarded, dialog }
}

// A free hour that was clicked: a new appointment there, or a break until the hour that is picked.
export function HourWindow({ lang, date, time, closes, onBook, onClose }: { lang: string; date: string; time: string; closes: string; onBook: () => void; onClose: () => void }) {
  const { guarded, dialog } = useGuardedSave(lang)
  // By quarters for a short break, by half hours for a long one, and always the closing time.
  const steps = [15, 30, 45, ...Array.from({ length: 46 }, (_, i) => (i + 2) * 30)].map((m) => later(time, m))
  const ends = [...new Set([...steps.filter((x) => x < closes), closes])]
  const [until, setUntil] = useState(() => ends[Math.min(3, ends.length - 1)])
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    const hours = { startTime: time, endTime: until }
    if (await guarded('/admin/schedule/blocked/conflicts', { startDate: date, endDate: null, ...hours }, () => api.post('/admin/schedule/blocked', { date, ...hours, reason: t(lang, 'calBreak') }))) onClose()
    else setBusy(false)
  }
  return (
    <>
      <Modal title={<>{formatDay(parseISO(date), lang, 'long')}, <bdi dir="ltr">{time}</bdi></>} lang={lang} onClose={() => { if (!busy) onClose() }}>
        <button disabled={busy} onClick={onBook} className={`${PRIMARY} w-full py-2.5`}>{t(lang, 'newAppointment')}</button>
        <div className="border-t border-line mt-5 pt-4">
          <label htmlFor="break-until" className="block text-sm font-medium text-ink">☕ {t(lang, 'breakUntil').replace('{time}', time)}</label>
          <p className="text-muted text-xs mt-0.5 mb-2">{t(lang, 'breakOnce')}</p>
          <div className="flex gap-2">
            <select id="break-until" dir="ltr" disabled={busy} value={until} onChange={(e) => setUntil(e.target.value)} className={`${INPUT} py-2 text-sm`}>
              {ends.map((x) => <option key={x}>{x}</option>)}
            </select>
            <button disabled={busy} onClick={() => void save()} className={`${SECONDARY} shrink-0`}>{t(lang, busy ? 'saving' : 'breakAdd')}</button>
          </div>
        </div>
      </Modal>
      {dialog}
    </>
  )
}

// The hours that apply on a date: its own, or else its weekday's, from a scheduled preset or the
// usual week. `usual` leaves the date's own ones out.
function useDay(date: string) {
  const { data: schedule } = useOwnerSchedule()
  const { data: presets = [] } = useQuery<SchedulePreset[]>({ queryKey: ['schedule-presets'], queryFn: () => api.get('/admin/schedule/presets').then((r) => r.data) })
  const { data: change } = useQuery<PresetSchedule | null>({ queryKey: ['preset-schedule'], queryFn: () => api.get('/admin/schedule/preset-schedule').then((r) => r.data.schedule) })
  const dow = parseISO(date).getDay()
  const preset = presetForDate(date, change, presets)?.preset
  const row = (preset?.days ?? schedule?.workingHours)?.find((h) => h.dayOfWeek === dow)
  const usual = {
    startTime: row?.startTime || '09:00', endTime: row?.endTime || '17:00', isActive: !!row?.isActive,
    breaks: (preset?.breaks ?? schedule?.breaks ?? []).filter((b) => b.dayOfWeek === dow).map(({ startTime, endTime }) => ({ startTime, endTime })),
  }
  const own = ownHours(date, schedule?.dateHours)
  const wholeDay = schedule?.blockedSlots.find((b) => b.date.slice(0, 10) === date && !b.startTime)
  return { usual, own, wholeDay, now: own ?? usual }
}

// One date only: close it, open it, or give it other hours and breaks. The week stays as it is.
export function DateWindow({ lang, date, onClose }: { lang: string; date: string; onClose: () => void }) {
  const day = useDay(date)
  const { guarded, dialog } = useGuardedSave(lang)
  const [open, setOpen] = useState(day.now.isActive && !day.wholeDay)
  const [v, setV] = useState<Range>({ startTime: day.now.startTime, endTime: day.now.endTime })
  const [breaks, setBreaks] = useState<Range[]>(day.now.breaks)
  const [reason, setReason] = useState(day.wholeDay?.reason ?? '')
  const [busy, setBusy] = useState(false)
  const wrong = open && (!v.startTime || !v.endTime || v.endTime <= v.startTime || breaks.some((b) => !b.startTime || !b.endTime || b.endTime <= b.startTime))
  const setBreak = (i: number, to: Partial<Range>) => setBreaks(breaks.map((b, n) => (n === i ? { ...b, ...to } : b)))
  function addBreak() {
    const lunch = v.startTime <= '12:00' && v.endTime >= '13:00' && !breaks.some((b) => b.startTime < '13:00' && b.endTime > '12:00')
    setBreaks([...breaks, { startTime: lunch ? '12:00' : v.startTime, endTime: lunch ? '13:00' : later(v.startTime, 30) }])
  }
  async function save(to: { isActive: boolean; breaks: Range[] } & Range, send: () => Promise<unknown>) {
    setBusy(true)
    const dayOfWeek = parseISO(date).getDay()
    const hours = { startTime: to.startTime, endTime: to.endTime, isActive: to.isActive }
    if (await guarded('/admin/schedule/presets/conflicts', { days: [{ ...hours, dayOfWeek }], breaks: to.breaks.map((b) => ({ ...b, dayOfWeek })), startDate: date, endDate: date }, send)) onClose()
    else setBusy(false)
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (wrong || busy) return
    void save({ ...v, breaks, isActive: open }, () => api.put(`/admin/schedule/dates/${date}`,
      open ? { isOpen: true, ...v, breaks: breaks.map((b) => ({ start: b.startTime, end: b.endTime })) } : { isOpen: false, reason: reason.trim() || null }))
  }
  const time = (label: string, value: string, set: (x: string) => void) => (
    <label className="block flex-1 min-w-0">
      <span className="block text-sm font-medium text-ink mb-1.5">{label}</span>
      <input type="time" required value={value} onChange={(e) => set(e.target.value)} className={`${INPUT} py-2 text-sm`} />
    </label>
  )
  return (
    <>
      <Modal title={formatDay(parseISO(date), lang, 'long')} lang={lang} onClose={() => { if (!busy) onClose() }}>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-muted text-sm">{t(lang, 'oneDayS')}</p>
          <Switch label={t(lang, 'dayOpen')} on={open} disabled={busy} onChange={setOpen} />
          {open ? (
            <>
              <div className="flex gap-3">
                {time(t(lang, 'opensAtL'), v.startTime, (startTime) => setV({ ...v, startTime }))}
                {time(t(lang, 'closesAtL'), v.endTime, (endTime) => setV({ ...v, endTime }))}
              </div>
              {breaks.map((b, i) => (
                <div key={i} className="flex items-end gap-3">
                  {time(t(lang, 'breakFrom'), b.startTime, (startTime) => setBreak(i, { startTime }))}
                  {time(t(lang, 'breakTo'), b.endTime, (endTime) => setBreak(i, { endTime }))}
                  <button type="button" onClick={() => setBreaks(breaks.filter((_, n) => n !== i))} aria-label={`${t(lang, 'remove')}: ${t(lang, 'calBreak')}`} className="w-9 h-9 shrink-0 rounded-lg text-muted hover:text-red-600 hover:bg-cream">✕</button>
                </div>
              ))}
              <button type="button" onClick={addBreak} className={LINK}>+ {t(lang, 'breakAdd')}</button>
            </>
          ) : (
            <label className="block">
              <span className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'closedWhy')}</span>
              <input dir="auto" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} className={`${INPUT} py-2 text-sm`} />
            </label>
          )}
          {wrong && <p className="text-red-600 dark:text-red-400 text-sm">{t(lang, 'endTimeAfterStart')}</p>}
          <button disabled={busy || wrong} className={`${PRIMARY} w-full py-2.5`}>{t(lang, busy ? 'saving' : 'saveChanges')}</button>
          {(!!day.own || !!day.wholeDay) && (
            <button type="button" disabled={busy} className={`${SECONDARY} w-full`} onClick={() => void save(day.usual, () => api.delete(`/admin/schedule/dates/${date}`))}>
              {t(lang, 'usualAgain')} {day.usual.isActive && <bdi dir="ltr">{day.usual.startTime} – {day.usual.endTime}</bdi>}
            </button>
          )}
        </form>
      </Modal>
      {dialog}
    </>
  )
}
