import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { dirOf, EnvCtx, useEnv } from '../kit/env'

// Words are read from the side of the language they are written in: that of their first letter.
export const readsRtl = (text: string) => /^[^A-Za-z\u00C0-\u024F\u0590-\u08FF]*[\u0590-\u08FF]/.test(text)

// A part of the screen that keeps its own side, whatever the app's language. The business's name on its posts and
// comments is always on the left (owner, 2027-01-01).
export function Lean({ rtl = false, s, children }: { rtl?: boolean; s?: StyleProp<ViewStyle>; children: ReactNode }) {
  const env = useEnv()
  return <EnvCtx.Provider value={{ ...env, rtl }}><View {...dirOf(rtl)} style={[{ direction: rtl ? 'rtl' : 'ltr' }, s]}>{children}</View></EnvCtx.Provider>
}
