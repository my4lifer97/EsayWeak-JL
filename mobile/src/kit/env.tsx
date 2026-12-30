import { createContext, useContext } from 'react'
import type { Side } from '../util'

// What a screen passes down to everything on it, also to its sheets and menus, which are drawn elsewhere.
// sat, sab: the phone's own bars at the top and bottom. focused: false while another screen covers it.
export type Env = { side: Side; lang: string; rtl: boolean; sat: number; sab: number; focused: boolean; sheet: boolean }
export const EnvCtx = createContext<Env>({ side: 'customer', lang: 'HE', rtl: true, sat: 0, sab: 0, focused: true, sheet: false })
export const useEnv = () => useContext(EnvCtx)
