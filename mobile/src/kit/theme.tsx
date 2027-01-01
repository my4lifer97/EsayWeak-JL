import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import * as SystemUI from 'expo-system-ui'

const shared = { danger: '#b3362a', art: '#19628f', calAsk: '#f2b53c', calRec: '#8a4b6b' }
const light = {
  ...shared, dark: false,
  accent: '#1c6fa3', onAccent: '#ffffff', ac: '#19628f', bg: 'rgb(245,248,250)', bg0: 'rgba(245,248,250,0)', surface: 'rgb(255,255,255)', surface75: 'rgba(255,255,255,.75)', surface92: 'rgba(255,255,255,.96)', surface50: 'rgba(255,255,255,.5)',
  ink: 'rgb(23,32,39)', muted: 'rgb(82,99,112)', line: 'rgb(223,231,236)', up: '#e6edf1', rule: '#d7dfe5', edge: '#7a8c99', off: '#62707a',
  g1: '#cee3f3', g2: '#dbeef9', g3: '#dfeaf1', star: '#b87708', ask: '#744c00', askBg: '#fbedce', ok: '#1b5e41', okBg: '#d6efe2', red: '#b3362a', cal: '#19628f', calDone: '#5f6d77',
  green: '#3f7d2c', blue: '#147c8f', pink: '#b23a74', gold: '#96690a', markA: '#1c6fa3', markB: '#172027', onAccent16: 'rgba(255,255,255,.16)', lift: '0px 6px 20px rgba(43,67,85,.11)',
}
export type Colors = typeof light
const dark: Colors = {
  ...shared, dark: true,
  accent: '#7cc4ee', onAccent: '#0b2130', ac: '#93cff2', bg: 'rgb(14,19,22)', bg0: 'rgba(14,19,22,0)', surface: 'rgb(34,45,54)', surface75: 'rgba(34,45,54,.75)', surface92: 'rgba(34,45,54,.96)', surface50: 'rgba(34,45,54,.5)',
  ink: 'rgb(239,243,245)', muted: 'rgb(167,180,190)', line: 'rgb(43,57,67)', up: '#2f3e49', rule: '#3d505e', edge: '#6c7e8c', off: '#a2aeb7',
  g1: '#1e3443', g2: '#1a2f3c', g3: '#19252e', star: '#f2b53c', ask: '#f5c768', askBg: '#4d4028', ok: '#a9e5c5', okBg: '#1d4a3a', red: '#ff9c8f', cal: '#29648e', calDone: '#3d464c',
  green: '#8fcf73', blue: '#5fcbdd', pink: '#f08bb9', gold: '#f2b53c', markA: '#7cc4ee', markB: '#eff3f5', onAccent16: 'rgba(11,33,48,.16)', lift: '0px 6px 20px rgba(0,0,0,.22)',
}
export type Theme = 'light' | 'dark'
const Ctx = createContext<{ theme: Theme; C: Colors; toggleTheme: () => void }>({ theme: 'dark', C: dark, toggleTheme: () => {} })

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Until one is chosen in the app it goes with the phone.
  const phone = useColorScheme() === 'light' ? 'light' : 'dark'
  const [chosen, setChosen] = useState(() => localStorage.getItem('theme') as Theme | null)
  const theme = chosen ?? phone
  const C = theme === 'dark' ? dark : light
  // Behind the screens while they slide.
  useEffect(() => { void SystemUI.setBackgroundColorAsync(theme === 'dark' ? '#0e1316' : '#f5f8fa').catch(() => {}) }, [theme])
  const value = useMemo(() => ({ theme, C, toggleTheme: () => { const to = theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('theme', to); setChosen(to) } }), [theme, C])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
export const useTheme = () => useContext(Ctx)
export const useColors = () => useContext(Ctx).C

// "#1c6fa3" at 15%.
export const fade = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`
