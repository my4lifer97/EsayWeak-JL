import { Children, createContext, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react'
import { Animated, FlatList, Platform, RefreshControl, ScrollView, StyleSheet, TextInput, View, type FlatListProps, type NativeScrollEvent, type NativeSyntheticEvent, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { usePreventRemove } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import Svg, { Defs, G, Mask, Path, Rect } from 'react-native-svg'
import { useAuth } from '../lib/auth'
import { emit } from '../lib/bus'
import { useCustomerAuth } from '../lib/customerAuth'
import { mediaUrl } from '../lib/media'
import { tr, type AnyKey } from '../strings'
import { greeting } from '../util'
import { B, fontOf, T, useCls, V } from './box'
import { dirOf, useEnv } from './env'
import Icon, { type IconName } from './icons'
import { useBack } from './nav'
import type { At, Scroller, Typing } from './refs'
import { Lift } from './keyboard'
import { Menu, toast, useConfirmDialog, useFieldInView } from './overlay'
import { fade, useColors, useTheme } from './theme'

export { B, bdi, Grid, ltr, T, V } from './box'
export { useEnv } from './env'
export { default as Icon, type IconName } from './icons'
export { useBack, useGo, usePut, useQ, useStartOver } from './nav'
export { Menu, Pop, Sheet, Tick, toast, useConfirmDialog, type Ask, type MenuItem } from './overlay'
export type { At, Scroller } from './refs'
export { useColors, useTheme } from './theme'

// ── A screen ────────────────────────────────────────────────────────────────────────────────────

// Its head stays, the rest scrolls. `bar` holds the main button at the bottom, `tabbed` leaves room for the tabs,
// `sticky` names the children that stop under the head. `list` goes on under the children for as long as there is more,
// and draws only what is near the screen.
type List = Pick<FlatListProps<unknown>, 'data' | 'extraData' | 'onEndReached' | 'viewabilityConfig' | 'onViewableItemsChanged'> & { item: (x: unknown) => ReactElement; id: (x: unknown) => string; foot?: ReactElement | null }
export const listOf = <X,>(list: Omit<List, 'data' | 'item' | 'id' | 'onViewableItemsChanged'> & { data: X[]; item: (x: X) => ReactElement; id: (x: X) => string; onViewableItemsChanged?: (e: { viewableItems: { item: X }[] }) => void }) => list as unknown as List
export function Screen({ list, head, children, tabbed, bar, sticky, onScroll, scroll, end = 40, bare }: {
  head?: ReactNode | ((low: boolean) => ReactNode); children?: ReactNode; tabbed?: boolean; bar?: ReactNode; sticky?: number[]
  onScroll?: (y: number) => void; scroll?: Ref<Scroller>; end?: number; bare?: boolean; list?: List
}) {
  const C = useColors(), { sat, sab } = useEnv(), client = useQueryClient()
  const { box, y } = useFieldInView()
  const [under, setUnder] = useState(false), [low, setLow] = useState(false), [busy, setBusy] = useState(false)
  async function refresh() {
    setBusy(true)
    await Promise.race([client.refetchQueries({ type: 'active' }), new Promise((r) => setTimeout(r, 8000))]).catch(() => {})
    setBusy(false)
  }
  const same = {
    style: { flex: 1 }, keyboardShouldPersistTaps: 'handled', keyboardDismissMode: 'interactive', scrollEventThrottle: 16,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { const at = e.nativeEvent.contentOffset.y; y.current = at; setUnder(at > 4); setLow((was) => (was ? at > 20 : at > 90)); onScroll?.(at) },
    refreshControl: <RefreshControl refreshing={busy} onRefresh={() => void refresh()} tintColor={C.ac} colors={[C.ac]} progressBackgroundColor={C.surface} />,
    contentContainerStyle: { flexGrow: 1, paddingBottom: (bar ? 120 : tabbed ? 110 : end) + sab },
  } as const
  return (
    <Lift off={tabbed} less={sab} style={{ flex: 1 }}>
      {head && <View style={{ paddingTop: bare ? 0 : sat }}>{typeof head === 'function' ? head(low) : head}</View>}
      <View style={{ flex: 1 }}>
        {list ? (
          <FlatList {...same} data={list.data} extraData={list.extraData} renderItem={({ item }) => list.item(item)} keyExtractor={list.id} ListHeaderComponent={<>{children}</>} ListFooterComponent={list.foot ?? undefined}
            onEndReached={list.onEndReached} onEndReachedThreshold={1.5} viewabilityConfig={list.viewabilityConfig} onViewableItemsChanged={list.onViewableItemsChanged} initialNumToRender={2} maxToRenderPerBatch={3} windowSize={5} />
        ) : (
          <ScrollView {...same} ref={(el) => { box.current = el; if (typeof scroll === 'function') scroll(el); else if (scroll) scroll.current = el }} stickyHeaderIndices={sticky}>{children}</ScrollView>
        )}
        {under && head && !sticky && <LinearGradient pointerEvents="none" colors={[C.bg, C.bg0]} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 14 }} />}
      </View>
      {bar && <Bar>{bar}</Bar>}
    </Lift>
  )
}
export const Body = ({ children, pt }: { children: ReactNode; pt?: number }) => <V c="a-body" s={pt === undefined ? undefined : { paddingTop: pt }}>{children}</V>
export const Section = ({ children }: { children: ReactNode }) => <View>{children}</View>
export const H2 = ({ children, c = '' }: { children: ReactNode; c?: string }) => <T role="heading" c={`a-h2 ${c}`}>{children}</T>

function Bar({ children }: { children: ReactNode }) {
  const C = useColors(), { sab } = useEnv()
  return <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingHorizontal: 20, paddingBottom: 14 + sab, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: C.surface, boxShadow: '0px -6px 24px rgba(16,26,38,.12)' }}>{children}</View>
}

export function BackBtn({ lang, onPress }: { lang: string; onPress: () => void }) {
  return <B c="a-ic round" label={tr(lang, 'back')} onPress={onPress}><Icon n="back" s={20} flip /></B>
}

// Screen header: back, title, optional button at the end. `big` is a tab's own title.
export function Head({ lang, title, back, big, right }: { lang: string; title?: ReactNode; back?: string | (() => void); big?: boolean; right?: ReactNode }) {
  const goBack = useBack(typeof back === 'string' ? back : '/')
  return (
    <V c="flex items-center gap-2 px-5 py-2.5 min-h-[64px]">
      {back && <BackBtn lang={lang} onPress={typeof back === 'function' ? back : goBack} />}
      {typeof title === 'string' || !title ? <T role="heading" c={`flex-1 ${big ? 'text-[28px] font-bold leading-tight' : 'text-[19px] font-semibold ms-1'}`}>{title}</T> : <View style={{ flex: 1, minWidth: 0 }}>{title}</View>}
      {right}
    </V>
  )
}

// The top of each side's first tab: the picture, a greeting, the language and the theme. The words shrink once scrolled.
export function Hello({ low, lang, onLang, name, first, start }: { low: boolean; lang: string; onLang: (l: string) => void; name: string; first: string; start: ReactNode }) {
  return (
    <V c="flex items-center gap-3 px-5 py-3 min-h-[76px]">
      {start}
      <View style={{ flex: 1, minWidth: 0 }}>{low ? <T c="truncate font-semibold">{greeting(lang)}, {first}</T>
        : <><T c="a-mu truncate">{greeting(lang)}</T><T auto c="text-[20px] leading-tight font-bold" numberOfLines={2}>{name}</T></>}</View>
      <LangPill short value={lang} onChange={onLang} />
      <ThemeBtn lang={lang} />
    </V>
  )
}

// ── Brand ───────────────────────────────────────────────────────────────────────────────────────

// The app icon's two links. The gaps are cut out, so it sits on any background.
export function Logo({ s = 26 }: { s?: number }) {
  const C = useColors(), id = useId().replace(/\W/g, '')
  const left = { x: 84, y: 178, width: 212, height: 156, rx: 78 }, right = { ...left, x: 216 }
  return (
    <Svg width={s} height={s} viewBox="56 56 400 400" fill="none">
      <Defs>
        <Mask id={`${id}o`} maskUnits="userSpaceOnUse" x="56" y="56" width="400" height="400"><G><Path d="M56 56h400v400H56z" fill="#fff" /><Rect {...right} stroke="#000" strokeWidth={72} fill="none" /><Path d="M56 262h264v194H56z" fill="#fff" /></G></Mask>
        <Mask id={`${id}w`} maskUnits="userSpaceOnUse" x="56" y="56" width="400" height="400"><G><Path d="M56 56h400v400H56z" fill="#fff" /><Rect {...left} stroke="#000" strokeWidth={72} fill="none" /><Path d="M56 56h400v206H56z" fill="#fff" /></G></Mask>
      </Defs>
      <Rect {...left} stroke={C.markA} strokeWidth={44} fill="none" mask={`url(#${id}o)`} /><Rect {...right} stroke={C.markB} strokeWidth={44} fill="none" mask={`url(#${id}w)`} />
    </Svg>
  )
}

const TINTS = ['#35618f', '#8a4b6b', '#46703f', '#2f6a70', '#6b5a2a', '#54508a']
function tintOf(name: string) {
  let h = 0
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0
  return TINTS[h % TINTS.length]
}
export function Avatar({ name, url, s = 48 }: { name: string; url?: string | null; s?: number }) {
  const [broken, setBroken] = useState<string | null>(null)
  const size = { width: s, height: s, borderRadius: s / 2, flexShrink: 0 }
  if (url && broken !== url) return <Image source={mediaUrl(url)} style={size} contentFit="cover" transition={120} recyclingKey={url} onError={() => setBroken(url)} accessible={false} />
  return <View style={[size, { alignItems: 'center', justifyContent: 'center', backgroundColor: tintOf(name) }]} aria-hidden><T c="font-semibold text-center" ink="#fff" s={{ fontSize: s * 0.38, lineHeight: s * 0.5 }} maxFontSizeMultiplier={1}>{[...name.trim()][0]?.toUpperCase() ?? '?'}</T></View>
}

// ── Controls ────────────────────────────────────────────────────────────────────────────────────

export function Row({ icon, tile, title, sub, end, onPress, danger, start, titleC = '' }: {
  icon?: IconName; tile?: string; title: ReactNode; sub?: ReactNode; end?: ReactNode; onPress?: (at: At) => void; danger?: boolean; start?: ReactNode; titleC?: string
}) {
  const C = useColors()
  const tint = danger ? C.red : tile ?? C.accent
  const body = (
    <>
      {icon && <View style={{ width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', flexShrink: 0, backgroundColor: fade(tint, 0.15) }}><Icon n={icon} s={24} color={danger ? C.red : tile ?? C.ac} /></View>}
      {start}
      <V c="flex-1"><T c={titleC}>{title}</T>{sub ? <T c="a-mu">{sub}</T> : null}</V>
      {typeof end === 'string' || typeof end === 'number' ? <T c="a-mu flex-none">{end}</T> : end ? <View style={{ alignSelf: 'center', flexShrink: 0 }}>{end}</View> : null}
      {onPress && <Icon n="next" s={18} flip c="opacity-60" />}
    </>
  )
  return onPress ? <B c="a-row" ink={danger ? C.red : undefined} onPress={onPress}>{body}</B> : <V c="a-row" ink={danger ? C.red : undefined}>{body}</V>
}

export function Toggle({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const C = useColors()
  const [at] = useState(() => new Animated.Value(on ? 1 : 0))
  const { rtl } = useEnv()
  useEffect(() => { Animated.timing(at, { toValue: on ? 1 : 0, duration: 150, useNativeDriver: true }).start() }, [on, at])
  return (
    <B flat role="switch" aria-checked={on} label={label} disabled={disabled} hitSlop={10} onPress={() => onChange(!on)} s={{ width: 44, height: 24, borderRadius: 12, padding: 2, flexShrink: 0, backgroundColor: on ? C.accent : C.off, opacity: disabled ? 0.5 : 1 }}>
      <Animated.View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: on ? C.onAccent : '#fff', transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [0, rtl ? -20 : 20] }) }] }} />
    </B>
  )
}
export const SwitchLine = ({ label, on, onChange, bold }: { label: string; on: boolean; onChange: (v: boolean) => void; bold?: boolean }) => (
  <V c="flex items-center gap-3 min-h-[44px]"><T c={`flex-1 ${bold ? 'font-medium' : ''}`}>{label}</T><Toggle label={label} on={on} onChange={onChange} /></V>
)

// Fields that must be filled in say so themselves, in the app's words, when the form is sent.
type Checked = { label: string; wrong: () => 'empty' | 'email' | null; mark: () => void }
const FormCtx = createContext<{ fields: Map<string, Checked>; submit: () => void } | null>(null)
export function Form({ onSubmit, children, lang }: { onSubmit: () => void; children: ReactNode; lang: string }) {
  const [fields] = useState(() => new Map<string, Checked>())
  function submit() {
    for (const f of fields.values()) {
      const wrong = f.wrong()
      if (!wrong) continue
      f.mark()
      toast(wrong === 'email' ? tr(lang, 'badEmail') : `${tr(lang, 'fillIn')}: ${f.label}`)
      return
    }
    onSubmit()
  }
  return <FormCtx.Provider value={{ fields, submit }}>{children}</FormCtx.Provider>
}
export function Submit({ c = 'a-btn lg', disabled, children }: { c?: string; disabled?: boolean; children: ReactNode }) {
  const form = useContext(FormCtx)
  return <B c={c} disabled={disabled} onPress={() => form?.submit()}>{children}</B>
}
export function useChecked(label: string, value: string, { required, email, onMark }: { required?: boolean; email?: boolean; onMark?: () => void }) {
  const form = useContext(FormCtx), id = useId()
  const [bad, setBad] = useState(false)
  useEffect(() => {
    if (!form) return
    form.fields.set(id, {
      label: label.replace(/[*:]/g, '').trim(),
      wrong: () => (required && !value.trim() ? 'empty' : email && value.trim() && !/^\S+@\S+\.\S+$/.test(value.trim()) ? 'email' : null),
      mark: () => { setBad(true); onMark?.() },
    })
  })
  useEffect(() => () => { form?.fields.delete(id) }, [form, id])
  return { bad: bad && (!!required && !value.trim() || !!email), clear: () => setBad(false), submit: form?.submit }
}

type Kind = 'text' | 'email' | 'tel' | 'password' | 'url' | 'number' | 'code' | 'search'
const KEYS: Record<Kind, TextInputProps> = {
  text: {}, search: { returnKeyType: 'search', autoCorrect: false }, email: { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false }, tel: { keyboardType: 'phone-pad' },
  password: { secureTextEntry: true, autoCapitalize: 'none', autoCorrect: false }, url: { keyboardType: 'url', autoCapitalize: 'none', autoCorrect: false },
  number: { keyboardType: 'numeric' }, code: { keyboardType: 'number-pad', autoComplete: 'one-time-code', textContentType: 'oneTimeCode', maxLength: 6 },
}
export type InputProps = Omit<TextInputProps, 'onChange' | 'onChangeText' | 'value' | 'style'> & { kind?: Kind; value: string; onChange: (v: string) => void; ltr?: boolean; c?: string; s?: TextStyle; label?: string; required?: boolean; plain?: boolean; ref?: Ref<Typing> }

export function Input({ kind = 'text', value, onChange, ltr, c = '', s, label, required, plain, multiline, ref, autoFocus, ...rest }: InputProps) {
  const C = useColors(), { rtl, sheet } = useEnv(), field = useRef<Typing>(null)
  // A sheet puts the keyboard away as it opens, so its field asks for it right after, and the two come up together.
  const [later] = useState(!!autoFocus && sheet)
  useEffect(() => {
    if (!later) return
    const timer = setTimeout(() => field.current?.focus(), 30)
    return () => clearTimeout(timer)
  }, [later])
  const [on, setOn] = useState(false)
  const k = useCls(`${plain ? 'text-ink text-base' : `a-input ${kind === 'code' ? 'code' : ''}`} ${c}`)
  const { bad, clear, submit } = useChecked(label ?? '', value, { required, email: kind === 'email', onMark: () => field.current?.focus() })
  const left = ltr || kind === 'code'
  const { lineHeight: _, fontWeight, ...text } = k.text
  return (
    <TextInput ref={(el) => { field.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el }} aria-label={label} {...KEYS[kind]} placeholderTextColor={C.off} selectionColor={C.ac} keyboardAppearance={C.dark ? 'dark' : 'light'} maxFontSizeMultiplier={1.35}
      onSubmitEditing={multiline ? undefined : submit} multiline={multiline} autoFocus={autoFocus && !later} {...rest} value={value} onChangeText={(v) => { clear(); onChange(v) }}
      onFocus={(e) => { setOn(true); emit('field-focus'); rest.onFocus?.(e) }} onBlur={(e) => { setOn(false); rest.onBlur?.(e) }}
      style={[k.view as TextStyle, text, { fontFamily: fontOf(fontWeight), textAlign: kind === 'code' ? 'center' : left || !rtl ? 'left' : 'right', writingDirection: left ? 'ltr' : value ? 'auto' : rtl ? 'rtl' : 'ltr' },
        multiline && { textAlignVertical: 'top' }, !plain && on && { borderColor: C.ac, boxShadow: `0px 0px 0px 1px ${C.ac}` }, bad && { borderColor: C.red, boxShadow: `0px 0px 0px 1px ${C.red}` }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object), s]} />
  )
}
export function Field({ label, hint, ...input }: InputProps & { label: string; hint?: string }) {
  return (
    <View>
      <T c="a-label">{label}</T>
      <Input label={label} {...input} />
      {hint && <T c="a-label text-[13px] pt-1.5 px-1 pb-0">{hint}</T>}
    </View>
  )
}
export const Area = (props: InputProps & { label: string; rows?: number }) => <Field multiline s={{ minHeight: 26 + (props.rows ?? 3) * 21 }} {...props} />

export function Search({ value, onChange, label, lang }: { value: string; onChange: (v: string) => void; label: string; lang: string }) {
  return (
    <V c="a-search"><Icon n="search" s={20} />
      <Input plain kind="search" c="flex-1 h-[50px]" value={value} onChange={onChange} placeholder={label} label={label} />
      {!!value && <B c="a-ic -me-3" label={tr(lang, 'findClear')} onPress={() => onChange('')}><Icon n="x" s={20} /></B>}
    </V>
  )
}

export function Seg({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: [string, ReactNode][] }) {
  return <V c="a-seg">{items.map(([k, label]) => <B key={k} c="a-segb" on={value === k} onPress={() => { if (value !== k) onChange(k) }}>{label}</B>)}</V>
}
// A line that runs off the side and starts where reading starts. On an iPhone a right-to-left one
// sometimes opened at its end, so it is a left-to-right one turned over, with each child turned back.
const TURN = [{ scaleX: -1 }]
function Line({ children, gap, content }: { children: ReactNode; gap: number; content: ViewStyle }) {
  const { rtl } = useEnv()
  return (
    <ScrollView {...dirOf(false)} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={[{ marginHorizontal: -20, flexGrow: 0, direction: 'ltr' }, rtl && { transform: TURN }]} contentContainerStyle={{ gap, paddingHorizontal: 20, ...content }}>
      {rtl ? Children.map(children, (child) => child && <View {...dirOf(true)} style={{ direction: 'rtl', transform: TURN }}>{child}</View>) : children}
    </ScrollView>
  )
}
export const Chips = ({ children, gap = 8 }: { children: ReactNode; gap?: number }) => <Line gap={gap} content={{ paddingVertical: 2 }}>{children}</Line>
export const Slider = ({ children, gap = 12 }: { children: ReactNode; gap?: number }) => <Line gap={gap} content={{ paddingTop: 6, paddingBottom: 10 }}>{children}</Line>

const LANGS = [['EN', 'English'], ['HE', 'עברית'], ['AR', 'العربية']] as const

// One language per phone: until an owner signs in (their business's saved language takes over then), both sides follow the same choice.
export function useAppLang(side: 'customer' | 'owner') {
  const owner = useAuth(), customer = useCustomerAuth()
  const lang = side === 'owner' ? owner.language : customer.language
  function setLang(l: string) {
    if (side === 'customer') { customer.setLang(l); if (!owner.isAuthenticated) owner.setLang(l) }
    else { owner.setLang(l); if (!customer.isAuthenticated) customer.setLang(l) }
  }
  return { lang, setLang }
}
export const LangSeg = ({ value, onChange }: { value: string; onChange: (l: string) => void }) => <Seg value={value} onChange={onChange} items={LANGS.map(([k, l]) => [k, l])} />
export const LangMenu = ({ value, onChange, ...menu }: { at: At; value: string; onChange: (l: string) => void; onClose: () => void }) => (
  <Menu {...menu} label={tr(value, 'language')} items={LANGS.map(([k, name]) => ({ key: k, title: name, on: value === k, onClick: () => onChange(k) }))} />
)
// `short`: only the globe, where a name needs the room.
export function LangPill({ value, onChange, short }: { value: string; onChange: (l: string) => void; short?: boolean }) {
  const [at, setAt] = useState<At | null>(null)
  return (
    <>
      {short ? <B c="a-ic round" label={tr(value, 'language')} aria-expanded={!!at} onPress={setAt}><Icon n="globe" /></B> : <B c="flex items-center gap-1.5 min-h-[44px] text-[15px] font-medium" label={tr(value, 'language')} aria-expanded={!!at} onPress={setAt}>
        <Icon n="globe" s={18} /><T>{LANGS.find(([k]) => k === value)?.[1] ?? 'English'}</T><Icon n="next" s={14} c="opacity-70" style={{ transform: [{ rotate: at ? '-90deg' : '90deg' }] }} />
      </B>}
      {at && <LangMenu at={at} value={value} onChange={onChange} onClose={() => setAt(null)} />}
    </>
  )
}
export function ThemeBtn({ lang }: { lang: string }) {
  const { theme, toggleTheme } = useTheme()
  return <B c="a-ic round" label={tr(lang, 'darkMode')} aria-checked={theme === 'dark'} onPress={toggleTheme}><Icon n={theme === 'dark' ? 'sun' : 'moon'} /></B>
}
export function DarkRow({ lang }: { lang: string }) {
  const { theme, toggleTheme } = useTheme()
  return <Row icon="moon" title={tr(lang, 'darkMode')} end={<Toggle label={tr(lang, 'darkMode')} on={theme === 'dark'} onChange={toggleTheme} />} />
}

// ── Messages ────────────────────────────────────────────────────────────────────────────────────

// Grey shapes where the cards will be, so the screen doesn't jump when they arrive.
export function Loading({ lang, pad }: { lang: string; pad?: boolean }) {
  const C = useColors()
  const [at] = useState(() => new Animated.Value(1))
  useEffect(() => {
    const beat = Animated.loop(Animated.sequence([0.5, 1].map((toValue) => Animated.timing(at, { toValue, duration: 1200, useNativeDriver: true }))))
    beat.start()
    return () => beat.stop()
  }, [at])
  return (
    <Animated.View role="status" aria-label={tr(lang, 'loading')} style={{ opacity: at, gap: 12, ...(pad && { paddingHorizontal: 20, paddingTop: 4 }) }}>
      {[0, 1, 2].map((n) => (
        <V key={n} c="a-card flex items-center gap-3"><View style={{ width: 50, height: 50, borderRadius: 16, backgroundColor: C.up }} />
          <View style={{ flex: 1, gap: 9 }}><View style={{ height: 12, width: '60%', borderRadius: 3, backgroundColor: C.up }} /><View style={{ height: 12, width: '38%', borderRadius: 3, backgroundColor: C.up }} /></View></V>
      ))}
    </Animated.View>
  )
}
export function LoadFailed({ lang, onRetry }: { lang: string; onRetry: () => void }) {
  return <V c="items-center gap-3 py-10 px-5"><T c="a-mu text-center">{tr(lang, 'loadFail')}</T><B c="a-btn soft" onPress={onRetry}>{tr(lang, 'tryAgain')}</B></V>
}
// Nothing to show: a round sign, why, and what can be done about it.
export function Nothing({ icon, title, sub, action }: { icon: IconName; title: string; sub?: string; action?: ReactNode }) {
  const C = useColors()
  return (
    <V c="a-none">
      <V c="a-sign mb-3" s={{ width: 104, height: 104, boxShadow: `0px 0px 0px 10px ${C.surface50}` }}><Icon n={icon} s={38} /></V>
      <T c="text-[19px] font-semibold">{title}</T>
      {sub && <T c="a-mu">{sub}</T>}
      {action && <V c="mt-3">{action}</V>}
    </V>
  )
}
export const Quiet = ({ children, c = 'py-10' }: { children: ReactNode; c?: string }) => <T c={`a-mu text-center ${c}`}>{children}</T>
export const Err = ({ children }: { children: ReactNode }) => (children ? <T role="alert" c="a-err">{children}</T> : null)

const BADGE: Record<string, [string, AnyKey]> = {
  CONFIRMED: ['ok', 'statusConfirmed'], COMPLETED: ['', 'statusCompleted'], CANCELLATION_PENDING: ['ask', 'cancellationRequestedBadge'], CANCELLED: ['off', 'statusCancelled'],
}
export function StatusBadge({ lang, status }: { lang: string; status: string }) {
  const [look, key] = BADGE[status] ?? BADGE.CANCELLED
  return <Badge look={look}>{tr(lang, key)}</Badge>
}
export const Badge = ({ look = '', children }: { look?: string; children: ReactNode }) => <V c={`a-badge ${look}`}><T>{children}</T></V>
export const Count = ({ n, label }: { n: number | string; label?: string }) => <V c="a-count" aria-label={label}><T maxFontSizeMultiplier={1}>{n}</T></V>

// Asks before leaving a screen with changes that were not saved, whichever way it is left.
export function useUnsaved(dirty: boolean, lang: string): ReactNode {
  const [ask, dialog] = useConfirmDialog(lang)
  // Sending the same step again is stopped again; only `repeat` lets it through.
  const [leaving, setLeaving] = useState(false)
  usePreventRemove(dirty && !leaving, ({ repeat }) => {
    void ask(tr(lang, 'unsavedChangesLeave'), { yesLabel: tr(lang, 'unsavedChangesLeaveYes'), noLabel: tr(lang, 'unsavedChangesStay') }).then((yes) => { if (yes) { setLeaving(true); repeat() } })
  })
  return dialog
}

export function Photo({ url, h, contain, label, headers, s }: { url: string; h?: number; contain?: boolean; label?: string; headers?: Record<string, string>; s?: object }) {
  return <Image source={{ uri: mediaUrl(url), headers }} contentFit={contain ? 'contain' : 'cover'} transition={150} accessibilityLabel={label} accessible={!!label} style={[h ? { width: '100%', height: h, borderRadius: 16 } : StyleSheet.absoluteFill, s]} />
}
