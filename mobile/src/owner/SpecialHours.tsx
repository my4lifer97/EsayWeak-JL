import { useState } from 'react'
import { View } from 'react-native'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { t } from '../lib/i18n'
import { localToday } from '../lib/localDate'
import { B, bdi, Err, Field, Grid, Icon, Sheet, T, toast, Toggle, useColors, useConfirmDialog, V } from '../kit/ui'
import { DateField, Select } from '../kit/pickers'
import { tr } from '../strings'
import { HoursFields } from './DayHours'
import { dates, dayTitle } from './Hours'
import { cancelConflicts, confirmScheduleConflicts, type ScheduleConflict } from './scheduleConflicts'
import { rememberUsual } from './special'
import type { DayHours, PresetBreak, PresetSchedule, SchedulePreset } from './types'

type Action = 'range' | 'save' | 'apply'

// Other hours for some dates (a holiday, a summer): a week of its own, with a name. The website's preset editor.
export default function SpecialHours({ lang, preset, days: usualDays, breaks: usualBreaks, all, change, onClose, onSaved }: {
  // preset: null for a new one, which starts from the usual week. change: the one that has dates now, if any.
  lang: string; preset: SchedulePreset | null; days: DayHours[]; breaks: PresetBreak[]; all: SchedulePreset[]; change: PresetSchedule | null; onClose: () => void; onSaved: () => Promise<void>
}) {
  const C = useColors(), { user } = useAuth()
  const [ask, dialog] = useConfirmDialog(lang)
  // This one already has dates: open straight onto them so they can be moved.
  const here = !!preset && change?.presetId === preset.id ? change : null, elsewhere = change && !here ? change : null
  const [start] = useState(() => ({ name: preset?.name ?? '', days: [...(preset?.days ?? usualDays)].sort((a, b) => a.dayOfWeek - b.dayOfWeek), breaks: preset?.breaks ?? usualBreaks }))
  const [name, setName] = useState(start.name), [days, setDays] = useState(start.days), [breaks, setBreaks] = useState(start.breaks)
  const [action, setAction] = useState<Action>(here || !preset ? 'range' : 'save')
  const [from, setFrom] = useState(here?.startDate ?? ''), [to, setTo] = useState(here?.endDate ?? '')
  const [open, setOpen] = useState<number | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  // Its id once the server has it, so a second try after a failure doesn't make another one.
  const [savedId, setSavedId] = useState(preset?.id ?? null), [saved, setSaved] = useState(() => JSON.stringify(start))
  const dirty = JSON.stringify({ name, days, breaks }) !== saved
  const badDay = (d: DayHours) => d.isActive && (d.endTime <= d.startTime || breaks.some((b) => b.dayOfWeek === d.dayOfWeek && b.endTime <= b.startTime))
  const others = all.filter((p) => p.id !== preset?.id)
  const put = (n: number, v: Partial<DayHours>) => setDays(days.map((d) => (d.dayOfWeek === n ? { ...d, ...v } : d)))

  async function close() {
    if (busy) return
    if (dirty && !(await ask(t(lang, 'discardChangesConfirm'), { yesLabel: t(lang, 'discardChangesYes'), noLabel: t(lang, 'keepEditing') }))) return
    onClose()
  }
  async function persist() {
    const body = { name: name.trim(), days, breaks }
    let id = savedId
    if (id) await api.put(`/admin/schedule/presets/${id}`, body)
    else { id = (await api.post<SchedulePreset>('/admin/schedule/presets', body)).data.id; setSavedId(id) }
    setSaved(JSON.stringify({ name, days, breaks }))
    return id
  }
  async function submit() {
    setError('')
    if (!name.trim()) { setError(t(lang, 'presetNameRequired')); return }
    if (days.some(badDay)) { setError(t(lang, 'fixTimesFirst')); return }
    if (action === 'range' && (!from || !to)) { setError(t(lang, 'pickDates')); return }
    setBusy(true)
    try {
      // What changes the live hours first lists the appointments it would leave outside them.
      const conflicts = action === 'save' ? [] : (await api.post<ScheduleConflict[]>('/admin/schedule/presets/conflicts', { days, breaks, startDate: action === 'range' ? from : null, endDate: action === 'range' ? to : null })).data
      const choice = await confirmScheduleConflicts(ask, lang, conflicts)
      if (!choice.proceed) return
      const id = await persist()
      if (action === 'apply') { await api.post(`/admin/schedule/presets/${id}/apply`); rememberUsual(user?.slug, name.trim()) }
      if (action === 'range') await api.post(`/admin/schedule/presets/${id}/schedule`, { startDate: from, endDate: to })
      const failed = choice.cancel ? await cancelConflicts(conflicts) : 0
      await onSaved()
      if (failed) { setError(t(lang, 'conflictsCancelFailed').replace('{count}', String(failed))); return }
      toast(tr(lang, 'savedT'))
      onClose()
    } catch (err) { setError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  async function remove() {
    if (!savedId || !(await ask(tr(lang, 'specDelete'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    setBusy(true); setError('')
    try { await api.delete(`/admin/schedule/presets/${savedId}`); await onSaved(); onClose() } catch (err) { setError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }

  const options: [Action, string, string][] = [
    ['range', t(lang, 'presetActionRange'), tr(lang, 'specRange')],
    ['save', t(lang, 'presetActionSaveOnly'), t(lang, here ? 'presetActionSaveOnlyScheduledHint' : 'presetActionSaveOnlyHint')],
    ['apply', t(lang, 'presetActionApplyNow'), t(lang, 'applyPresetNowHint')],
  ]
  return (
    <>
      <Sheet title={tr(lang, preset ? 'specT' : 'specAdd')} onClose={() => void close()} foot={
        <V c="gap-2"><Err>{error}</Err><B c="a-btn lg" disabled={busy} onPress={() => void submit()}>{t(lang, busy ? 'saving' : action === 'apply' ? 'saveAndApplyNow' : action === 'range' ? (here ? 'saveAndUpdateDates' : 'saveAndSchedule') : 'saveChanges')}</B></V>}>
        <Field label={tr(lang, 'specName')} placeholder={tr(lang, 'specNameP')} value={name} maxLength={100} onChange={setName} />
        <View>
          <T c="a-label">{tr(lang, 'specWhen')}</T>
          <V c="gap-2">
            {options.map(([key, title, hint]) => {
              const on = action === key
              return (
                <V key={key} c="rounded-[18px] bg-up px-4 py-3" s={{ borderWidth: 1.5, borderColor: on ? C.accent : 'transparent' }}>
                  <B role="radio" aria-checked={on} c="flex items-start gap-3" onPress={() => setAction(key)}>
                    <View style={{ width: 22, height: 22, marginTop: 1, borderRadius: 11, flexShrink: 0, borderWidth: on ? 7 : 2, borderColor: on ? C.accent : C.off }} />
                    <V c="flex-1"><T c="font-medium">{title}</T><T c="a-mu text-[13px] mt-0.5">{hint}</T></V>
                  </B>
                  {key === 'apply' && on && change?.applied && <T c="text-ask text-[13px] mt-1">{t(lang, 'activeRangeApplyHint')}</T>}
                  {key === 'range' && here && <T c="a-ac text-[13px] font-medium mt-1">{t(lang, here.applied ? 'rangeRunningNow' : 'rangeBookedFor')} {dates(here.startDate, here.endDate, lang)}</T>}
                  {key === 'range' && on && elsewhere && <T c="text-ask text-[13px] mt-1">{t(lang, 'replacesOtherRange')} {bdi(`"${elsewhere.presetName}"`)} ({dates(elsewhere.startDate, elsewhere.endDate, lang)})</T>}
                  {key === 'range' && on && (
                    <View style={{ marginTop: 10 }}>
                      <Grid n={2} gap={12}>
                        <DateField label={tr(lang, 'offFrom')} min={here ? undefined : localToday()} value={from} onChange={(v) => { setFrom(v); if (to < v) setTo(v) }} />
                        <DateField label={tr(lang, 'offTo')} min={from || undefined} value={to} onChange={setTo} />
                      </Grid>
                    </View>
                  )}
                </V>
              )
            })}
          </V>
        </View>
        <View>
          <T c="a-label">{t(lang, 'workingHours')}</T>
          <V c="gap-2">
            {days.map((d) => {
              const mine = breaks.filter((b) => b.dayOfWeek === d.dayOfWeek), wide = open === d.dayOfWeek && d.isActive
              return (
                <V key={d.dayOfWeek} c="rounded-[18px] bg-up px-4 py-2" s={{ borderWidth: 1.5, borderColor: badDay(d) ? C.red : 'transparent' }}>
                  <V c="flex items-center gap-3 min-h-[44px]">
                    <Toggle label={dayTitle(d.dayOfWeek, lang)} on={d.isActive} onChange={(isActive) => { put(d.dayOfWeek, { isActive }); if (isActive) setOpen(d.dayOfWeek) }} />
                    <B c="flex-1 flex items-center gap-2 min-h-[44px]" disabled={!d.isActive} aria-expanded={wide} onPress={() => setOpen(wide ? null : d.dayOfWeek)}>
                      <V c="flex-1"><T c="font-medium">{dayTitle(d.dayOfWeek, lang)}</T><T c="a-mu text-[13px]">{d.isActive ? [`\u2066${d.startTime} – ${d.endTime}\u2069`, ...mine.map((b) => `${tr(lang, 'calBreak')} \u2066${b.startTime} – ${b.endTime}\u2069`)].join(' · ') : t(lang, 'dayClosedLabel')}</T></V>
                      {d.isActive && <Icon n="next" s={16} c="opacity-60" style={{ transform: [{ rotate: wide ? '-90deg' : '90deg' }] }} />}
                    </B>
                  </V>
                  {wide && (
                    <V c="gap-3 py-2">
                      <HoursFields lang={lang} v={d} onChange={(v) => put(d.dayOfWeek, v)} breaks={mine} onBreaks={(v) => setBreaks([...breaks.filter((b) => b.dayOfWeek !== d.dayOfWeek), ...v.map((b) => ({ ...b, dayOfWeek: d.dayOfWeek }))])} />
                      {badDay(d) && <Err>{t(lang, 'invalidTimeRange')}</Err>}
                      <B c="a-btn link self-start" onPress={() => { setDays(days.map((x) => (x.isActive ? { ...x, startTime: d.startTime, endTime: d.endTime } : x))); toast(t(lang, 'copyHoursToAll')) }}>{t(lang, 'copyHoursToAll')}</B>
                    </V>
                  )}
                </V>
              )
            })}
          </V>
        </View>
        {others.length > 0 && <Select label={t(lang, 'copyBreaksFrom')} value="" options={others.map((p) => ({ value: p.id, label: p.isDefault ? tr(lang, 'weekT') : p.name }))} onChange={(id) => { const p = others.find((x) => x.id === id); if (p) setBreaks(p.breaks.map((b) => ({ ...b }))) }} />}
        {savedId && <B c="a-btn soft a-red" disabled={busy} onPress={() => void remove()}>{tr(lang, 'remove')}</B>}
      </Sheet>
      {dialog}
    </>
  )
}
