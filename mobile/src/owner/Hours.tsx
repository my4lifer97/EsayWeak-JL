import { useState } from 'react'
import { View } from 'react-native'
import { addDays, format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { dateLocale, formatDay } from '../lib/dateLocale'
import { localToday } from '../lib/localDate'
import { B, bdi, Body, Err, Field, Form, Grid, H2, Head, Icon, LoadFailed, Loading, Pop, Row, Screen, Sheet, Submit, SwitchLine, T, toast, useColors, V, type At } from '../kit/ui'
import { DateField, TimeField } from '../kit/pickers'
import { tr, type AnyKey } from '../strings'
import { useSchedule, type Schedule } from './data'
import { DateSheet, HoursFields, span, useChange, useGuardedSave, usePresets, wrongHours } from './DayHours'
import SpecialHours from './SpecialHours'
import { isRunning, setSpecialColour, SPECIAL_COLOURS, useSpecialColour, useUsualFrom, type SpecialColour } from './special'
import type { DayHours, PresetBreak, PresetSchedule, SchedulePreset } from './types'

// Working hours on one short page: tap a day to change it, days off, and other hours for some dates.
// The week shown is the usual one (the server keeps it as the "Default" preset).

// 4 January 2026 was a Sunday.
export const dayTitle = (n: number, lang: string) => format(new Date(2026, 0, 4 + n), 'EEEE', { locale: dateLocale(lang) })
export const dates = (from: string, to: string, lang: string) => `${formatDay(parseISO(from), lang, 'short')}${to !== from ? ` – ${formatDay(parseISO(to), lang, 'short')}` : ''}`

export default function Hours() {
  const { language: lang, user } = useAuth(), C = useColors(), usualFrom = useUsualFrom(user?.slug)
  const { ask, guarded, refresh, confirmDialog } = useGuardedSave(lang)
  const { data: schedule, isLoading, refetch } = useSchedule()
  const presets = usePresets()
  const { data: change = null } = useChange()
  const [day, setDay] = useState<number | null>(null), [off, setOff] = useState(false), [one, setOne] = useState<string | null>(null)
  const [special, setSpecial] = useState<SchedulePreset | 'new' | null>(null)
  const head = <Head lang={lang} back="/admin/business" title={tr(lang, 'hoursT')} />

  const usual = presets.data?.find((p) => p.isDefault)
  if (!schedule || !usual) return <Screen head={head}>{isLoading || presets.isLoading ? <Loading pad lang={lang} /> : <LoadFailed lang={lang} onRetry={() => { void refetch(); void presets.refetch() }} />}</Screen>
  const days = [...usual.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek)
  const others = presets.data!.filter((p) => !p.isDefault)

  async function saveWeek(to: DayHours[], breaks: PresetBreak[]) {
    const body = { days: to, breaks }
    if (await guarded('/admin/schedule/presets/conflicts', { ...body, startDate: null, endDate: null }, () => api.put(`/admin/schedule/presets/${usual!.id}`, { name: 'Default', ...body }))) setDay(null)
  }
  async function saveOff(v: DayOff) {
    const single = v.from === v.to
    const { from: startDate, to: endDate, ...rest } = v
    if (await guarded('/admin/schedule/blocked/conflicts', { startDate, endDate: single ? null : endDate, startTime: v.startTime, endTime: v.endTime },
      () => (single ? api.post('/admin/schedule/blocked', { date: startDate, ...rest }) : api.post('/admin/schedule/blocked/range', { startDate, endDate, ...rest })))) setOff(false)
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
    <Screen head={head}>
      <Body>
        {change && <SpecialCard change={change} lang={lang} onOpen={() => { const p = others.find((x) => x.id === change.presetId); if (p) setSpecial(p) }} onStop={() => void stopSpecial()} />}
        <View>
          <H2>{tr(lang, 'weekT')}</H2>
          <T c="a-mu mt-1 mb-3">{tr(lang, 'weekS')}{usualFrom ? `\n${tr(lang, 'usualFrom').replace('{name}', () => bdi(usualFrom))}` : ''}</T>
          <V c="a-card" s={{ paddingVertical: 4 }}>
            {days.map((d, i) => (
              <B key={d.dayOfWeek} c={`a-dayline ${i ? 'a-hr' : ''}`} onPress={() => setDay(d.dayOfWeek)}>
                <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: d.isActive ? C.ok : C.off }} />
                <T c="flex-1 font-medium">{dayTitle(d.dayOfWeek, lang)}</T>
                <V c="items-end">
                  <T c={d.isActive ? 'font-semibold' : 'a-mu'}>{d.isActive ? span(d.startTime, d.endTime) : tr(lang, 'dayClosedLabel')}</T>
                  {d.isActive && usual.breaks.filter((b) => b.dayOfWeek === d.dayOfWeek).map((b, n) => <T key={n} c="a-mu text-[14px]">{tr(lang, 'calBreak')} {span(b.startTime, b.endTime)}</T>)}
                </V>
                <Icon n="next" s={17} flip c="opacity-60" />
              </B>
            ))}
          </V>
        </View>
        <View>
          <H2>{tr(lang, 'offT')}</H2>
          <T c="a-mu mt-1 mb-3">{tr(lang, 'offS')}</T>
          <V c="a-rows">
            {daysOff.map((g) => (
              <Row key={g.ids[0]} titleC="font-medium" title={dates(g.from, g.to, lang)} sub={(g.startTime ? span(g.startTime, g.endTime!) : tr(lang, 'fullDay')) + (g.reason ? ` · ${bdi(g.reason)}` : '')}
                end={<B c="a-ic" label={`${tr(lang, 'remove')}: ${formatDay(parseISO(g.from), lang, 'short')}`} onPress={() => void removeOff(g.ids)}><Icon n="x" s={18} /></B>} />
            ))}
            <B c="a-btn soft" onPress={() => setOff(true)}><Icon n="plus" s={18} />{tr(lang, 'offAdd')}</B>
          </V>
        </View>
        <View>
          <H2>{tr(lang, 'specT')}</H2>
          <T c="a-mu mt-1 mb-3">{tr(lang, 'specS')}</T>
          <V c="a-rows">
            {ownDates.map((d) => <Row key={d.date} title={formatDay(parseISO(d.date), lang, 'long')} sub={span(d.startTime, d.endTime)} onPress={() => setOne(d.date)} />)}
            {others.map((p) => <Row key={p.id} title={bdi(p.name)} sub={change?.presetId === p.id ? dates(change.startDate, change.endDate, lang) : tr(lang, 'specNoDate')} onPress={() => setSpecial(p)} />)}
            <B c="a-btn soft" onPress={() => setSpecial('new')}><Icon n="plus" s={18} />{tr(lang, 'specAdd')}</B>
          </V>
        </View>
      </Body>
      {day !== null && <DaySheet lang={lang} day={days[day]} days={days} breaks={usual.breaks} onClose={() => setDay(null)} onSave={saveWeek} />}
      {one && <DateSheet key={one} lang={lang} date={one} onClose={() => setOne(null)} />}
      {off && <OffSheet lang={lang} onClose={() => setOff(false)} onSave={saveOff} />}
      {special && <SpecialHours lang={lang} preset={special === 'new' ? null : special} days={days} breaks={usual.breaks} all={presets.data!} change={change} onClose={() => setSpecial(null)} onSaved={refresh} />}
      {confirmDialog}
    </Screen>
  )
}

// The special hours that have dates: tapped, they open to be changed. Their colour is also the days' colour in the calendar.
const COLOURS: [SpecialColour, AnyKey][] = [['violet', 'cViolet'], ['turquoise', 'cTurquoise'], ['green', 'cGreen'], ['pink', 'cPink'], ['orange', 'cOrange']]
function SpecialCard({ change, lang, onOpen, onStop }: { change: PresetSchedule; lang: string; onOpen: () => void; onStop: () => void }) {
  const C = useColors(), { name, colour } = useSpecialColour(change.presetId), running = isRunning(change)
  const [picking, setPicking] = useState<At | null>(null)
  return (
    <V c="a-ask gap-3" s={{ boxShadow: `0px 0px 0px 2px ${colour}, ${C.lift}` }}>
      <B c="flex items-center gap-3 min-h-[44px]" onPress={onOpen}>
        <V c="flex-1">
          <V c="flex items-center gap-2">
            <T c="text-sm font-semibold" ink={colour}>{tr(lang, running ? 'specNow' : 'specSoon')}</T>
            {running && <V s={{ borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8, backgroundColor: colour }}><T c="text-[14px] font-semibold" ink={C.onAccent}>{tr(lang, 'activeW')}</T></V>}
          </V>
          <T auto c="mt-0.5 font-semibold">{change.presetName}</T>
          <T c="a-mu">{dates(change.startDate, change.endDate, lang)}</T>
        </V>
        <Icon n="next" s={18} flip c="opacity-60" />
      </B>
      <V c="flex gap-2">
        <B c="a-btn soft flex-1" label={tr(lang, 'colourIn')} onPress={setPicking}><View style={{ width: 18, height: 18, borderRadius: 999, backgroundColor: colour }} />{tr(lang, 'colourW')}</B>
        <B c="a-btn soft flex-1" onPress={onStop}>{tr(lang, 'cancelScheduledChange')}</B>
      </V>
      {picking && (
        <Pop wide at={picking} label={tr(lang, 'colourIn')} onClose={() => setPicking(null)}>
          <T c="font-semibold">{tr(lang, 'colourIn')}</T>
          <V c="flex justify-between">
            {COLOURS.map(([key, title]) => (
              <B key={key} role="radio" aria-checked={key === name} label={tr(lang, title)} s={{ width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: SPECIAL_COLOURS[key][C.dark ? 1 : 0] }} onPress={() => { setSpecialColour(change.presetId, key); setPicking(null) }}>
                {key === name && <Icon n="check" s={22} w={3} color={C.onAccent} />}
              </B>
            ))}
          </V>
        </Pop>
      )}
    </V>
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
  const [v, setV] = useState(day), [mine, setMine] = useState(() => breaks.filter((b) => b.dayOfWeek === day.dayOfWeek))
  const [all, setAll] = useState(false), [busy, setBusy] = useState(false)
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
      <SwitchLine bold label={tr(lang, v.isActive ? 'dayOpen' : 'dayClosedLabel')} on={v.isActive} onChange={(isActive) => setV({ ...v, isActive })} />
      {v.isActive && (
        <>
          <HoursFields lang={lang} v={v} onChange={(to) => setV({ ...v, ...to })} breaks={mine} onBreaks={(to) => setMine(to.map((b) => ({ ...b, dayOfWeek: day.dayOfWeek })))} />
          {others.length > 0 && <SwitchLine label={tr(lang, 'sameAll')} on={all} onChange={setAll} />}
        </>
      )}
      {wrong && <Err>{tr(lang, 'endTimeAfterStart')}</Err>}
      <B c="a-btn lg" disabled={busy || wrong} onPress={() => void save()}>{tr(lang, busy ? 'saving' : 'saveChanges')}</B>
    </Sheet>
  )
}

type DayOff = { from: string; to: string; startTime: string | null; endTime: string | null; reason: string | null }
function OffSheet({ lang, onClose, onSave }: { lang: string; onClose: () => void; onSave: (v: DayOff) => Promise<void> }) {
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [whole, setWhole] = useState(true)
  const [time, setTime] = useState({ startTime: '09:00', endTime: '12:00' }), [reason, setReason] = useState(''), [busy, setBusy] = useState(false)
  const wrong = !whole && time.endTime <= time.startTime
  async function save() {
    setBusy(true)
    await onSave({ from, to: to && to > from ? to : from, startTime: whole ? null : time.startTime, endTime: whole ? null : time.endTime, reason: reason.trim() || null })
    setBusy(false)
  }
  return (
    <Sheet title={tr(lang, 'offAdd')} onClose={() => { if (!busy) onClose() }}>
      <Form lang={lang} onSubmit={() => void save()}>
        <Grid n={2} gap={12}>
          <DateField label={tr(lang, 'offFrom')} required min={localToday()} value={from} onChange={(v) => { setFrom(v); if (to < v) setTo(v) }} />
          <DateField label={tr(lang, 'offTo')} required min={from || localToday()} value={to} onChange={setTo} />
        </Grid>
        <SwitchLine label={tr(lang, 'fullDay')} on={whole} onChange={setWhole} />
        {!whole && (
          <Grid n={2} gap={12}>
            <TimeField label={tr(lang, 'fromHour')} required value={time.startTime} onChange={(startTime) => setTime({ ...time, startTime })} />
            <TimeField label={tr(lang, 'toHour')} required value={time.endTime} onChange={(endTime) => setTime({ ...time, endTime })} />
          </Grid>
        )}
        <Field label={tr(lang, 'reasonOptional')} value={reason} onChange={setReason} />
        {wrong && <Err>{tr(lang, 'endTimeAfterStart')}</Err>}
        <Submit disabled={!from || busy || wrong}>{tr(lang, busy ? 'saving' : 'saveChanges')}</Submit>
      </Form>
    </Sheet>
  )
}
