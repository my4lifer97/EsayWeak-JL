import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { parseISO } from 'date-fns'
import type { PresetSchedule, SchedulePreset } from '../../components/admin/PresetEditorModal'
import { cancelConflicts, confirmScheduleConflicts, type ScheduleConflict } from '../../components/admin/scheduleConflicts'
import { useConfirmDialog } from '../../components/ConfirmDialog'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { formatDay } from '../../lib/dateLocale'
import { ownHours, presetForDate } from '../../lib/effectiveSchedule'
import Icon from '../icons'
import { tr } from '../strings'
import { Field, Pop, Sheet, Toggle, toast } from '../ui'
import { useSchedule } from './data'

// What the weekly hours page (Hours.tsx) and one date in the calendar share.

type Range = { startTime: string; endTime: string }
export const wrongHours = (v: Range, breaks: Range[]) => v.endTime <= v.startTime || breaks.some((b) => b.endTime <= b.startTime)

const later = (time: string, minutes: number) => {
  const at = Math.min(Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + minutes, 1439)
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
}

// A break on one date is a blocked time with this as its reason, in the language it was made in.
export const isBreak = (reason: string | null) => ['EN', 'HE', 'AR'].some((l) => tr(l, 'calBreak') === reason)

export function HoursFields({ lang, v, onChange, breaks, onBreaks }: { lang: string; v: Range; onChange: (to: Partial<Range>) => void; breaks: Range[]; onBreaks: (to: Range[]) => void }) {
  const setBreak = (i: number, to: Partial<Range>) => onBreaks(breaks.map((b, n) => (n === i ? { ...b, ...to } : b)))
  function addBreak() {
    const lunch = v.startTime <= '12:00' && v.endTime >= '13:00' && !breaks.some((b) => b.startTime < '13:00' && b.endTime > '12:00')
    onBreaks([...breaks, { startTime: lunch ? '12:00' : v.startTime, endTime: lunch ? '13:00' : later(v.startTime, 30) }])
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr(lang, 'opensAtL')} type="time" required value={v.startTime} onChange={(e) => onChange({ startTime: e.target.value })} />
        <Field label={tr(lang, 'closesAtL')} type="time" required value={v.endTime} onChange={(e) => onChange({ endTime: e.target.value })} />
      </div>
      {breaks.map((b, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_44px] items-end gap-3">
          <Field label={tr(lang, 'breakFrom')} type="time" required value={b.startTime} onChange={(e) => setBreak(i, { startTime: e.target.value })} />
          <Field label={tr(lang, 'breakTo')} type="time" required value={b.endTime} onChange={(e) => setBreak(i, { endTime: e.target.value })} />
          <button type="button" className="a-ic mb-1" aria-label={`${tr(lang, 'remove')}: ${tr(lang, 'calBreak')}`} onClick={() => onBreaks(breaks.filter((_, n) => n !== i))}><Icon n="x" s={18} /></button>
        </div>
      ))}
      <button type="button" className="a-btn soft" onClick={addBreak}><Icon n="plus" s={18} />{tr(lang, 'breakAdd')}</button>
    </>
  )
}

// guarded: asks about the appointments a change would leave outside the hours, then saves and
// cancels them if wanted.
export function useGuardedSave(lang: string) {
  const client = useQueryClient()
  const [ask, confirmDialog] = useConfirmDialog(lang)
  const refresh = async () => { await Promise.all(['schedule', 'schedule-presets', 'preset-schedule', 'appointments'].map((k) => client.invalidateQueries({ queryKey: [k] }))) }
  async function guarded(url: string, body: object, save: () => Promise<unknown>) {
    try {
      const { data: conflicts } = await api.post<ScheduleConflict[]>(url, body)
      const choice = await confirmScheduleConflicts(ask, lang, conflicts)
      if (!choice.proceed) return false
      await save()
      const failed = choice.cancel ? await cancelConflicts(conflicts) : 0
      await refresh()
      toast(failed ? tr(lang, 'conflictsCancelFailed').replace('{count}', String(failed)) : tr(lang, 'savedT'))
      return true
    } catch (err) {
      toast(apiError(err) ?? tr(lang, 'somethingWentWrong'))
      return false
    }
  }
  return { ask, guarded, refresh, confirmDialog }
}

// The hours that apply on a date: its own, or else its weekday's, from a scheduled preset or the
// usual week. `usual` leaves the date's own ones out.
export function useDay(date: string) {
  const { data: schedule } = useSchedule()
  const { data: presets = [] } = useQuery<SchedulePreset[]>({ queryKey: ['schedule-presets'], queryFn: () => api.get('/admin/schedule/presets').then((r) => r.data) })
  const { data: change } = useQuery<PresetSchedule | null>({ queryKey: ['preset-schedule'], queryFn: () => api.get('/admin/schedule/preset-schedule').then((r) => r.data.schedule) })
  const dow = parseISO(date).getDay()
  const preset = presetForDate(date, change, presets)?.preset
  const row = (preset?.days ?? schedule?.workingHours)?.find((h) => h.dayOfWeek === dow)
  const usual = { startTime: row?.startTime || '09:00', endTime: row?.endTime || '17:00', isActive: !!row?.isActive, breaks: (preset?.breaks ?? schedule?.breaks ?? []).filter((b) => b.dayOfWeek === dow).map(({ startTime, endTime }) => ({ startTime, endTime })) }
  const own = ownHours(date, schedule?.dateHours)
  const blocks = (schedule?.blockedSlots ?? []).filter((b) => b.date.slice(0, 10) === date)
  const wholeDay = blocks.find((b) => !b.startTime)
  const now = own ?? usual
  return { schedule, usual, own, blocks, wholeDay, hours: now.isActive ? now : undefined, breaks: now.isActive ? now.breaks : [], closed: !!schedule && (!now.isActive || !!wholeDay), last: now }
}

// A free hour that was tapped: a new appointment there, or a break until the hour that is picked.
export function HourSheet({ lang, date, time, closes, onBook, onClose }: { lang: string; date: string; time: string; closes: string; onBook: () => void; onClose: () => void }) {
  const { guarded, confirmDialog } = useGuardedSave(lang)
  // By quarters for a short break, by half hours for a long one, and always the closing time.
  const steps = [15, 30, 45, ...Array.from({ length: 46 }, (_, i) => (i + 2) * 30)].map((m) => later(time, m))
  const ends = [...steps.filter((t) => t < closes), closes]
  const [until, setUntil] = useState(() => ends[Math.min(3, ends.length - 1)])
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    const hours = { startTime: time, endTime: until }
    if (await guarded('/admin/schedule/blocked/conflicts', { startDate: date, endDate: null, ...hours }, () => api.post('/admin/schedule/blocked', { date, ...hours, reason: tr(lang, 'calBreak') }))) onClose()
    else setBusy(false)
  }
  const [before, after] = tr(lang, 'breakUntil').split('{time}')
  return (
    <>
      <Sheet title={`${formatDay(parseISO(date), lang, 'long')}, ${time}`} onClose={() => { if (!busy) onClose() }}>
        <button type="button" className="a-btn lg soft" disabled={busy} onClick={onBook}><Icon n="plus" s={18} />{tr(lang, 'newAppointment')}</button>
        <div>
          <h3 className="m-0 text-[17px] font-semibold">{before}<bdi dir="ltr">{time}</bdi>{after}</h3>
          <p className="a-mu m-0 mt-1">{tr(lang, 'breakOnce')}</p>
        </div>
        <div className="a-slots">
          {ends.map((t) => <button key={t} type="button" dir="ltr" className={`a-slot ${until === t ? 'on' : ''}`} aria-pressed={until === t} disabled={busy} onClick={() => setUntil(t)}>{t}</button>)}
        </div>
        <div className="a-stick"><button type="button" className="a-btn lg" disabled={busy} onClick={() => void save()}>{busy ? tr(lang, 'saving') : <>{tr(lang, 'breakAdd')}: <bdi dir="ltr">{time} – {until}</bdi></>}</button></div>
      </Sheet>
      {confirmDialog}
    </>
  )
}

// A tapped break or blocked time. One made for this date can be taken away here; the weekly
// breaks are on the working hours page.
export type TimeInfo = { id?: string; label: string; startTime: string; endTime: string }
export function TimeInfoCard({ at, lang, date, info, onHours, onClose }: { at: Element; lang: string; date: string; info: TimeInfo; onHours: () => void; onClose: () => void }) {
  const { refresh } = useGuardedSave(lang)
  const [busy, setBusy] = useState(false)
  async function remove() {
    setBusy(true)
    try {
      await api.delete(`/admin/schedule/blocked/${info.id}`)
      await refresh()
      toast(tr(lang, 'savedT'))
      onClose()
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')); setBusy(false) }
  }
  return (
    <Pop wide at={at} label={info.label} onClose={onClose}>
      <b className="text-[19px] wrap-anywhere">{info.label}</b>
      <p className="m-0 font-semibold">{formatDay(parseISO(date), lang, 'long')}, <bdi dir="ltr">{info.startTime.slice(0, 5)} – {info.endTime.slice(0, 5)}</bdi></p>
      <p className="a-mu m-0">{tr(lang, info.id ? 'breakOnce' : 'calBreakBody')}</p>
      {info.id && <button type="button" className="a-btn lg soft a-red" disabled={busy} onClick={() => void remove()}>{tr(lang, 'remove')}</button>}
      <button type="button" className="a-btn lg soft" disabled={busy} onClick={onHours}>{tr(lang, 'calEditInSchedule')}</button>
    </Pop>
  )
}

// One date only: close it, open it, or give it other hours and breaks. The week stays as it is.
export function DateSheet({ lang, date, onClose }: { lang: string; date: string; onClose: () => void }) {
  const day = useDay(date)
  const { guarded, confirmDialog } = useGuardedSave(lang)
  const [open, setOpen] = useState(!day.closed)
  const [v, setV] = useState<Range>({ startTime: day.last.startTime, endTime: day.last.endTime })
  const [breaks, setBreaks] = useState<Range[]>(day.last.breaks)
  const [reason, setReason] = useState(day.wholeDay?.reason ?? '')
  const [busy, setBusy] = useState(false)
  const wrong = open && wrongHours(v, breaks)
  const changed = !!day.own || !!day.wholeDay

  async function save(to: { isActive: boolean; breaks: Range[] } & Range, send: () => Promise<unknown>) {
    setBusy(true)
    const dayOfWeek = parseISO(date).getDay()
    const { breaks: rest, ...hours } = to
    if (await guarded('/admin/schedule/presets/conflicts', { days: [{ ...hours, dayOfWeek }], breaks: rest.map((b) => ({ ...b, dayOfWeek })), startDate: date, endDate: date }, send)) onClose()
    else setBusy(false)
  }
  return (
    <>
      <Sheet title={formatDay(parseISO(date), lang, 'long')} onClose={() => { if (!busy) onClose() }}>
        <p className="a-mu m-0">{tr(lang, 'oneDayS')}</p>
        <div className="flex items-center gap-3 min-h-[44px]"><span className="flex-1 font-medium">{tr(lang, open ? 'dayOpen' : 'dayClosedLabel')}</span><Toggle label={tr(lang, 'dayOpen')} on={open} onChange={setOpen} /></div>
        {open ? <HoursFields lang={lang} v={v} onChange={(to) => setV({ ...v, ...to })} breaks={breaks} onBreaks={setBreaks} />
          : <Field label={tr(lang, 'closedWhy')} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />}
        {wrong && <p className="a-err m-0" role="alert">{tr(lang, 'endTimeAfterStart')}</p>}
        <button type="button" className="a-btn lg" disabled={busy || wrong}
          onClick={() => void save({ ...v, breaks, isActive: open }, () => api.put(`/admin/schedule/dates/${date}`, open ? { isOpen: true, ...v, breaks: breaks.map((b) => ({ start: b.startTime, end: b.endTime })) } : { isOpen: false, reason: reason.trim() || null }))}>{tr(lang, busy ? 'saving' : 'saveChanges')}</button>
        {changed && <button type="button" className="a-btn soft" disabled={busy} onClick={() => void save(day.usual, () => api.delete(`/admin/schedule/dates/${date}`))}>{tr(lang, 'usualAgain')} <bdi dir="ltr">{day.usual.isActive ? `${day.usual.startTime} – ${day.usual.endTime}` : ''}</bdi></button>}
      </Sheet>
      {confirmDialog}
    </>
  )
}
