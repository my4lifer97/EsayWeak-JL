import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, useWindowDimensions, View, type ViewStyle } from 'react-native'
import Moving, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

const IPHONE = Platform.OS === 'ios'

// Tells how much of the screen the iPhone's keyboard is about to cover, once for every change. Asked again after a
// moment, because a keyboard that was already up when this began says nothing.
function useCovers(tell: (covers: number) => void) {
  const { height } = useWindowDimensions(), latest = useRef(tell), last = useRef(0)
  useLayoutEffect(() => { latest.current = tell })
  useEffect(() => {
    if (!IPHONE) return
    const put = (screenY?: number) => {
      const covers = screenY ? Math.max(0, Math.round(height - screenY)) : 0
      if (covers !== last.current) { last.current = covers; latest.current(covers) }
    }
    const check = () => put(Keyboard.isVisible() ? Keyboard.metrics()?.screenY : undefined)
    const subs = [
      ...(['keyboardWillShow', 'keyboardWillChangeFrame', 'keyboardDidShow'] as const).map((name) => Keyboard.addListener(name, (e) => put(e.endCoordinates.screenY))),
      Keyboard.addListener('keyboardWillHide', () => put()), Keyboard.addListener('keyboardDidHide', check),
    ]
    const timer = setTimeout(check, 700)
    return () => { clearTimeout(timer); subs.forEach((s) => s.remove()) }
  }, [height])
}
export function useKeyboard() {
  const [covers, setCovers] = useState(0)
  useCovers(setCovers)
  return covers
}

// The iPhone keyboard's own movement (the curve Reanimated measured), begun a little ahead: the news of it comes a
// frame or two late, and what stands on the keyboard must not be behind it.
const AHEAD = 0.06
function curve(t: number) {
  'worklet'
  if (t <= 0) return 0
  const x = Math.min(1, t + AHEAD), y = 1 - x
  return 1 - Math.pow(y, 4.62) - 2.44 * x * Math.pow(y, 9.82) - 0.22 * x * x * Math.pow(y, 2.09)
}
const MOVE = { duration: 480, easing: curve, reduceMotion: ReduceMotion.System }

let sheets = 0
// A sheet says it is open, so that the screen behind it stays still when the keyboard comes for the sheet.
export function useHoldBehind() {
  useLayoutEffect(() => { sheets++; return () => { sheets-- } }, [])
}

type LiftProps = { children: ReactNode; style?: ViewStyle; off?: boolean; sheet?: boolean; less?: number; through?: boolean }
// Holds its content above the keyboard and moves together with it. `less`: empty space at the content's end that may stay
// under the keyboard. LayoutAnimation is not used: begun again half way (the screen behind began one too), it threw the sheet back.
export function Lift(props: LiftProps) {
  if (IPHONE && !props.off) return <Moved {...props} />
  const { children, style, through } = props
  if (Platform.OS === 'android' && !props.off) return <KeyboardAvoidingView behavior="padding" pointerEvents={through ? 'box-none' : 'auto'} style={style}>{children}</KeyboardAvoidingView>
  return <View pointerEvents={through ? 'box-none' : 'auto'} style={style}>{children}</View>
}
function Moved({ children, style, sheet, less = 0, through }: LiftProps) {
  const up = useSharedValue(0)
  useCovers((covers) => {
    if (covers && !sheet && sheets) return
    up.value = withTiming(Math.max(0, covers - less), MOVE)
  })
  const pad = useAnimatedStyle(() => ({ paddingBottom: up.value }))
  return <Moving.View pointerEvents={through ? 'box-none' : 'auto'} style={[style, pad]}>{children}</Moving.View>
}
