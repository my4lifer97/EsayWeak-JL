import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { addMonths, format, getDaysInMonth, isValid, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { dateLocale } from '../lib/dateLocale'
import { openInItsApp } from '../lib/native'
import { tr } from '../strings'
import { B, Grid, T, V } from './box'
import { dirOf, useEnv } from './env'
import Icon from './icons'
import { Menu, Pop, toast, type MenuItem } from './overlay'
import { useChecked } from './ui'
import type { At } from './refs'
import { fade, useColors } from './theme'

// The app's own date, time, list and share windows, in place of the phone's.

type DatePickProps = {
  lang: string; value: string; min?: string; max?: string; canClear?: boolean; onPick: (v: string) => void
  // For the owner's calendar: the chosen day's whole week is marked, and so are the days with bookings.
  week?: boolean; marked?: Set<string>; tint?: { colour: string; on: (day: string) => boolean }; onMonth?: (first: Date) => void; children?: ReactNode
}
export function DatePick({ lang, value, min = '', max = '', canClear, onPick, week, marked, tint, onMonth, children }: DatePickProps) {
  const C = useColors()
  const today = format(new Date(), 'yyyy-MM-dd')
  const [month, setMonth] = useState(() => {
    const at = parseISO(value || (min > today ? min : today))
    return startOfMonth(isValid(at) ? at : new Date())
  })
  const go = (by: number) => { const to = addMonths(month, by); setMonth(to); onMonth?.(to) }
  const chosenWeek = week && value ? format(startOfWeek(parseISO(value)), 'yyyy-MM-dd') : ''
  const locale = dateLocale(lang), ym = format(month, 'yyyy-MM')
  const allowed = (d: string) => (!min || d >= min) && (!max || d <= max)
  const first = !!min && ym <= min.slice(0, 7), last = !!max && ym >= max.slice(0, 7)
  return (
    <>
      <V c="flex items-center">
        <B c="a-ic -ms-3" s={{ opacity: first ? 0.35 : 1 }} label={tr(lang, 'monthBefore')} disabled={first} onPress={() => go(-1)}><Icon n="back" flip /></B>
        <T c="flex-1 text-center font-semibold text-[17px]">{format(month, 'LLLL yyyy', { locale })}</T>
        <B c="a-ic -me-3" s={{ opacity: last ? 0.35 : 1 }} label={tr(lang, 'monthAfter')} disabled={last} onPress={() => go(1)}><Icon n="next" flip /></B>
      </V>
      <Grid n={7} gap={2}>
        {/* 4 January 2026 was a Sunday. */}
        {[0, 1, 2, 3, 4, 5, 6].map((n) => <T key={`d${n}`} c="text-[13px] text-muted text-center py-1">{format(new Date(2026, 0, 4 + n), 'EEEEE', { locale })}</T>)}
        {Array.from({ length: month.getDay() }, (_, i) => <View key={`e${i}`} />)}
        {Array.from({ length: getDaysInMonth(month) }, (_, i) => {
          const day = `${ym}-${String(i + 1).padStart(2, '0')}`, on = day === value
          const wk = !!chosenWeek && format(startOfWeek(parseISO(day)), 'yyyy-MM-dd') === chosenWeek
          return (
            <B key={day} c={`a-cald ${day === today ? 'now' : ''} ${wk ? 'wk' : ''}`} on={on} ink={tint?.on(day) && !on ? tint.colour : undefined} s={[tint?.on(day) && { backgroundColor: on ? tint.colour : fade(tint.colour, 0.18) }, !allowed(day) && { opacity: 0.35 }]} disabled={!allowed(day)} label={format(parseISO(day), 'd MMMM yyyy', { locale })} onPress={() => onPick(day)}>
              <T maxFontSizeMultiplier={1.1}>{i + 1}</T>{marked?.has(day) && <View style={{ position: 'absolute', bottom: 5, width: 5, height: 5, borderRadius: 3, backgroundColor: on ? C.onAccent : C.ac }} />}
            </B>
          )
        })}
      </Grid>
      <V c="flex gap-3">
        {!!value && canClear && <B c="a-btn soft flex-1" onPress={() => onPick('')}>{tr(lang, 'clearIt')}</B>}
        {allowed(today) && <B c="a-btn soft flex-1" onPress={() => onPick(today)}>{tr(lang, 'today')}</B>}
        {children}
      </V>
    </>
  )
}

const two = (n: number) => String(n).padStart(2, '0')
export function TimePick({ lang, value, onPick }: { lang: string; value: string; onPick: (v: string) => void }) {
  const [hour, setHour] = useState(() => (value ? Number(value.slice(0, 2)) : 9))
  const [minute, setMinute] = useState(() => (value ? Number(value.slice(3, 5)) : 0))
  function step(by: number) {
    const at = (hour * 60 + minute + by + 1440) % 1440
    setHour(Math.floor(at / 60)); setMinute(at % 60)
  }
  const grid = (label: 'hourL' | 'minuteL', options: number[], now: number, set: (n: number) => void) => (
    <View>
      <T c="a-label">{tr(lang, label)}</T>
      <View {...dirOf(false)} style={{ direction: 'ltr' }}><Grid n={6} gap={6}>{options.map((n) => <B key={n} c="a-clock" on={n === now} onPress={() => set(n)}>{two(n)}</B>)}</Grid></View>
    </View>
  )
  return (
    <>
      <V {...dirOf(false)} c="flex items-center justify-center gap-4" s={{ direction: 'ltr' }}>
        <B c="a-ic a-step" label={tr(lang, 'minuteLess')} onPress={() => step(-1)}>−</B>
        <T ltr c="text-[40px] leading-tight font-bold tabular-nums">{two(hour)}:{two(minute)}</T>
        <B c="a-ic a-step" label={tr(lang, 'minuteMore')} onPress={() => step(1)}>+</B>
      </V>
      {grid('hourL', Array.from({ length: 24 }, (_, n) => n), hour, setHour)}
      {grid('minuteL', Array.from({ length: 12 }, (_, n) => n * 5), minute, setMinute)}
      <B c="a-btn lg" onPress={() => onPick(`${two(hour)}:${two(minute)}`)}>{tr(lang, 'doneB')}</B>
    </>
  )
}

type PickFieldProps = { label: string; value: string; onChange: (v: string) => void; required?: boolean; disabled?: boolean; hideLabel?: boolean }
function Face({ label, hideLabel, text, empty, icon, bad, disabled, onPress }: { label: string; hideLabel?: boolean; text: string; empty: boolean; icon: 'cal' | 'clock' | 'next'; bad?: boolean; disabled?: boolean; onPress: (at: At) => void }) {
  const C = useColors()
  return (
    <View>
      {!hideLabel && <T c="a-label">{label}</T>}
      <B c="a-input flex items-center gap-2" s={{ paddingEnd: 12, ...(bad && { borderColor: C.red }) }} label={`${label}: ${text}`} disabled={disabled} onPress={onPress}>
        <T c={`flex-1 truncate ${empty ? 'text-muted' : ''}`}>{text}</T><Icon n={icon} s={20} color="#7f8b96" style={icon === 'next' ? { transform: [{ rotate: '90deg' }] } : undefined} />
      </B>
    </View>
  )
}
export function DateField({ label, value, onChange, required, min, max, disabled, hideLabel }: PickFieldProps & { min?: string; max?: string }) {
  const { lang } = useEnv()
  const [at, setAt] = useState<At | null>(null)
  const { bad, clear } = useChecked(label, value, { required })
  return (
    <>
      <Face label={label} hideLabel={hideLabel} icon="cal" bad={bad} disabled={disabled} empty={!value} text={value ? format(parseISO(value), 'd MMM yyyy', { locale: dateLocale(lang) }) : tr(lang, 'pickDate')} onPress={setAt} />
      {at && <Pop wide at={at} label={label} onClose={() => setAt(null)}><DatePick lang={lang} value={value} min={min} max={max} canClear={!required} onPick={(v) => { setAt(null); clear(); onChange(v) }} /></Pop>}
    </>
  )
}
export function TimeField({ label, value, onChange, required, disabled, hideLabel }: PickFieldProps) {
  const { lang } = useEnv()
  const [at, setAt] = useState<At | null>(null)
  const { bad, clear } = useChecked(label, value, { required })
  return (
    <>
      <Face label={label} hideLabel={hideLabel} icon="clock" bad={bad} disabled={disabled} empty={!value} text={value || tr(lang, 'pickTime')} onPress={setAt} />
      {at && <Pop wide at={at} label={label} onClose={() => setAt(null)}><TimePick lang={lang} value={value} onPick={(v) => { setAt(null); clear(); onChange(v) }} /></Pop>}
    </>
  )
}
export type Option = { value: string; label: string; disabled?: boolean }
export function Select({ label, value, onChange, options, prompt, required, disabled, hideLabel }: PickFieldProps & { options: Option[]; prompt?: string }) {
  const { lang } = useEnv()
  const [at, setAt] = useState<At | null>(null)
  const { bad, clear } = useChecked(label, value, { required })
  const now = options.find((o) => o.value === value)
  return (
    <>
      <Face label={label} hideLabel={hideLabel} icon="next" bad={bad} disabled={disabled} empty={!now} text={now?.label ?? prompt ?? tr(lang, 'pickAny')} onPress={setAt} />
      {at && <Menu at={at} label={label} onClose={() => setAt(null)} items={options.map((o) => ({ key: o.value, title: o.label, on: o.value === value, disabled: o.disabled, onClick: () => { clear(); onChange(o.value) } }))} />}
    </>
  )
}

// The ways to share a link, out of the button that asked for them.
export function useShare(lang: string): [(at: At, url: string, title: string) => void, ReactNode] {
  const [what, setWhat] = useState<{ at: At; url: string; title: string } | null>(null)
  return [(at, url, title) => setWhat({ at, url, title }), what && <Menu at={what.at} label={tr(lang, 'shareLink')} onClose={() => setWhat(null)} items={shareItems(lang, what.url, what.title)} />]
}
function shareItems(lang: string, url: string, title: string): MenuItem[] {
  const text = encodeURIComponent(`${title}\n${url}`), link = encodeURIComponent(url)
  const go = (to: string) => () => openInItsApp(to)
  async function copy() { try { await Clipboard.setStringAsync(url); toast(tr(lang, 'copied')) } catch { toast(url) } }
  return [
    { icon: 'doc', title: tr(lang, 'copyLink'), onClick: () => void copy() },
    { icon: 'chat', title: 'WhatsApp', onClick: go(`https://wa.me/?text=${text}`) },
    { icon: 'phone', title: tr(lang, 'viaSms'), onClick: go(`sms:&body=${text}`) },
    { icon: 'mail', title: tr(lang, 'viaMail'), onClick: go(`mailto:?subject=${encodeURIComponent(title)}&body=${link}`) },
    { icon: 'globe', title: 'Facebook', onClick: go(`https://www.facebook.com/sharer/sharer.php?u=${link}`) },
  ]
}
