import { useSyncExternalStore } from 'react'
import { emit, on } from '../lib/bus'
import { localToday } from '../lib/localDate'
import { useColors } from '../kit/theme'
import type { PresetSchedule } from './types'

// What the app itself remembers about special hours, on this phone: the colour of each one, and which one was last
// made the usual week. The server has no place for either.

// [light, dark]. None of them is a colour the calendar already uses for a booking.
export const SPECIAL_COLOURS = {
  violet: ['#6b4fc4', '#b9a6ff'], turquoise: ['#0f7c82', '#5fd0d0'], green: ['#3f7d2c', '#8fcf73'], pink: ['#b23a74', '#f08bb9'], orange: ['#b4531a', '#ffab73'],
} as const
export type SpecialColour = keyof typeof SPECIAL_COLOURS
const isColour = (c: string | null): c is SpecialColour => !!c && c in SPECIAL_COLOURS

const useKept = (key: string) => useSyncExternalStore((run) => on('special', run), () => localStorage.getItem(key), () => null)
function keep(key: string, value: string) { localStorage.setItem(key, value); emit('special') }

const colourKey = (presetId?: string) => `specialColour:${presetId ?? ''}`
export const setSpecialColour = (presetId: string, colour: SpecialColour) => keep(colourKey(presetId), colour)
export function useSpecialColour(presetId?: string) {
  const { dark } = useColors(), kept = useKept(colourKey(presetId))
  const name: SpecialColour = isColour(kept) ? kept : 'violet'
  return { name, colour: SPECIAL_COLOURS[name][dark ? 1 : 0] }
}

const usualKey = (slug?: string) => `usualFrom:${slug ?? ''}`
export const rememberUsual = (slug: string | undefined, name: string) => keep(usualKey(slug), name)
export const useUsualFrom = (slug?: string) => useKept(usualKey(slug))

// `day` is "yyyy-MM-dd".
export const isSpecialDay = (day: string, change: PresetSchedule | null | undefined) => !!change && day >= change.startDate.slice(0, 10) && day <= change.endDate.slice(0, 10)
export const isRunning = (change: PresetSchedule) => change.applied || isSpecialDay(localToday(), change)
