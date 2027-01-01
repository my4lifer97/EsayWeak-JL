import { useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { parseISO } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { formatDay } from '../lib/dateLocale'
import { ownHours, presetForDate } from '../lib/effectiveSchedule'
import { B, Err, Field, Form, Grid, Icon, ltr, Pop, Sheet, Submit, SwitchLine, T, toast, useConfirmDialog, V, type At } from '../kit/ui'
import { TimeField } from '../kit/pickers'
import { tr } from '../strings'
import { useSchedule } from './data'
import { cancelConflicts, confirmScheduleConflicts, type ScheduleConflict } from './scheduleConflicts'
import type { PresetSchedule, SchedulePreset } from './types'

// What the weekly hours page (Hours.tsx) and one date in the calendar share.
type Range = { startTime: string; endTime: string }
export const wrongHours = (v: Range, breaks: Range[]) => v.endTime <= v.startTime || breaks.some((b) => b.endTime <= b.startTime)
export const span = (from: string, to: string) => ltr(`${from.slice(0, 5)} – ${to.slice(0, 5)}`)
export const later = (time: string, minutes: number) => {
  const at = Math.min(Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + minutes, 1439)
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
}
// A break on one date is a blocked time with this as its reason, in the language it was made in.
// So is the time of a booking that was cancelled and frozen.
const isReason = (key: 'calBreak' | 'frozen', reason: string | null) => ['EN', 'HE', 'AR'].some((l) => tr(l, key) === reason)
export const isBreak = (reason: string | null) => isReason('calBreak', reason)
export const isFrozen = (reason: string | null) => isReason('frozen', reason)

export function HoursFields({ lang, v, onChange, breaks, onBreaks }: { lang: string; v: Range; onChange: (to: Partial<Range>) => void; breaks: Range[]; onBreaks: (to: Range[]) => void }) {
  const setBreak = (i: number, to: Partial<Range>) => onBreaks(breaks.map((b, n) => (n === i ? { ...b, ...to } : b)))
  function addBreak() {
    const lunch = v.startTime <= '12:00' && v.endTime >= '13:00' && !breaks.some((b) => b.startTime < '13:00' && b.endTime > '12:00')
    onBreaks([...breaks, { startTime: lunch ? '12:00' : v.startTime, endTime: lunch ? '13:00' : later(v.startTime, 30) }])
  }
  return (
    <>
      <Grid n={2} gap={12}>
        <TimeField label={tr(lang, 'opensAtL')} required value={v.startTime} onChange={(startTime) => onChange({ startTime })} />
        <TimeField label={tr(lang, 'closesAtL')} required value={v.endTime} onChange={(endTime) => onChange({ endTime })} />
      </Grid>
      {breaks.map((b, i) => (
        <V key={i} c="flex items-end gap-3">
          <V c="flex-1"><TimeField label={tr(lang, 'breakFrom')} required value={b.startTime} onChange={(startTime) => setBreak(i, { startTime })} /></V>
          <V c="flex-1"><TimeField label={tr(lang, 'breakTo')} required value={b.endTime} onChange={(endTime) => setBreak(i, { endTime })} /></V>
          <B c="a-ic mb-1" label={`${tr(lang, 'remove')}: ${tr(lang, 'calBreak')}`} onPress={() => onBreaks(breaks.filter((_, n) => n !== i))}><Icon n="x" s={18} /></B>
        </V>
      ))}
      <B c="a-btn soft" onPress={addBreak}><Icon n="plus" s={18} />{tr(lang, 'breakAdd')}</B>
    </>
  )
}

// guarded: asks about the appointments a change would leave outside the hours, then saves and
// cancels them if wanted.
export function useGuardedSave(lang: string) {
  const client = useQueryClient()
  const [ask, confirmDialog] = useConfirmDialog(lang)
  const refresh = async () => { await Promise.all(['schedule', 'schedule-presets', 'preset-schedule', 'appointments'].map((k) => client.invalidateQueries({ queryKey: [k] }))) }
  async function guarded(url: string, body: object, save: () => Promise<unknown>, done?: string) {
    try {
      const { data: conflicts } = await api.post<ScheduleConflict[]>(url, body)
      const choice = await confirmScheduleConflicts(ask, lang, conflicts)
      if (!choice.proceed) return false
      await save()
      const failed = choice.cancel ? await cancelConflicts(conflicts) : 0
      await refresh()
      toast(failed ? tr(lang, 'conflictsCancelFailed').replace('{count}', String(failed)) : done ?? tr(lang, 'savedT'))
      return true
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')); return false }
  }
  return { ask, guarded, refresh, confirmDialog }
}

export const usePresets = () => useQuery<SchedulePreset[]>({ queryKey: ['schedule-presets'], queryFn: () => api.get('/admin/schedule/presets').then((r) => r.data) })
export const useChange = () => useQuery<PresetSchedule | null>({ queryKey: ['preset-schedule'], queryFn: () => api.get('/admin/schedule/preset-schedule').then((r) => r.data.schedule ?? null) })

// The hours that apply on a date: its own, or else its weekday's, from a scheduled preset or the
// usual week. `usual` leaves the date's own ones out.
export function useDay(date: string) {
  const { data: schedule } = useSchedule()
  const { data: presets = [] } = usePresets()
  const { data: change } = useChange()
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
  const ends = [...steps.filter((x) => x < closes), closes]
  const [until, setUntil] = useState(() => ends[Math.min(3, ends.length - 1)]), [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    const hours = { startTime: time, endTime: until }
    if (await guarded('/admin/schedule/blocked/conflicts', { startDate: date, endDate: null, ...hours }, () => api.post('/admin/schedule/blocked', { date, ...hours, reason: tr(lang, 'calBreak') }))) onClose()
    else setBusy(false)
  }
  return (
    <>
      <Sheet title={`${formatDay(parseISO(date), lang, 'long')}, ${ltr(time)}`} onClose={() => { if (!busy) onClose() }} foot={<B c="a-btn lg" disabled={busy} onPress={() => void save()}>{busy ? tr(lang, 'saving') : `${tr(lang, 'breakAdd')}: ${span(time, until)}`}</B>}>
        <B c="a-btn lg soft" disabled={busy} onPress={onBook}><Icon n="plus" s={18} />{tr(lang, 'newAppointment')}</B>
        <View><T role="heading" c="text-[17px] font-semibold">{tr(lang, 'breakUntil').replace('{time}', ltr(time))}</T><T c="a-mu mt-1">{tr(lang, 'breakOnce')}</T></View>
        <Grid n={4}>{ends.map((x) => <B key={x} c="a-slot" on={until === x} disabled={busy} onPress={() => setUntil(x)}>{ltr(x)}</B>)}</Grid>
      </Sheet>
      {confirmDialog}
    </>
  )
}

// A tapped break or blocked time. One made for this date can be taken away here; the weekly
// breaks are on the working hours page.
export type TimeInfo = { id?: string; frozen?: boolean; label: string; startTime: string; endTime: string }
export function TimeInfoCard({ at, lang, date, info, onHours, onClose }: { at: At; lang: string; date: string; info: TimeInfo; onHours: () => void; onClose: () => void }) {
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
      <T auto c="text-[19px] font-bold">{info.label}</T>
      <T c="font-semibold">{formatDay(parseISO(date), lang, 'long')}, {span(info.startTime, info.endTime)}</T>
      <T c="a-mu">{tr(lang, info.frozen ? 'frozenBody' : info.id ? 'breakOnce' : 'calBreakBody')}</T>
      {info.id && <B c="a-btn lg soft a-red" disabled={busy} onPress={() => void remove()}>{tr(lang, 'remove')}</B>}
      <B c="a-btn lg soft" disabled={busy} onPress={() => { onClose(); onHours() }}>{tr(lang, 'calEditInSchedule')}</B>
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
  const [reason, setReason] = useState(day.wholeDay?.reason ?? ''), [busy, setBusy] = useState(false)
  const wrong = open && wrongHours(v, breaks)
  async function save(to: { isActive: boolean; breaks: Range[] } & Range, send: () => Promise<unknown>) {
    setBusy(true)
    const dayOfWeek = parseISO(date).getDay()
    const hours = { startTime: to.startTime, endTime: to.endTime, isActive: to.isActive }
    if (await guarded('/admin/schedule/presets/conflicts', { days: [{ ...hours, dayOfWeek }], breaks: to.breaks.map((b) => ({ ...b, dayOfWeek })), startDate: date, endDate: date }, send)) onClose()
    else setBusy(false)
  }
  const send = () => save({ ...v, breaks, isActive: open }, () => api.put(`/admin/schedule/dates/${date}`, open ? { isOpen: true, ...v, breaks: breaks.map((b) => ({ start: b.startTime, end: b.endTime })) } : { isOpen: false, reason: reason.trim() || null }))
  return (
    <>
      <Sheet title={formatDay(parseISO(date), lang, 'long')} onClose={() => { if (!busy) onClose() }}>
        <Form lang={lang} onSubmit={() => void send()}>
          <T c="a-mu">{tr(lang, 'oneDayS')}</T>
          <SwitchLine bold label={tr(lang, open ? 'dayOpen' : 'dayClosedLabel')} on={open} onChange={setOpen} />
          {open ? <HoursFields lang={lang} v={v} onChange={(to) => setV({ ...v, ...to })} breaks={breaks} onBreaks={setBreaks} /> : <Field label={tr(lang, 'closedWhy')} value={reason} maxLength={200} onChange={setReason} />}
          {wrong && <Err>{tr(lang, 'endTimeAfterStart')}</Err>}
          <Submit disabled={busy || wrong}>{tr(lang, busy ? 'saving' : 'saveChanges')}</Submit>
          {(!!day.own || !!day.wholeDay) && <B c="a-btn soft" disabled={busy} onPress={() => void save(day.usual, () => api.delete(`/admin/schedule/dates/${date}`))}>{`${tr(lang, 'usualAgain')} ${day.usual.isActive ? span(day.usual.startTime, day.usual.endTime) : ''}`}</B>}
        </Form>
      </Sheet>
      {confirmDialog}
    </>
  )
}
