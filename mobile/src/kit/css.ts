import type { TextStyle, ViewStyle } from 'react-native'
import { fade, type Colors } from './theme'

// The app's look by name, so a screen reads as words ("a-card flex gap-3") and changes with the theme.
// `a-*` are the app's own pieces; the rest are spacing, size and type shorthands (4 px a step).
type Style = ViewStyle & TextStyle
const center: Style = { alignItems: 'center', justifyContent: 'center' }
const row: Style = { flexDirection: 'row', alignItems: 'center' }

// 'a.b' applies when both are there; '@a' only inside a sheet or menu.
const looks = (C: Colors): Record<string, Style> => ({
  'a-body': { paddingHorizontal: 16, paddingTop: 4, gap: 16 },
  'a-card': { borderRadius: 16, backgroundColor: C.surface, boxShadow: C.lift, padding: 16 },
  '@a-card': { backgroundColor: C.up, boxShadow: 'none' },
  'a-rows': { gap: 12 },
  'a-row': { ...row, gap: 12, minHeight: 74, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, backgroundColor: C.surface, boxShadow: C.lift, fontSize: 16, fontWeight: '600' },
  '@a-row': { backgroundColor: C.up, boxShadow: 'none', minHeight: 60 },
  'a-ic': { ...center, width: 44, height: 44, borderRadius: 12, flexShrink: 0, color: C.ink },
  'a-ic.round': { borderRadius: 999, backgroundColor: C.surface, boxShadow: C.lift },
  'a-ic.accent': { borderRadius: 999, backgroundColor: C.accent, color: C.onAccent },
  'a-btn': { ...center, flexDirection: 'row', gap: 8, minHeight: 48, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 12, backgroundColor: C.accent, color: C.onAccent, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  'a-btn.lg': { minHeight: 54, fontSize: 16 },
  'a-btn.soft': { backgroundColor: C.surface, borderWidth: 1.5, borderColor: C.rule, color: C.ink },
  '@a-btn.soft': { backgroundColor: C.up, borderWidth: 0 },
  'a-btn.danger': { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: C.red, color: C.red },
  'a-btn.stop': { backgroundColor: C.danger, color: '#fff' },
  'a-btn.link': { backgroundColor: 'transparent', color: C.ac, minHeight: 44, paddingHorizontal: 8, fontWeight: '500' },
  'a-red': { color: C.red },
  'a-ac': { color: C.ac },
  'a-star': { color: C.star },
  'a-mu': { color: C.muted, fontSize: 14, lineHeight: 1.4, fontWeight: '400' },
  'a-err': { color: C.red, fontSize: 14, lineHeight: 1.4 },
  'a-h2': { fontSize: 20, fontWeight: '700' },
  'a-label': { fontSize: 14, color: C.muted, paddingBottom: 8 },
  'a-input': { minHeight: 52, borderWidth: 1, borderColor: C.edge, borderRadius: 12, backgroundColor: C.surface, color: C.ink, paddingVertical: 12, paddingHorizontal: 16, fontSize: 16 },
  'a-input.code': { minHeight: 70, textAlign: 'center', fontSize: 32, fontWeight: '600', letterSpacing: 12 },
  'a-search': { ...row, gap: 12, minHeight: 52, borderRadius: 12, backgroundColor: C.surface, boxShadow: C.lift, paddingHorizontal: 16, color: C.muted },
  '@a-search': { backgroundColor: C.up, boxShadow: 'none' },
  'a-chip': { ...center, flexDirection: 'row', minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: C.surface, fontSize: 14, fontWeight: '500', color: C.ink },
  'a-chip.on': { backgroundColor: C.accent, color: C.onAccent, fontWeight: '600' },
  'a-seg': { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 12, backgroundColor: C.up },
  'a-segb': { ...center, flexDirection: 'row', flex: 1, minHeight: 44, paddingHorizontal: 8, borderRadius: 8, fontSize: 14, fontWeight: '500', color: C.ink, textAlign: 'center' },
  'a-segb.on': { backgroundColor: C.surface, boxShadow: C.lift, fontWeight: '600' },
  '@a-segb.on': { backgroundColor: C.accent, color: C.onAccent, boxShadow: 'none' },
  'a-tags': { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  'a-tag': { ...center, minHeight: 44, paddingHorizontal: 12, borderWidth: 1.5, borderColor: C.edge, borderRadius: 999, fontSize: 14, fontWeight: '500', color: C.ink, backgroundColor: C.up },
  'a-tag.on': { backgroundColor: C.accent, borderColor: C.accent, color: C.onAccent, fontWeight: '600' },
  'a-badge': { alignSelf: 'flex-start', flexShrink: 0, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8, fontSize: 12, fontWeight: '500', backgroundColor: C.up, color: C.ink, textAlign: 'center' },
  'a-badge.ok': { backgroundColor: C.okBg, color: C.ok },
  'a-badge.ask': { backgroundColor: C.askBg, color: C.ask },
  'a-badge.off': { color: C.off },
  'a-count': { ...center, minWidth: 22, height: 22, paddingHorizontal: 8, borderRadius: 999, backgroundColor: C.accent, color: C.onAccent, fontSize: 12, fontWeight: '600' },
  'a-day': { ...center, borderRadius: 999, aspectRatio: 1, fontSize: 12, color: C.ink },
  'a-day.on': { backgroundColor: C.accent, color: C.onAccent },
  'a-day.no': { color: C.off, opacity: 0.6 },
  'a-slot': { ...center, minHeight: 46, borderRadius: 12, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'], color: C.ink, backgroundColor: C.surface, boxShadow: C.lift },
  '@a-slot': { backgroundColor: C.up, boxShadow: 'none' },
  'a-slot.on': { backgroundColor: C.accent, color: C.onAccent, boxShadow: 'none' },
  '@a-slot.on': { backgroundColor: C.accent },
  'a-slot.taken': { backgroundColor: 'transparent', boxShadow: 'none', color: C.off, fontWeight: '400', textDecorationLine: 'line-through' },
  'a-slot.mine': { backgroundColor: C.okBg, color: C.ok, boxShadow: 'none' },
  'a-ask': { padding: 16, borderRadius: 16, backgroundColor: C.surface, boxShadow: `0px 0px 0px 2px ${C.accent}, ${C.lift}` },
  'a-notice': { padding: 16, borderRadius: 16, backgroundColor: C.surface, boxShadow: C.lift },
  'a-ring': { alignSelf: 'center', flexShrink: 0, padding: 4, borderRadius: 999, backgroundColor: C.surface, boxShadow: `0px 0px 0px 1.5px ${C.accent}, ${C.lift}` },
  'a-ring.logo': { ...center, width: 108, height: 108, color: C.ac },
  'a-ring.plain': { boxShadow: C.lift },
  'a-reach': { alignItems: 'center', gap: 4, minWidth: 64, fontSize: 14, textAlign: 'center' },
  'a-reachs': { ...center, width: 50, height: 50, borderRadius: 999, backgroundColor: C.surface, color: C.ac, boxShadow: C.lift },
  'a-reachs.main': { backgroundColor: C.accent, color: C.onAccent },
  'a-reachs.none': { backgroundColor: 'transparent', boxShadow: 'none', borderWidth: 1.5, borderColor: C.edge, color: C.muted },
  'a-money': { flexShrink: 0, fontSize: 16, fontWeight: '700' },
  'a-thumb': { flexShrink: 0, width: 54, height: 54, borderRadius: 12, overflow: 'hidden' },
  'a-today': { ...row, gap: 8, fontSize: 14 },
  'a-fold': { ...row, gap: 8, minHeight: 44, fontSize: 16, fontWeight: '500', color: C.muted },
  'a-none': { alignItems: 'center', gap: 8, paddingTop: 56, paddingHorizontal: 16, paddingBottom: 32, textAlign: 'center' },
  'a-sign': { ...center, borderRadius: 999, color: C.ac, backgroundColor: C.up },
  'a-side': { ...row, gap: 16, paddingVertical: 16, paddingHorizontal: 16, borderRadius: 16, backgroundColor: C.surface, boxShadow: C.lift },
  'a-side.main': { backgroundColor: C.accent, color: C.onAccent },
  'a-week': { flexDirection: 'row', gap: 2, padding: 8, borderRadius: 16, backgroundColor: C.surface, boxShadow: C.lift },
  'a-week-day': { ...center, flex: 1, minHeight: 66, borderRadius: 12, gap: 2, fontSize: 12 },
  'a-week-day.on': { backgroundColor: C.accent, color: C.onAccent },
  'a-cald': { ...center, minHeight: 44, borderRadius: 12, fontSize: 16, fontWeight: '500' },
  'a-cald.wk': { backgroundColor: C.up },
  'a-cald.now': { boxShadow: `inset 0px 0px 0px 1.5px ${C.accent}` },
  'a-cald.on': { backgroundColor: C.accent, color: C.onAccent, fontWeight: '700' },
  'a-clock': { ...center, minHeight: 44, borderRadius: 12, backgroundColor: C.up, fontSize: 16, fontWeight: '500' },
  'a-clock.on': { backgroundColor: C.accent, color: C.onAccent, fontWeight: '700' },
  'a-big': { flexGrow: 1, gap: 4, minHeight: 138, paddingVertical: 16, paddingHorizontal: 16, borderRadius: 16, backgroundColor: C.surface, boxShadow: C.lift },
  'a-big.main': { backgroundColor: C.accent, color: C.onAccent },
  'a-pick': { padding: 0 },
  'a-stat': { ...center, minHeight: 52, minWidth: 44, fontSize: 14, color: C.muted, textAlign: 'center' },
  'a-tabs': { flexDirection: 'row', paddingHorizontal: 12, backgroundColor: C.bg, borderBottomWidth: 1, borderBottomColor: C.rule },
  'a-tab': { ...center, flex: 1, minHeight: 58, gap: 4, fontSize: 14, fontWeight: '500', color: C.muted, borderBottomWidth: 3, borderBottomColor: 'transparent', marginBottom: -1 },
  'a-tab.on': { color: C.ac, borderBottomColor: C.accent },
  'a-lines': { paddingVertical: 4, borderRadius: 16, backgroundColor: C.surface, boxShadow: C.lift },
  'a-narrow': { ...row, gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: C.surface, fontSize: 14, fontWeight: '500' },
  'a-narrow.on': { backgroundColor: C.accent, color: C.onAccent },
  'a-line-row': { ...row, gap: 12, minHeight: 64, paddingVertical: 8, paddingHorizontal: 2, fontSize: 16 },
  'a-hr': { borderTopWidth: 1, borderTopColor: C.rule },
  'a-dayline': { ...row, gap: 12, minHeight: 54, paddingVertical: 8, fontSize: 16 },
  'a-menu': { ...row, gap: 12, minHeight: 46, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 12, fontSize: 16, fontWeight: '500' },
  'a-menu.on': { backgroundColor: C.up, fontWeight: '700' },
  'a-step': { borderRadius: 999, backgroundColor: C.up, fontSize: 28 },
  'a-shade': { ...center, borderRadius: 999, backgroundColor: 'rgba(8,12,18,.6)', color: '#fff' },
  'bg-up': { backgroundColor: C.up }, 'bg-surface': { backgroundColor: C.surface }, 'bg-accent': { backgroundColor: C.accent }, 'bg-bg': { backgroundColor: C.bg },
  'text-ink': { color: C.ink }, 'text-muted': { color: C.muted }, 'text-white': { color: '#fff' }, 'text-on': { color: C.onAccent }, 'text-ok': { color: C.ok }, 'text-ask': { color: C.ask }, 'text-off': { color: C.off },
  'tint': { backgroundColor: fade(C.accent, 0.15) },
})

const fixed: Record<string, Style> = {
  flex: { flexDirection: 'row' }, 'flex-col': { flexDirection: 'column' }, 'flex-wrap': { flexWrap: 'wrap' }, 'flex-1': { flex: 1, minWidth: 0 }, 'flex-none': { flexShrink: 0 }, grow: { flexGrow: 1, flexShrink: 1 },
  'items-center': { alignItems: 'center' }, 'items-start': { alignItems: 'flex-start' }, 'items-end': { alignItems: 'flex-end' }, 'items-baseline': { alignItems: 'baseline' },
  'justify-center': { justifyContent: 'center' }, 'justify-between': { justifyContent: 'space-between' }, 'justify-end': { justifyContent: 'flex-end' }, 'justify-around': { justifyContent: 'space-around' },
  'self-center': { alignSelf: 'center' }, 'self-start': { alignSelf: 'flex-start' }, 'self-end': { alignSelf: 'flex-end' }, 'self-stretch': { alignSelf: 'stretch' }, 'my-auto': { marginVertical: 'auto' },
  'w-full': { width: '100%' }, 'h-full': { height: '100%' }, absolute: { position: 'absolute' }, relative: { position: 'relative' }, hide: { overflow: 'hidden' }, 'rounded-full': { borderRadius: 999 },
  'text-center': { textAlign: 'center' }, 'text-end': { textAlign: 'right' }, 'text-sm': { fontSize: 14 }, 'text-base': { fontSize: 16 }, 'text-lg': { fontSize: 16 }, 'text-xl': { fontSize: 20 },
  'font-normal': { fontWeight: '400' }, 'font-medium': { fontWeight: '500' }, 'font-semibold': { fontWeight: '600' }, 'font-bold': { fontWeight: '700' },
  'leading-none': { lineHeight: 1.05 }, 'leading-tight': { lineHeight: 1.25 }, 'leading-snug': { lineHeight: 1.375 }, 'leading-normal': { lineHeight: 1.5 },
  underline: { textDecorationLine: 'underline' }, 'line-through': { textDecorationLine: 'line-through' }, 'tabular-nums': { fontVariant: ['tabular-nums'] },
}
const SIZES: Record<string, (keyof Style)[]> = {
  p: ['padding'], px: ['paddingHorizontal'], py: ['paddingVertical'], pt: ['paddingTop'], pb: ['paddingBottom'], ps: ['paddingStart'], pe: ['paddingEnd'],
  m: ['margin'], mx: ['marginHorizontal'], my: ['marginVertical'], mt: ['marginTop'], mb: ['marginBottom'], ms: ['marginStart'], me: ['marginEnd'],
  gap: ['gap'], w: ['width'], h: ['height'], 'min-h': ['minHeight'], 'min-w': ['minWidth'], 'max-w': ['maxWidth'], 'max-h': ['maxHeight'], text: ['fontSize'], rounded: ['borderRadius'],
  top: ['top'], bottom: ['bottom'], start: ['start'], end: ['end'],
}
function shorthand(word: string): Style | null {
  if (fixed[word]) return fixed[word]
  if (word.startsWith('opacity-')) return { opacity: Number(word.slice(8)) / 100 }
  const m = /^(-?)([a-z-]+)-(?:\[(\d+(?:\.\d+)?)(?:px)?\]|(\d+(?:\.\d+)?))$/.exec(word)
  const keys = m && SIZES[m[2]]
  if (!m || !keys) return null
  const n = (m[1] ? -1 : 1) * (m[3] !== undefined ? Number(m[3]) : Number(m[4]) * 4)
  return Object.fromEntries(keys.map((k) => [k, n]))
}

const TEXT = new Set(['color', 'fontSize', 'fontWeight', 'lineHeight', 'textAlign', 'letterSpacing', 'textDecorationLine', 'fontVariant'])
export type Cls = { view: ViewStyle; text: TextStyle; inks: boolean; one: boolean }
const tables = new Map<Colors, Record<string, Style>>()
const seen = new Map<string, Cls>()

export function cls(names: string, C: Colors, sheet: boolean): Cls {
  const key = `${C.dark ? 'd' : 'l'}${sheet ? 's' : ''}|${names}`
  const known = seen.get(key)
  if (known) return known
  let table = tables.get(C)
  if (!table) tables.set(C, table = looks(C))
  const words = names.split(/\s+/).filter(Boolean)
  const all: Style = {}
  const put = (name: string) => { Object.assign(all, table[name]); if (sheet) Object.assign(all, table[`@${name}`]) }
  for (const w of words) if (w.startsWith('a-') || table[w]) put(w)
  for (const a of words) if (a.startsWith('a-')) for (const b of words) put(`${a}.${b}`)
  // A colour asked for by name wins over the piece's own.
  for (const w of words) {
    const s = shorthand(w)
    if (s) Object.assign(all, s)
    else if (['a-red', 'a-ac', 'a-star'].includes(w) || /^(text|bg)-/.test(w)) Object.assign(all, table[w])
    else if (__DEV__ && w !== 'truncate' && !w.startsWith('a-') && !table[w] && !words.some((a) => table[`${a}.${w}`])) console.warn(`No style: ${w} (${names})`)
  }
  const view: Record<string, unknown> = {}, text: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(all)) (TEXT.has(k) ? text : view)[k] = v
  const made = { view: view as ViewStyle, text: text as TextStyle, inks: Object.keys(text).length > 0, one: words.includes('truncate') }
  seen.set(key, made)
  return made
}
