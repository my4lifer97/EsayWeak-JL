import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { addDays, endOfMonth, format, parseISO, startOfMonth } from 'date-fns'
import { useAuth } from '../lib/auth'
import { dateLocale, formatDay } from '../lib/dateLocale'
import { itemName } from '../lib/i18n'
import { localToday } from '../lib/localDate'
import { B, bdi, Body, Head, Icon, LoadFailed, Loading, ltr, Pop, Screen, T, toast, useColors, useEnv, useGo, V, type At, type Scroller } from '../kit/ui'
import { DatePick } from '../kit/pickers'
import { fade } from '../kit/theme'
import { tr } from '../strings'
import { NewAppointment } from './BookingSheets'
import { fullName, useRange, type OwnerAppt } from './data'
import { DateSheet, HourSheet, isBreak, isFrozen, span, TimeInfoCard, useChange, useDay, type TimeInfo } from './DayHours'
import { isSpecialDay, useSpecialColour } from './special'

// Tall enough for a half-hour booking to be a full-size button.
const HOUR = 96, SIDE = 44
const min = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5)
const iso = (d: Date) => format(d, 'yyyy-MM-dd')
// Nothing can be booked in a half hour that is already over, as on the website.
function isOver(day: string, m: number) {
  const now = new Date()
  return day < localToday() || (day === localToday() && m <= now.getHours() * 60 + now.getMinutes())
}
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

// Two bookings at once (an owner can book over a taken time) stand side by side.
function lanes(list: OwnerAppt[]) {
  const ends: number[] = [], lane = new Map<string, number>()
  for (const a of list) {
    let i = ends.findIndex((e) => e <= min(a.startTime))
    if (i < 0) i = ends.length
    ends[i] = min(a.endTime); lane.set(a.id, i)
  }
  return { lane, count: Math.max(1, ends.length) }
}

// The minute of the day, kept up to date while the calendar is open.
function useNow() {
  const read = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() }
  const [now, setNow] = useState(read)
  useEffect(() => { const timer = setInterval(() => setNow(read()), 30_000); return () => clearInterval(timer) }, [])
  return now
}

export default function Calendar() {
  const { language: lang } = useAuth()
  const go = useGo(), C = useColors(), { focused } = useEnv()
  const [date, setDate] = useState(localToday())
  const [adding, setAdding] = useState<{ time?: string } | null>(null)
  const [jumping, setJumping] = useState<At | null>(null), [changing, setChanging] = useState(false)
  const lastTap = useRef({ day: '', at: 0 })
  const [info, setInfo] = useState<(TimeInfo & { at: At }) | null>(null)
  const [hour, setHour] = useState<string | null>(null)
  const day = parseISO(date), week = addDays(day, -day.getDay())
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const range = useRange(iso(week), iso(days[6]))
  const { schedule, hours, breaks, blocks, wholeDay, closed } = useDay(date)
  const { data: change } = useChange(), { colour: special } = useSpecialColour(change?.presetId)
  const all = range.data ?? []
  const todays = all.filter((a) => a.date.slice(0, 10) === date)
  const from = Math.floor(Math.min(hours ? min(hours.startTime) : 9 * 60, ...todays.map((a) => min(a.startTime))) / 60)
  const to = Math.ceil(Math.max(hours ? min(hours.endTime) : 17 * 60, ...todays.map((a) => min(a.endTime))) / 60)
  const y = (t: string) => ((min(t) - from * 60) / 60) * HOUR
  const { lane, count } = lanes(todays)
  // Today opens at the present hour, with the one before it in sight. Again after half an hour away.
  const now = useNow(), isToday = date === localToday(), nowAt = ((now - from * 60) / 60) * HOUR
  const box = useRef<Scroller>(null), shownAt = useRef(0), [gridAt, setGridAt] = useState<number | null>(null)
  const toNow = () => { shownAt.current = Date.now(); box.current?.scrollTo({ y: Math.max(0, (gridAt ?? 0) + nowAt - HOUR), animated: false }) }
  useEffect(() => { shownAt.current = 0; if (!isToday) box.current?.scrollTo({ y: 0, animated: false }) }, [date, isToday])
  useEffect(() => { if (focused && isToday && gridAt !== null && range.data && Date.now() - shownAt.current > 30 * 60_000) { const timer = setTimeout(toNow, 60); return () => clearTimeout(timer) } }, [focused, isToday, gridAt, !!range.data])
  const over = date < localToday()
  const colour = (a: OwnerAppt) => (a.status === 'COMPLETED' ? C.calDone : a.pendingCancellationApproval ? C.calAsk : a.recurringSeriesId ? C.calRec : C.cal)

  // Twice on a day opens that date's own hours.
  function tap(d: string) {
    const twice = lastTap.current.day === d && Date.now() - lastTap.current.at < 450
    lastTap.current = twice ? { day: '', at: 0 } : { day: d, at: Date.now() }
    setDate(d)
    if (twice) edit(d)
  }
  function edit(d = date) { if (d < localToday()) toast(tr(lang, 'dayOver')); else if (schedule) setChanging(true) }
  const pauses: TimeInfo[] = [...breaks.map((b) => ({ ...b, label: tr(lang, 'calBreak') })), ...blocks.filter((b) => b.startTime).map((b) => ({ id: b.id, startTime: b.startTime!, endTime: b.endTime!, frozen: isFrozen(b.reason), label: isBreak(b.reason) ? tr(lang, 'calBreak') : isFrozen(b.reason) ? tr(lang, 'frozen') : b.reason || tr(lang, 'calBlocked') }))]
  const LEGEND = [[C.cal, 'calLegendAppointment'], [C.calRec, 'calLegendRecurring'], [C.calAsk, 'calLegendCancelRequest'], [C.calDone, 'calLegendCompleted']] as const

  return (
    <Screen tabbed scroll={box} head={<><Head lang={lang} big title={tr(lang, 'tCal')} right={
      <><B c="a-btn soft" s={{ minHeight: 44 }} onPress={() => { if (isToday) toNow(); else setDate(localToday()) }}>{tr(lang, 'today')}</B><B c="a-ic accent" label={tr(lang, 'newAppointment')} onPress={() => setAdding({})}><Icon n="plus" /></B></>} />
      {/* The week stays in sight while the hours scroll. */}
      <V c="gap-3 px-4 pb-2">
        <V c="flex items-center justify-between">
          <B c="a-ic round" label={tr(lang, 'prevWeek')} onPress={() => setDate(iso(addDays(day, -7)))}><Icon n="back" s={18} flip /></B>
          <B c="a-chip gap-2" onPress={setJumping}><Icon n="cal" s={17} /><T>{format(day, 'LLLL yyyy', { locale: dateLocale(lang) })}</T><Icon n="next" s={15} c="opacity-70" style={{ transform: [{ rotate: '90deg' }] }} /></B>
          <B c="a-ic round" label={tr(lang, 'nextWeek')} onPress={() => setDate(iso(addDays(day, 7)))}><Icon n="next" s={18} flip /></B>
        </V>
        <V c="a-week">
          {days.map((d) => {
            const on = iso(d) === date, own = isSpecialDay(iso(d), change)
            return (
              <B key={iso(d)} c="a-week-day" on={on} ink={own && !on ? special : undefined} s={own && { backgroundColor: on ? special : fade(special, 0.16) }} label={formatDay(d, lang, 'long') + (own ? `, ${change!.presetName}` : '')} onPress={() => tap(iso(d))}>
                <T c={`text-[12px] ${on || own ? '' : 'text-muted'}`} maxFontSizeMultiplier={1}>{format(d, lang === 'EN' ? 'EEE' : 'EEEEEE', { locale: dateLocale(lang) })}</T><T c="text-[16px] font-bold leading-tight" maxFontSizeMultiplier={1.1}>{format(d, 'd')}</T>
                <View style={{ width: 5, height: 5, borderRadius: 999, backgroundColor: all.some((a) => a.date.slice(0, 10) === iso(d)) ? (on ? C.onAccent : own ? special : C.ac) : 'transparent' }} />
              </B>
            )
          })}
        </V>
      </V></>}>
      <Body>
        {schedule && !over && (
          <B c="a-chip gap-2" onPress={() => edit()}><Icon n="clock" s={17} /><T c="flex-1">{closed ? tr(lang, 'dayClosedLabel') : span(hours!.startTime, hours!.endTime)}</T><T c="a-ac font-semibold">{tr(lang, 'changeDay')}</T></B>
        )}
        <V c="flex flex-wrap" s={{ columnGap: 12, rowGap: 4 }}>
          {days.some((d) => isSpecialDay(iso(d), change)) && <V c="flex items-center gap-1"><View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: fade(special, 0.16), borderWidth: 1.5, borderColor: special }} /><T c="text-[14px] font-semibold" ink={special}>{bdi(change!.presetName)}</T></V>}
          {LEGEND.map(([c, k]) => <V key={k} c="flex items-center gap-1"><View style={{ width: 12, height: 12, borderRadius: 999, backgroundColor: c, borderWidth: 1, borderColor: C.off }} /><T c="text-[14px] text-muted">{tr(lang, k)}</T></V>)}
        </V>
        {closed && (!wholeDay || wholeDay.reason) && <B c="a-card" onPress={() => edit()}><T c="font-semibold">{tr(lang, wholeDay ? 'calBlocked' : 'calClosedTitle')}</T><T c="a-mu mt-1">{wholeDay ? wholeDay.reason : tr(lang, 'calClosedBody')}</T></B>}
        {range.isLoading ? <Loading lang={lang} /> : range.isError && !range.data ? <LoadFailed lang={lang} onRetry={() => void range.refetch()} /> : (!closed || todays.length > 0) && (
          <View onLayout={(e) => setGridAt(e.nativeEvent.layout.y)} style={{ height: (to - from) * HOUR + 16 }}>
            {Array.from({ length: to - from + 1 }, (_, i) => (
              <View key={i} style={{ position: 'absolute', start: 0, end: 0, top: i * HOUR, flexDirection: 'row' }}>
                <T c="a-mu text-[14px] leading-tight" s={{ width: 42 }} maxFontSizeMultiplier={1}>{ltr(`${String(from + i).padStart(2, '0')}:00`)}</T>
                {i < to - from && (
                  <View style={{ flex: 1, height: HOUR, borderTopWidth: 1, borderTopColor: C.line }}>
                    {[0, 30].map((m) => { const at = (from + i) * 60 + m; return <Pressable key={m} style={{ flex: 1 }} disabled={isOver(date, at + 30)} aria-label={`${tr(lang, 'newAppointment')} ${hhmm(at)}`} onPress={() => setHour(hhmm(at))} /> })}
                  </View>
                )}
              </View>
            ))}
            {pauses.map((b, i) => (
              <B key={i} c="flex items-center gap-2 px-2 bg-up hide" onPress={(at) => setInfo({ ...b, at })} s={{ position: 'absolute', end: 0, start: SIDE, borderRadius: 12, top: y(b.startTime) + 2, height: Math.max(24, y(b.endTime) - y(b.startTime) - 4) }}>
                <T c="text-sm text-muted" maxFontSizeMultiplier={1.1}>{ltr(b.startTime.slice(0, 5))}</T><T auto c="flex-1 truncate text-sm text-muted" maxFontSizeMultiplier={1.1}>{b.label}</T>
              </B>
            ))}
            {/* Under the bookings, so that it never crosses a name. Its dot stays in sight beside them. */}
            {isToday && nowAt >= 0 && nowAt <= (to - from) * HOUR && (
              <View pointerEvents="none" aria-label={`${tr(lang, 'now')} ${hhmm(now)}`} style={{ position: 'absolute', top: nowAt - 5, start: SIDE - 5, end: 0, flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: C.red }} /><View style={{ flex: 1, height: 2, backgroundColor: C.red }} />
              </View>
            )}
            <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, bottom: 0, start: SIDE, end: 0 }}>
              {todays.map((a) => (
                <B key={a.id} onPress={() => go(`/admin/appointments/${a.id}`)} c="flex items-center gap-2 px-3 text-sm hide" ink={a.pendingCancellationApproval && a.status === 'CONFIRMED' ? '#1c1304' : '#fff'}
                  s={{ position: 'absolute', borderRadius: 12, top: y(a.startTime) + 2, height: Math.max(34, y(a.endTime) - y(a.startTime) - 4), start: `${((lane.get(a.id) ?? 0) / count) * 100}%`, width: `${100 / count - (count > 1 ? 1 : 0)}%`, backgroundColor: colour(a) }}>
                  <T c="font-semibold flex-none" maxFontSizeMultiplier={1.1}>{ltr(a.startTime)}</T><T c="font-semibold truncate" s={{ maxWidth: '60%' }} maxFontSizeMultiplier={1.1}>{fullName(a.customer)}</T><T c="flex-1 truncate opacity-90" maxFontSizeMultiplier={1.1}>{itemName(a.item, lang)}</T>
                  {a.recurringSeriesId && <Icon n="repeat" s={15} />}
                </B>
              ))}
            </View>
          </View>
        )}
      </Body>
      {jumping && <Jump at={jumping} lang={lang} date={date} onClose={() => setJumping(null)} onPick={(d) => { setDate(d); setJumping(null) }} />}
      {changing && <DateSheet key={date} lang={lang} date={date} onClose={() => setChanging(false)} />}
      {hour && <HourSheet lang={lang} date={date} time={hour} closes={hours && hours.endTime > hour ? hours.endTime : hhmm(Math.min(to * 60, 1439))} onBook={() => { setAdding({ time: hour }); setHour(null) }} onClose={() => setHour(null)} />}
      {info && <TimeInfoCard at={info.at} lang={lang} date={date} info={info} onHours={() => go('/admin/schedule')} onClose={() => setInfo(null)} />}
      {adding && <NewAppointment lang={lang} defaultDate={date} defaultTime={adding.time} onClose={() => setAdding(null)} />}
    </Screen>
  )
}

// Any day, and with it its week, in two taps. Days with bookings have a dot.
function Jump({ at, lang, date, onPick, onClose }: { at: At; lang: string; date: string; onPick: (d: string) => void; onClose: () => void }) {
  const [month, setMonth] = useState(() => startOfMonth(parseISO(date)))
  const { data: change } = useChange(), { colour: special } = useSpecialColour(change?.presetId)
  const { data = [] } = useRange(iso(month), iso(endOfMonth(month)))
  return (
    <Pop wide at={at} label={tr(lang, 'goToDay')} onClose={onClose}>
      <DatePick lang={lang} value={date} week tint={{ colour: special, on: (d) => isSpecialDay(d, change) }} marked={new Set(data.map((a) => a.date.slice(0, 10)))} onMonth={setMonth} onPick={onPick}>
        <B c="a-btn soft flex-1" onPress={() => onPick(iso(addDays(new Date(), 7)))}>{tr(lang, 'nextWeek')}</B>
      </DatePick>
    </Pop>
  )
}
