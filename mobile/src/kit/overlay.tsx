import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { AccessibilityInfo, Animated, BackHandler, Easing, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View, type LayoutRectangle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { emit, on } from '../lib/bus'
import { tr } from '../strings'
import { B, T, V } from './box'
import { dirOf, EnvCtx, useEnv } from './env'
import Icon, { type IconName } from './icons'
import type { At, Scroller } from './refs'
import { useColors } from './theme'

// Sheets, menus and messages are drawn over the whole app by one Host, not where they are written.

type Entry = { id: string; node: ReactNode; close: () => void }
let entries: Entry[] = []
const watchers = new Set<() => void>()
const changed = () => { entries = [...entries]; watchers.forEach((w) => w()) }
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w) } }

// Asked by the Android back button before it leaves the screen.
function closeNewest() {
  const last = entries.at(-1)
  if (last) last.close()
  return !!last
}

export function Portal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const id = useId(), env = useEnv()
  const latest = useRef(onClose)
  useLayoutEffect(() => { latest.current = onClose })
  const shown = env.focused
  const node = <EnvCtx.Provider value={env}>{children}</EnvCtx.Provider>
  useLayoutEffect(() => {
    if (!shown) return
    const at = entries.find((e) => e.id === id)
    if (at) at.node = node
    else entries.push({ id, node, close: () => latest.current() })
    changed()
  })
  useLayoutEffect(() => () => { entries = entries.filter((e) => e.id !== id); changed() }, [id, shown])
  // Another screen opened from here: it is done with.
  useEffect(() => { if (!shown) latest.current() }, [shown])
  return null
}

export function OverlayHost() {
  const all = useSyncExternalStore(watch, () => entries, () => entries)
  const some = all.length > 0
  useEffect(() => {
    if (!some) return
    const sub = BackHandler.addEventListener('hardwareBackPress', closeNewest)
    return () => sub.remove()
  }, [some])
  // Left to right here on purpose: menus are placed by the screen's own left and top. What is inside turns by its language.
  return <View {...dirOf(false)} style={[StyleSheet.absoluteFill, { direction: 'ltr' }]} pointerEvents="box-none">{all.map((e) => <View key={e.id} style={StyleSheet.absoluteFill} pointerEvents="box-none">{e.node}</View>)}<ToastHost /></View>
}

let still = false
void AccessibilityInfo.isReduceMotionEnabled().then((v) => { still = v }).catch(() => {})
function useRise() {
  const [at] = useState(() => new Animated.Value(still ? 1 : 0))
  useEffect(() => { Animated.timing(at, { toValue: 1, duration: 190, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start() }, [at])
  return at
}

// Scrolls so that the field being typed in is not under the keyboard.
export function useFieldInView() {
  const box = useRef<Scroller>(null), y = useRef(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const look = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const field = TextInput.State.currentlyFocusedInput?.() as unknown as At | null
        const view = box.current as unknown as At | null
        if (!field || !view || !Keyboard.isVisible()) return
        view.measureInWindow((_, top, __, height) => field.measureInWindow((_x, fy, _w, fh) => {
          const over = fy + fh + 24 - (top + height), under = top + 24 - fy
          if (over > 0) box.current?.scrollTo({ y: y.current + Math.min(over, fy - top - 24), animated: true })
          else if (under > 0) box.current?.scrollTo({ y: Math.max(0, y.current - under), animated: true })
        }))
      }, 80)
    }
    const subs = [Keyboard.addListener('keyboardDidShow', look)], off = on('field-focus', look)
    return () => { clearTimeout(timer); subs.forEach((s) => s.remove()); off() }
  }, [])
  return { box, y }
}

// How much of the screen the iPhone's keyboard covers. Asked again after a moment, because one that was already moving
// when the sheet opened says nothing. Android is left to KeyboardAvoidingView.
const IPHONE = Platform.OS === 'ios'
function useKeyboard() {
  const { height } = useWindowDimensions(), [covers, setCovers] = useState(0)
  useEffect(() => {
    if (!IPHONE) return
    const put = (screenY?: number) => setCovers(screenY ? Math.max(0, height - screenY) : 0)
    const check = () => put(Keyboard.isVisible() ? Keyboard.metrics()?.screenY : undefined)
    const subs = [
      ...(['keyboardWillShow', 'keyboardWillChangeFrame', 'keyboardDidShow'] as const).map((name) => Keyboard.addListener(name, (e) => { Keyboard.scheduleLayoutAnimation(e); put(e.endCoordinates.screenY) })),
      Keyboard.addListener('keyboardWillHide', (e) => { Keyboard.scheduleLayoutAnimation(e); put() }), Keyboard.addListener('keyboardDidHide', check),
    ]
    const timer = setTimeout(check, 700)
    return () => { clearTimeout(timer); subs.forEach((s) => s.remove()) }
  }, [height])
  return covers
}

// KeyboardAvoidingView sets the padding below it itself, also when it is switched off, so the iPhone gets a plain view.
const Lift = (IPHONE ? View : KeyboardAvoidingView) as typeof KeyboardAvoidingView

// A sheet from the bottom: forms, and questions that can't be undone. `foot` stays in reach under a long one.
export function Sheet({ title, children, onClose, foot }: { title?: string; children: ReactNode; onClose: () => void; foot?: ReactNode }) {
  return <Portal onClose={onClose}><SheetBox title={title} onClose={onClose} foot={foot}>{children}</SheetBox></Portal>
}
function SheetBox({ title, children, onClose, foot }: { title?: string; children: ReactNode; onClose: () => void; foot?: ReactNode }) {
  const env = useEnv(), C = useColors(), up = useRise(), { height } = useWindowDimensions(), insets = useSafeAreaInsets()
  const { box, y } = useFieldInView(), covers = useKeyboard(), low = covers ? 0 : insets.bottom
  const inner = useMemo(() => ({ ...env, sheet: true }), [env])
  useEffect(() => { Keyboard.dismiss() }, [])
  return (
    <EnvCtx.Provider value={inner}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.6)', opacity: up }]}><Pressable style={{ flex: 1 }} onPress={onClose} aria-label={tr(env.lang, 'close')} /></Animated.View>
      <Lift behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', ...(IPHONE && { paddingBottom: covers }) }} pointerEvents="box-none">
        <Animated.View {...dirOf(env.rtl)} aria-modal role="dialog" aria-label={title} style={{ direction: env.rtl ? 'rtl' : 'ltr', width: '100%', maxWidth: 520, flexShrink: 1, maxHeight: Math.min(height * 0.88, height - covers - insets.top - 8), borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: C.surface, opacity: up, transform: [{ translateY: up.interpolate({ inputRange: [0, 1], outputRange: [48, 0] }) }] }}>
          <V c="flex items-center px-5 pt-3 min-h-[56px]">
            <T role="heading" c="flex-1 text-[22px] font-bold">{title}</T>
            <B c="a-ic -me-3" label={tr(env.lang, 'close')} onPress={onClose}><Icon n="x" /></B>
          </V>
          <ScrollView ref={box} onScroll={(e) => { y.current = e.nativeEvent.contentOffset.y }} scrollEventThrottle={32} style={{ flexShrink: 1, flexGrow: 0 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingHorizontal: 20, paddingTop: 8, paddingBottom: foot ? 8 : 24 + low }}>{children}</ScrollView>
          {foot && <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: (covers ? 12 : 24) + low }}>{foot}</View>}
        </Animated.View>
      </Lift>
    </EnvCtx.Provider>
  )
}

// A small card that grows out of what was tapped (`at`) and stays beside it: below, above, or as near as the screen allows.
const PopLabel = createContext('')
type PopProps = { at: At; label: string; children: ReactNode; onClose: () => void; wide?: boolean; tall?: number }
export function Pop(props: PopProps) { return <Portal onClose={props.onClose}><PopBox {...props} /></Portal> }
function PopBox({ at, label, children, onClose, wide, tall }: PopProps) {
  const env = useEnv(), C = useColors(), up = useRise(), win = useWindowDimensions(), insets = useSafeAreaInsets()
  const inner = useMemo(() => ({ ...env, sheet: true }), [env])
  const [a, setA] = useState<LayoutRectangle | null>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const look = useCallback(() => at.measureInWindow((x, y, width, height) => setA({ x, y, width, height })), [at])
  useEffect(() => {
    Keyboard.dismiss()
    look()
    // The keyboard going away moves the button.
    const sub = Keyboard.addListener('keyboardDidHide', look)
    return () => sub.remove()
  }, [look])
  const top = 12 + insets.top, bottom = win.height - 12 - insets.bottom, w = size?.width ?? 0, h = size?.height ?? 0
  const right = !!a && a.x + a.width / 2 > win.width / 2
  const above = !!a && a.y + a.height + 6 + h > bottom && a.y - 6 - h >= top
  const left = a ? Math.max(12, Math.min(right ? a.x + a.width - w : a.x, win.width - 12 - w)) : 0
  const y = a ? Math.max(top, Math.min(above ? a.y - 6 - h : a.y + a.height + 6, bottom - h)) : 0
  return (
    <EnvCtx.Provider value={inner}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} aria-label={tr(env.lang, 'close')} />
      <Animated.View {...dirOf(env.rtl)} aria-label={label} role={wide ? 'dialog' : 'menu'}
        onLayout={(e) => { const { width, height } = e.nativeEvent.layout; setSize({ width, height }) }}
        style={{ position: 'absolute', left, top: y, direction: env.rtl ? 'rtl' : 'ltr', ...(wide ? { width: Math.min(340, win.width - 24) } : { minWidth: Math.min(176, win.width - 24), maxWidth: Math.min(340, win.width - 24) }), maxHeight: Math.min(tall ?? 9999, bottom - top),
          borderRadius: 22, backgroundColor: C.surface, boxShadow: `0px 0px 0px 1px ${C.rule}, 0px 14px 40px rgba(0,0,0,.32)`, opacity: a && size ? up : 0,
          transformOrigin: `${right ? 'right' : 'left'} ${above ? 'bottom' : 'top'}`, transform: [{ scale: up.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) }] }}>
        <PopLabel.Provider value={label}><ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={wide ? { padding: 16, gap: 12 } : { padding: 6 }}>{children}</ScrollView></PopLabel.Provider>
      </Animated.View>
    </EnvCtx.Provider>
  )
}
export const usePopLabel = () => useContext(PopLabel)

// `on` makes it one of several to choose from, instead of something to do.
export type MenuItem = { key?: string; icon?: IconName; title: string; sub?: string; on?: boolean; danger?: boolean; disabled?: boolean; onClick?: () => void }
export function Menu({ items, ...pop }: { at: At; label: string; items: MenuItem[]; onClose: () => void }) {
  return (
    <Pop {...pop} tall={400}>
      {items.map((x, i) => (
        <B key={x.key ?? i} role={x.on === undefined ? 'menuitem' : 'radio'} c={`a-menu ${x.danger ? 'a-red' : ''}`} on={x.on} disabled={x.disabled || !x.onClick} s={x.disabled ? { opacity: 0.55 } : undefined}
          onPress={() => { pop.onClose(); x.onClick!() }}>
          {x.icon && <Icon n={x.icon} s={20} c={x.danger ? 'a-red' : 'a-ac'} />}
          <V c="grow"><T>{x.title}</T>{x.sub ? <T c="a-mu">{x.sub}</T> : null}</V>
          {x.on && <Icon n="check" s={18} c="a-ac" />}
        </B>
      ))}
    </Pop>
  )
}

export const toast = (text: string) => emit('toast', text)
function ToastHost() {
  const [text, setText] = useState(''), C = useColors(), covers = useKeyboard()
  const insets = useSafeAreaInsets()
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const off = on('toast', (t) => {
      setText(String(t)); AccessibilityInfo.announceForAccessibility(String(t))
      clearTimeout(timer); timer = setTimeout(() => setText(''), 3000)
    })
    return () => { off(); clearTimeout(timer) }
  }, [])
  if (!text) return null
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 24, right: 24, bottom: Math.max(104 + insets.bottom, covers + 16), alignItems: 'center' }}>
      <View role="status" style={{ backgroundColor: C.dark ? '#f3f6f8' : '#172027', borderRadius: 16, paddingVertical: 12, paddingHorizontal: 20, boxShadow: '0px 8px 24px rgba(0,0,0,.35)' }}><T auto c="text-sm font-medium" ink={C.dark ? '#161b20' : '#ffffff'}>{text}</T></View>
    </View>
  )
}

// ask() shows a question and answers true or false.
type Question = { message: string; yesLabel?: string; noLabel?: string; danger?: boolean; checkbox?: { label: string; onChange: (checked: boolean) => void } }
export type Ask = (message: string, options?: Omit<Question, 'message'>) => Promise<boolean>
export function useConfirmDialog(lang: string): [Ask, ReactNode] {
  const [q, setQ] = useState<(Question & { answer: (yes: boolean) => void }) | null>(null)
  const [ticked, setTicked] = useState(true)
  const ask: Ask = useCallback((message, options) => new Promise((answer) => { setTicked(true); setQ({ message, ...options, answer }) }), [])
  const done = (yes: boolean) => { q?.answer(yes); setQ(null) }
  const [head, ...rest] = q?.message.split('\n') ?? []
  return [ask, q && (
    <Sheet title={head} onClose={() => done(false)}>
      {rest.length > 0 && <V c="gap-1">{rest.map((line, i) => <T key={i} auto c="a-mu">{line}</T>)}</V>}
      {q.checkbox && <Tick label={q.checkbox.label} on={ticked} onChange={(v) => { setTicked(v); q.checkbox!.onChange(v) }} />}
      <B c={`a-btn lg ${q.danger === false ? '' : 'stop'}`} onPress={() => done(true)}>{q.yesLabel ?? tr(lang, 'confirmCancelYes')}</B>
      <B c="a-btn lg soft" onPress={() => done(false)}>{q.noLabel ?? tr(lang, 'confirmCancelNo')}</B>
    </Sheet>
  )]
}

export function Tick({ label, on: ticked, onChange, round, children, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; round?: boolean; children?: ReactNode; disabled?: boolean }) {
  const C = useColors()
  return (
    <B c="flex items-center gap-3 min-h-[44px]" role={round ? 'radio' : 'checkbox'} aria-checked={ticked} label={label} disabled={disabled} onPress={() => onChange(!ticked)}>
      <View style={{ width: 24, height: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: round ? 12 : 8, borderWidth: round && ticked ? 7 : 2, borderColor: ticked ? C.accent : C.edge, backgroundColor: ticked && !round ? C.accent : C.surface }}>{ticked && !round && <Icon n="check" s={18} w={3} color={C.onAccent} />}</View>
      {children ?? <T c="flex-1 text-[15px]">{label}</T>}
    </B>
  )
}
