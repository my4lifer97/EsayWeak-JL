import { Children, createContext, useContext, useMemo, useRef, type ReactNode, type Ref } from 'react'
import { Platform, Pressable, Text, View, type GestureResponderEvent, type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewProps, type ViewStyle } from 'react-native'
import { cls, type Cls } from './css'
import { useEnv } from './env'
import type { At } from './refs'
import { useColors } from './theme'

const web = Platform.OS === 'web'
const FONTS: Record<string, string> = { 400: 'Rubik_400Regular', 500: 'Rubik_500Medium', 600: 'Rubik_600SemiBold', 700: 'Rubik_700Bold' }
export const fontOf = (weight: TextStyle['fontWeight']) => FONTS[String(weight ?? 400)] ?? FONTS[400]

// Text styles pass down to the words inside, as on a web page: a button says its colour once.
const Words = createContext<TextStyle | null>(null)
const InText = createContext(false)

export function useCls(c: string): Cls { return cls(c, useColors(), useEnv().sheet) }
export function useInk(): string { const C = useColors(); return (useContext(Words)?.color as string | undefined) ?? C.ink }

function Inked({ text, children }: { text: TextStyle; children: ReactNode }) {
  const around = useContext(Words)
  const value = useMemo(() => ({ ...around, ...text }), [around, text])
  return <Words.Provider value={value}>{children}</Words.Provider>
}
// Loose words in a box become Text.
const worded = (children: ReactNode) => Children.map(children, (x) => (typeof x === 'string' || typeof x === 'number' ? <T>{x}</T> : x))

export type VProps = Omit<ViewProps, 'style'> & { c?: string; s?: StyleProp<ViewStyle>; ink?: string; ref?: Ref<At> }
export function V({ c = '', s, ink, children, ...rest }: VProps) {
  const k = useCls(c)
  const inside = worded(children)
  const text = useMemo(() => (ink ? { ...k.text, color: ink } : k.text), [ink, k.text])
  return <View {...rest} style={[k.view, s]}>{k.inks || ink ? <Inked text={text}>{inside}</Inked> : inside}</View>
}

type Props = Omit<TextProps, 'style'> & { c?: string; s?: StyleProp<TextStyle>; ink?: string; ltr?: boolean; auto?: boolean }
// auto: someone's own words, read in their own direction but kept on the screen's side.
export function T({ c = '', s, ink, ltr, auto, children, ...rest }: Props) {
  const C = useColors(), { rtl } = useEnv()
  const k = useCls(c)
  const around = useContext(Words), nested = useContext(InText)
  const own: TextStyle = ink ? { ...k.text, color: ink } : k.text
  const all: TextStyle = nested ? own : { color: C.ink, fontSize: 16, fontWeight: '400', ...around, ...own }
  const { fontWeight, lineHeight, textAlign, ...look } = all
  const style: { -readonly [K in keyof TextStyle]: TextStyle[K] } = { ...look }
  if (!nested || fontWeight) style.fontFamily = fontOf(fontWeight)
  let dir: 'ltr' | 'rtl' | 'auto' | undefined
  if (!nested) {
    style.lineHeight = Math.round((all.fontSize ?? 16) * (lineHeight ?? 1.3))
    style.flexShrink = 1
    dir = auto ? 'auto' : ltr ? 'ltr' : rtl ? 'rtl' : 'ltr'
    // On a phone 'left' is the side where this screen's lines start; a browser takes it as it is.
    const end = textAlign === 'right'
    style.textAlign = textAlign === 'center' ? 'center' : web ? (end === rtl ? 'left' : 'right') : end ? 'right' : 'left'
    if (!web) style.writingDirection = dir
  }
  const node = (
    <Text {...(web && dir ? { dir } : null)} numberOfLines={k.one ? 1 : undefined} maxFontSizeMultiplier={1.35} {...rest} style={[style, k.view as TextStyle, s]}>{children}</Text>
  )
  return nested ? node : <InText.Provider value={true}>{node}</InText.Provider>
}

export type BProps = Omit<PressableProps, 'style' | 'onPress' | 'children'> & {
  c?: string; s?: StyleProp<ViewStyle>; ink?: string; label?: string; on?: boolean; flat?: boolean; children?: ReactNode
  // Gets the button itself, for a menu that opens beside it.
  onPress?: (at: At) => void
}
export function B({ c = '', s, ink, label, on, flat, children, onPress, disabled, role = 'button', ...rest }: BProps) {
  const ref = useRef<At>(null)
  const k = useCls(on ? `${c} on` : c)
  const text = useMemo(() => (ink ? { ...k.text, color: ink } : k.text), [ink, k.text])
  const inside = worded(children)
  const big = /\ba-(btn|ic|chip|slot|day|card)\b/.test(c)
  return (
    <Pressable ref={ref} accessibilityRole={undefined} role={role} aria-label={label} aria-selected={on} aria-disabled={!!disabled} disabled={disabled} {...rest}
      onPress={onPress && ((e: GestureResponderEvent) => { e.stopPropagation?.(); if (ref.current) onPress(ref.current) })}
      style={({ pressed }) => [k.view, s, !!disabled && /\ba-btn\b/.test(c) && { opacity: 0.45 }, pressed && !flat && { opacity: 0.7, transform: big ? [{ scale: 0.97 }] : undefined }]}>
      {k.inks || ink ? <Inked text={text}>{inside}</Inked> : inside}
    </Pressable>
  )
}

// Cells of the same width, `n` to a line.
export function Grid({ n, gap = 8, children, c }: { n: number; gap?: number; children: ReactNode; c?: string }) {
  const cells = Children.toArray(children)
  const lines = Array.from({ length: Math.ceil(cells.length / n) }, (_, i) => cells.slice(i * n, i * n + n))
  return (
    <V c={c} s={{ gap }}>
      {lines.map((line, i) => (
        <View key={i} style={{ flexDirection: 'row', gap }}>
          {Array.from({ length: n }, (_, j) => <View key={j} style={{ flex: 1, minWidth: 0 }}>{line[j]}</View>)}
        </View>
      ))}
    </V>
  )
}

// Kept in one piece and in its own direction inside a sentence: a time or phone number, a name.
export const ltr = (text: string | number) => `\u2066${text}\u2069`
export const bdi = (text: string | number | null | undefined) => `\u2068${text ?? ''}\u2069`
