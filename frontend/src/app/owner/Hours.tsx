import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, format, parseISO } from 'date-fns'
import PresetEditorModal, { type DayHours, type PresetBreak, type PresetSchedule, type SchedulePreset } from '../../components/admin/PresetEditorModal'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { dateLocale, formatDay } from '../../lib/dateLocale'
import { localToday } from '../../lib/localDate'
import Icon from '../icons'
import { tr } from '../strings'
import { Field, Head, LoadFailed, Loading, Row, Sheet, Toggle, toast } from '../ui'
import { useSchedule, type Schedule } from './data'
import { DateSheet, HoursFields, useGuardedSave, wrongHours } from './DayHours'

// Working hours on one short page: tap a day to change it, days off, and other hours for some dates.
// The week shown is the usual one (the server keeps it as the "Default" preset).

// 4 January 2026 was a Sunday.
const dayTitle = (n: number, lang: string) => format(new Date(2026, 0, 4 + n), 'EEEE', { locale: dateLocale(lang) })
const dates = (from: string, to: string, lang: string) => <>{formatDay(parseISO(from), lang, 'short')}{to !== from && <> – {formatDay(parseISO(to), lang, 'short')}</>}</>
const range = (from: string, to: string) => <bdi dir="ltr">{from} – {to}</bdi>

export default function Hours() {
  const { language: lang } = useAuth()
  const { ask, guarded, refresh, confirmDialog } = useGuardedSave(lang)
  const { data: schedule, isLoading, refetch } = useSchedule()
  const presets = useQuery<SchedulePreset[]>({ queryKey: ['schedule-presets'], queryFn: () => api.get('/admin/schedule/presets').then((r) => r.data) })
  const { data: change = null } = useQuery<PresetSchedule | null>({ queryKey: ['preset-schedule'], queryFn: () => api.get('/admin/schedule/preset-schedule').then((r) => r.data.schedule) })
  const [day, setDay] = useState<number | null>(null)
  const [off, setOff] = useState(false)
  const [one, setOne] = useState<string | null>(null)
  const [special, setSpecial] = useState<SchedulePreset | 'new' | null>(null)

  const usual = presets.data?.find((p) => p.isDefault)
  if (!schedule || !usual) return (
    <div className="a-screen"><Head lang={lang} back="/admin/business" title={tr(lang, 'hoursT')} />
      {isLoading || presets.isLoading ? <Loading lang={lang} /> : <LoadFailed lang={lang} onRetry={() => { void refetch(); void presets.refetch() }} />}</div>
  )
  const days = [...usual.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek)
  const others = presets.data!.filter((p) => !p.isDefault)

  async function saveWeek(days: DayHours[], breaks: PresetBreak[]) {
    const body = { days, breaks }
    if (await guarded('/admin/schedule/presets/conflicts', { ...body, startDate: null, endDate: null }, () => api.put(`/admin/schedule/presets/${usual!.id}`, { name: 'Default', ...body }))) setDay(null)
  }
  async function saveOff(v: DayOff) {
    const one = v.from === v.to
    const { from: startDate, to: endDate, ...rest } = v
    if (await guarded('/admin/schedule/blocked/conflicts', { startDate, endDate: one ? null : endDate, startTime: v.startTime, endTime: v.endTime },
      () => (one ? api.post('/admin/schedule/blocked', { date: startDate, ...rest }) : api.post('/admin/schedule/blocked/range', { startDate, endDate, ...rest })))) setOff(false)
  }
  async function removeOff(ids: string[]) {
    if (!(await ask(tr(lang, 'offRemoveQ'), { yesLabel: tr(lang, 'remove'), noLabel: tr(lang, 'goBack') }))) return
    try { for (const id of ids) await api.delete(`/admin/schedule/blocked/${id}`) } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')) }
    await refresh()
  }
  async function stopSpecial() {
    if (!(await ask(tr(lang, 'cancelScheduledChangeConfirm'), { yesLabel: tr(lang, 'confirmCancelYes'), noLabel: tr(lang, 'confirmCancelNo') }))) return
    try { await api.delete(`/admin/schedule/preset-schedule/${change!.id}`) } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')) }
    await refresh()
  }

  const daysOff = grouped(schedule.blockedSlots)
  const ownDates = (schedule.dateHours ?? []).filter((d) => d.date >= localToday())
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/business" title={tr(lang, 'hoursT')} />
      <div className="a-body">
        {change && (
          <div className="a-ask">
            <div className="a-ac text-sm font-semibold">{tr(lang, change.applied ? 'specNow' : 'specSoon')}</div>
            <div className="mt-0.5 font-semibold wrap-anywhere">{change.presetName}</div>
            <div className="a-mu mb-3">{dates(change.startDate, change.endDate, lang)}</div>
            <button type="button" className="a-btn soft w-full" onClick={() => void stopSpecial()}>{tr(lang, 'cancelScheduledChange')}</button>
          </div>
        )}
        <section>
          <h2 className="a-h2">{tr(lang, 'weekT')}</h2>
          <p className="a-mu m-0 mt-1 mb-3">{tr(lang, 'weekS')}</p>
          <div className="a-card a-days">
            {days.map((d) => {
              const breaks = usual.breaks.filter((b) => b.dayOfWeek === d.dayOfWeek)
              return (
                <button key={d.dayOfWeek} type="button" onClick={() => setDay(d.dayOfWeek)}>
                  <i style={{ background: d.isActive ? 'var(--ok)' : 'var(--off)' }} />
                  <span className="flex-1 font-medium">{dayTitle(d.dayOfWeek, lang)}</span>
                  <span className={`text-end ${d.isActive ? 'font-semibold' : 'a-mu'}`}>{d.isActive ? range(d.startTime, d.endTime) : tr(lang, 'dayClosedLabel')}
                    {d.isActive && breaks.map((b, i) => <span key={i} className="block a-mu text-[13px] font-normal">{tr(lang, 'calBreak')} {range(b.startTime, b.endTime)}</span>)}</span>
                  <Icon n="next" s={17} flip className="opacity-60" />
                </button>
              )
            })}
          </div>
        </section>
        <section>
          <h2 className="a-h2">{tr(lang, 'offT')}</h2>
          <p className="a-mu m-0 mt-1 mb-3">{tr(lang, 'offS')}</p>
          <div className="a-rows">
            {daysOff.map((g) => (
              <div key={g.ids[0]} className="a-row">
                <span className="flex-1 min-w-0">
                  <span className="block font-medium">{dates(g.from, g.to, lang)}</span>
                  <span className="block a-mu wrap-anywhere">{g.startTime ? range(g.startTime, g.endTime!) : tr(lang, 'fullDay')}{g.reason && <> · <bdi>{g.reason}</bdi></>}</span>
                </span>
                <button type="button" className="a-ic" aria-label={`${tr(lang, 'remove')}: ${formatDay(parseISO(g.from), lang, 'short')}`} onClick={() => void removeOff(g.ids)}><Icon n="x" s={18} /></button>
              </div>
            ))}
          </div>
          <button type="button" className={`a-btn soft w-full ${daysOff.length ? 'mt-3' : ''}`} onClick={() => setOff(true)}><Icon n="plus" s={18} />{tr(lang, 'offAdd')}</button>
        </section>
        <section>
          <h2 className="a-h2">{tr(lang, 'specT')}</h2>
          <p className="a-mu m-0 mt-1 mb-3">{tr(lang, 'specS')}</p>
          {ownDates.length > 0 && <div className="a-rows mb-3">{ownDates.map((d) => <Row key={d.date} title={formatDay(parseISO(d.date), lang, 'long')} sub={range(d.startTime, d.endTime)} onClick={() => setOne(d.date)} />)}</div>}
          {others.length > 0 && <div className="a-rows mb-3">{others.map((p) => <Row key={p.id} title={<bdi>{p.name}</bdi>} sub={change?.presetId === p.id ? dates(change.startDate, change.endDate, lang) : tr(lang, 'specNoDate')} onClick={() => setSpecial(p)} />)}</div>}
          <button type="button" className="a-btn soft w-full" onClick={() => setSpecial('new')}><Icon n="plus" s={18} />{tr(lang, 'specAdd')}</button>
        </section>
      </div>
      {day !== null && <DaySheet lang={lang} day={days[day]} days={days} breaks={usual.breaks} onClose={() => setDay(null)} onSave={saveWeek} />}
      {one && <DateSheet key={one} lang={lang} date={one} onClose={() => setOne(null)} />}
      {off && <OffSheet lang={lang} onClose={() => setOff(false)} onSave={saveOff} />}
      {special && <PresetEditorModal lang={lang} preset={special === 'new' ? null : special} initialDays={days} initialBreaks={usual.breaks} allPresets={presets.data!} scheduledChange={change} onClose={() => setSpecial(null)} onSaved={refresh}
        words={{ newPreset: tr(lang, 'specAdd'), editPreset: tr(lang, 'specT'), presetNameLabel: tr(lang, 'specName'), presetNamePlaceholder: tr(lang, 'specNameP'), useThisSchedule: tr(lang, 'specWhen'), scheduleRangeHint: tr(lang, 'specRange'), deletePreset: tr(lang, 'remove'), deletePresetConfirm: tr(lang, 'specDelete') }} />}
      {confirmDialog}
    </div>
  )
}

// A holiday is saved as one row a day; shown as one. Days that are over are left out.
type Off = Schedule['blockedSlots'][number]
function grouped(slots: Off[]) {
  const out: { ids: string[]; from: string; to: string; startTime: string | null; endTime: string | null; reason: string | null }[] = []
  const open = slots.map((s) => ({ ...s, date: s.date.slice(0, 10) })).filter((s) => s.date >= localToday()).sort((a, b) => a.date.localeCompare(b.date))
  for (const s of open) {
    const g = out.find((x) => format(addDays(parseISO(x.to), 1), 'yyyy-MM-dd') === s.date && x.startTime === s.startTime && x.endTime === s.endTime && x.reason === s.reason)
    if (g) { g.ids.push(s.id); g.to = s.date } else out.push({ ids: [s.id], from: s.date, to: s.date, startTime: s.startTime, endTime: s.endTime, reason: s.reason })
  }
  return out
}

function DaySheet({ lang, day, days, breaks, onClose, onSave }: {
  lang: string; day: DayHours; days: DayHours[]; breaks: PresetBreak[]; onClose: () => void; onSave: (days: DayHours[], breaks: PresetBreak[]) => Promise<void>
}) {
  const [v, setV] = useState(day)
  const [mine, setMine] = useState(() => breaks.filter((b) => b.dayOfWeek === day.dayOfWeek))
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const wrong = v.isActive && wrongHours(v, mine)
  const others = days.filter((d) => d.isActive && d.dayOfWeek !== day.dayOfWeek)
  async function save() {
    setBusy(true)
    const same = (d: number) => d === day.dayOfWeek || (all && v.isActive && others.some((o) => o.dayOfWeek === d))
    await onSave(days.map((d) => (same(d.dayOfWeek) ? { ...v, dayOfWeek: d.dayOfWeek } : d)),
      [...breaks.filter((b) => !same(b.dayOfWeek)), ...days.filter((d) => same(d.dayOfWeek)).flatMap((d) => mine.map((b) => ({ ...b, dayOfWeek: d.dayOfWeek })))])
    setBusy(false)
  }
  return (
    <Sheet title={dayTitle(day.dayOfWeek, lang)} onClose={() => { if (!busy) onClose() }}>
      <div className="flex items-center gap-3 min-h-[44px]"><span className="flex-1 font-medium">{tr(lang, v.isActive ? 'dayOpen' : 'dayClosedLabel')}</span><Toggle label={tr(lang, 'dayOpen')} on={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} /></div>
      {v.isActive && (
        <>
          <HoursFields lang={lang} v={v} onChange={(to) => setV({ ...v, ...to })} breaks={mine} onBreaks={(to) => setMine(to.map((b) => ({ ...b, dayOfWeek: day.dayOfWeek })))} />
          {others.length > 0 && <div className="flex items-center gap-3 min-h-[44px]"><span className="flex-1">{tr(lang, 'sameAll')}</span><Toggle label={tr(lang, 'sameAll')} on={all} onChange={setAll} /></div>}
        </>
      )}
      {wrong && <p className="a-err m-0" role="alert">{tr(lang, 'endTimeAfterStart')}</p>}
      <button type="button" className="a-btn lg" disabled={busy || wrong} onClick={() => void save()}>{tr(lang, busy ? 'saving' : 'saveChanges')}</button>
    </Sheet>
  )
}

type DayOff = { from: string; to: string; startTime: string | null; endTime: string | null; reason: string | null }
function OffSheet({ lang, onClose, onSave }: { lang: string; onClose: () => void; onSave: (v: DayOff) => Promise<void> }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [whole, setWhole] = useState(true)
  const [time, setTime] = useState({ startTime: '09:00', endTime: '12:00' })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const wrong = !whole && time.endTime <= time.startTime
  async function save() {
    setBusy(true)
    await onSave({ from, to: to && to > from ? to : from, startTime: whole ? null : time.startTime, endTime: whole ? null : time.endTime, reason: reason.trim() || null })
    setBusy(false)
  }
  return (
    <Sheet title={tr(lang, 'offAdd')} onClose={() => { if (!busy) onClose() }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr(lang, 'offFrom')} type="date" required min={localToday()} value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }} />
        <Field label={tr(lang, 'offTo')} type="date" required min={from || localToday()} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <div className="flex items-center gap-3 min-h-[44px]"><span className="flex-1">{tr(lang, 'fullDay')}</span><Toggle label={tr(lang, 'fullDay')} on={whole} onChange={setWhole} /></div>
      {!whole && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr(lang, 'fromHour')} type="time" required value={time.startTime} onChange={(e) => setTime({ ...time, startTime: e.target.value })} />
          <Field label={tr(lang, 'toHour')} type="time" required value={time.endTime} onChange={(e) => setTime({ ...time, endTime: e.target.value })} />
        </div>
      )}
      <Field label={tr(lang, 'reasonOptional')} value={reason} onChange={(e) => setReason(e.target.value)} />
      {wrong && <p className="a-err m-0" role="alert">{tr(lang, 'endTimeAfterStart')}</p>}
      <button type="button" className="a-btn lg" disabled={!from || busy || wrong} onClick={() => void save()}>{tr(lang, busy ? 'saving' : 'saveChanges')}</button>
    </Sheet>
  )
}
