import { useId, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import { mediaUrl } from '../lib/media'
import { useTheme } from '../lib/theme'
import { useEscapeKey } from '../components/useEscapeKey'
import Icon, { type IconName } from './icons'
import { tr, type AnyKey } from './strings'
import { greeting } from './util'

// ── Moving around ───────────────────────────────────────────────────────────────────────────────

// Back in the app's own history; on the first screen of a visit (opened from a link) there is
// nothing behind, so go to the given screen instead of leaving the app.
export function useBack(fallback: string) {
  const navigate = useNavigate()
  return () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) navigate(-1)
    else navigate(fallback, { replace: true })
  }
}

export function BackBtn({ lang, onClick }: { lang: string; onClick: () => void }) {
  return <button type="button" className="a-ic back" aria-label={tr(lang, 'back')} onClick={onClick}><Icon n="back" s={20} flip /></button>
}

// Screen header: back, title, optional button at the end. `big` is a tab's own title.
export function Head({ lang, title, back, big, mid, right }: {
  lang: string; title?: ReactNode; back?: string | (() => void); big?: boolean; mid?: boolean; right?: ReactNode
}) {
  const goBack = useBack(typeof back === 'string' ? back : '/')
  return (
    <header className="a-head">
      {back && <BackBtn lang={lang} onClick={typeof back === 'function' ? back : goBack} />}
      <h1 className={big ? 'big' : mid ? 'text-center' : ''}>{title}</h1>
      {right}
    </header>
  )
}

// The top of each side's first tab: a greeting, the language and the theme. It shrinks once scrolled.
export function Hello({ lang, onLang, name, first, mark, start }: { lang: string; onLang: (l: string) => void; name: string; first: string; mark: ReactNode; start?: ReactNode }) {
  const [low, setLow] = useState(false)
  useEffect(() => {
    const seen = () => setLow(window.scrollY > 90)
    window.addEventListener('scroll', seen, { passive: true })
    return () => window.removeEventListener('scroll', seen)
  }, [])
  return (
    <header className={`a-hello ${low ? 'low' : ''}`}>
      {start ?? (low && mark)}
      <span className="flex-1 min-w-0">{low ? <span className="block truncate font-semibold">{greeting(lang)}, {first}</span>
        : <><span className="block a-mu truncate">{greeting(lang)}</span><span className="block text-[21px] leading-tight font-bold truncate">{name}</span></>}</span>
      <LangPill value={lang} onChange={onLang} />
      <ThemeBtn lang={lang} />
    </header>
  )
}

// ── Brand ───────────────────────────────────────────────────────────────────────────────────────

export function Logo({ s = 26 }: { s?: number }) {
  // The app icon's mark: white passes over orange at the top, orange over white at the bottom.
  // The gaps are cut out, so it sits on any background.
  const id = useId()
  const left = { x: 84, y: 178, width: 212, height: 156, rx: 78 }
  const right = { ...left, x: 216 }
  return (
    <svg aria-hidden="true" width={s} height={s} viewBox="56 56 400 400" fill="none" strokeWidth="44">
      <mask id={`${id}o`} maskUnits="userSpaceOnUse" x="56" y="56" width="400" height="400">
        <path d="M56 56h400v400H56z" fill="#fff" /><rect {...right} stroke="#000" strokeWidth="72" /><path d="M56 262h264v194H56z" fill="#fff" />
      </mask>
      <mask id={`${id}w`} maskUnits="userSpaceOnUse" x="56" y="56" width="400" height="400">
        <path d="M56 56h400v400H56z" fill="#fff" /><rect {...left} stroke="#000" strokeWidth="72" /><path d="M56 56h400v206H56z" fill="#fff" />
      </mask>
      <rect {...left} stroke="var(--mark-a)" mask={`url(#${id}o)`} /><rect {...right} stroke="var(--mark-b)" mask={`url(#${id}w)`} />
    </svg>
  )
}

// ── People and places ───────────────────────────────────────────────────────────────────────────

const TINTS = [1, 2, 3, 4, 5, 6].map((n) => `var(--tint-${n})`)
function tintOf(name: string) {
  let h = 0
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0
  return TINTS[h % TINTS.length]
}

export function Avatar({ name, url, s = 48 }: { name: string; url?: string | null; s?: number }) {
  const [broken, setBroken] = useState(false)
  const size = { width: s, height: s, borderRadius: `calc(${s}px * var(--r-av))`, fontSize: s * 0.38 }
  if (url && !broken) return <img src={mediaUrl(url)} alt="" className="a-avatar" style={size} onError={() => setBroken(true)} />
  return <span aria-hidden="true" className="a-avatar" style={{ ...size, background: tintOf(name) }}>{[...name.trim()][0]?.toUpperCase() ?? '?'}</span>
}

// ── Controls ────────────────────────────────────────────────────────────────────────────────────

export function Row({ icon, tile, title, sub, end, onClick, danger }: {
  icon?: IconName; tile?: string; title: ReactNode; sub?: ReactNode; end?: ReactNode; onClick?: (e: MouseEvent<HTMLButtonElement>) => void; danger?: boolean
}) {
  const body = (
    <>
      {icon && <Icon n={icon} s={22} className={danger ? '' : 'a-ac'} />}
      <span className="flex-1 min-w-0">
        <span className="block wrap-anywhere">{title}</span>
        {sub && <span className="block a-mu">{sub}</span>}
      </span>
      {end}
      {onClick && <Icon n="next" s={18} flip className="opacity-60" />}
    </>
  )
  const style = { ...(danger && { color: 'var(--red)', '--tile': 'var(--red)' }), ...(tile && { '--tile': tile }) } as CSSProperties
  return onClick ? <button type="button" className="a-row" style={style} onClick={onClick}>{body}</button> : <div className="a-row" style={style}>{body}</div>
}

export function Toggle({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="a-toggle" onClick={() => onChange(!on)} />
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="a-label">{label}</span>
      <input {...input} className={`a-input ${input.className ?? ''}`} />
      {hint && <span className="a-label" style={{ padding: '6px 4px 0', fontSize: 13 }}>{hint}</span>}
    </label>
  )
}

export function Area({ label, ...area }: { label: string } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <label className="block"><span className="a-label">{label}</span><textarea rows={3} dir={area.value ? 'auto' : undefined} {...area} className="a-input resize-none" /></label>
}

// Android's back button closes the newest open sheet before it leaves the screen (lib/native.ts).
const sheets: object[] = []
export function useBackCloses(onClose: () => void) {
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    const me = {}
    sheets.push(me)
    const onBack = (e: Event) => { if (!e.defaultPrevented && sheets.at(-1) === me) { e.preventDefault(); latest.current() } }
    window.addEventListener('app-back', onBack)
    return () => { sheets.splice(sheets.indexOf(me), 1); window.removeEventListener('app-back', onBack) }
  }, [])
}

// Drawn at the end of the app, not where it is written: inside the top bar it lay under the tabs.
// `over` puts it above another sheet or dialog.
export function Sheet({ title, children, onClose, label, over }: { title?: string; label?: string; children: ReactNode; onClose: () => void; over?: boolean }) {
  useEscapeKey(onClose)
  useBackCloses(onClose)
  const closeLabel = tr(document.documentElement.lang.toUpperCase(), 'close')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus() }, [])
  return createPortal(
    <div className={`a-sheet-bg ${over ? 'over' : ''}`} onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title ?? label} className="a-sheet outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center min-h-[44px]">
          <h2 className="m-0 flex-1 min-w-0 text-[22px] font-bold wrap-anywhere">{title}</h2>
          <button type="button" className="a-ic -me-3" aria-label={closeLabel} onClick={onClose}><Icon n="x" /></button>
        </div>
        {children}
      </div>
    </div>, document.querySelector('.a-app') ?? document.body)
}

// A small card that grows out of what was tapped (`at`) and stays beside it: below, above, or as
// near as the screen allows. For short choices; forms and questions use Sheet.
export function Pop({ at, label, children, onClose, over, wide, role = 'dialog' }: { at: Element; label: string; children: ReactNode; onClose: () => void; over?: boolean; wide?: boolean; role?: 'dialog' | 'menu' }) {
  useEscapeKey(onClose)
  useBackCloses(onClose)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!
    function place() {
      if (!at.isConnected) return
      const a = at.getBoundingClientRect(), width = document.documentElement.clientWidth, height = window.innerHeight
      if (!wide) el.style.minWidth = `${Math.min(Math.max(176, at instanceof HTMLSelectElement ? a.width : 0), width - 24)}px`
      const w = el.offsetWidth, h = el.offsetHeight
      const right = a.left + a.width / 2 > width / 2
      const up = a.bottom + 6 + h > height - 12 && a.top - 6 - h >= 12
      el.style.left = `${Math.max(12, Math.min(right ? a.right - w : a.left, width - 12 - w))}px`
      el.style.top = `max(12px + var(--sat), min(${up ? a.top - 6 - h : a.bottom + 6}px, 100dvh - 12px - var(--sab) - ${h}px))`
      el.style.transformOrigin = `${up ? 'bottom' : 'top'} ${right ? 'right' : 'left'}`
    }
    place()
    el.focus({ preventScroll: true })
    // The keyboard going away moves the button; another month makes the card taller.
    const size = 'ResizeObserver' in window ? new ResizeObserver(place) : null
    size?.observe(el)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, { passive: true })
    return () => { size?.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place) }
  }, [at, wide])
  return createPortal(
    <div className={`a-pop-bg ${over ? 'over' : ''}`} onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div ref={box} tabIndex={-1} role={role} aria-label={label} className={`a-pop outline-none ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>, document.querySelector('.a-app') ?? document.body)
}

// `on` makes it one of several to choose from, instead of something to do.
export type MenuItem = { key?: string; icon?: IconName; title: ReactNode; sub?: ReactNode; on?: boolean; danger?: boolean; disabled?: boolean; onClick?: () => void }
export function Menu({ items, onClose, ...pop }: { at: Element; label: string; items: MenuItem[]; onClose: () => void; over?: boolean }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.querySelector('[aria-checked=true]')?.scrollIntoView?.({ block: 'nearest' }) }, [])
  function move(e: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const all = [...list.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    all.at((all.indexOf(document.activeElement as HTMLButtonElement) + step) % all.length)?.focus()
  }
  return (
    <Pop {...pop} role="menu" onClose={onClose}>
      <div ref={list} className="a-menu" onKeyDown={move}>
        {items.map((x, i) => (
          <button key={x.key ?? i} type="button" role={x.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={x.on} disabled={x.disabled || !x.onClick} className={x.danger ? 'a-red' : ''} onClick={() => { onClose(); x.onClick!() }}>
            {x.icon && <Icon n={x.icon} s={20} />}
            <span className="flex-1 min-w-0 wrap-anywhere"><span className="block">{x.title}</span>{x.sub && <span className="block a-mu font-normal">{x.sub}</span>}</span>
            {x.on && <Icon n="check" s={18} />}
          </button>
        ))}
      </div>
    </Pop>
  )
}

const LANGS = [['EN', 'English'], ['HE', 'עברית'], ['AR', 'العربية']] as const

// The app has one language per phone: until an owner signs in (their business's saved language
// takes over then), both sides follow the same choice.
export function useAppLang(side: 'customer' | 'owner') {
  const owner = useAuth()
  const customer = useCustomerAuth()
  const lang = side === 'owner' ? owner.language : customer.language
  function setLang(l: string) {
    if (side === 'customer') { customer.setLang(l); if (!owner.isAuthenticated) owner.setLang(l) }
    else { owner.setLang(l); if (!customer.isAuthenticated) customer.setLang(l) }
  }
  return { lang, setLang }
}

export function LangSeg({ value, onChange }: { value: string; onChange: (l: string) => void }) {
  return (
    <div className="a-seg">
      {LANGS.map(([k, label]) => (
        <button key={k} type="button" className={`a-chip ${value === k ? 'on' : ''}`} aria-pressed={value === k} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  )
}

export const LangMenu = ({ value, onChange, ...menu }: { at: Element; value: string; onChange: (l: string) => void; onClose: () => void }) => (
  <Menu {...menu} label={tr(value, 'language')} items={LANGS.map(([k, name]) => ({ key: k, title: <bdi lang={k.toLowerCase()}>{name}</bdi>, on: value === k, onClick: () => onChange(k) }))} />
)

export function LangPill({ value, onChange }: { value: string; onChange: (l: string) => void }) {
  const [at, setAt] = useState<Element | null>(null)
  return (
    <>
      <button type="button" aria-label={tr(value, 'language')} aria-haspopup="menu" aria-expanded={!!at} onClick={(e) => setAt(e.currentTarget)}
        className="min-h-[44px] flex items-center gap-1.5 text-[15px] font-medium">
        <Icon n="globe" s={18} />{LANGS.find(([k]) => k === value)?.[1] ?? 'English'}<Icon n="next" s={14} className={`transition-transform opacity-70 ${at ? '-rotate-90' : 'rotate-90'}`} />
      </button>
      {at && <LangMenu at={at} value={value} onChange={onChange} onClose={() => setAt(null)} />}
    </>
  )
}

export function ThemeBtn({ lang }: { lang: string }) {
  const { theme, toggleTheme } = useTheme()
  return <button type="button" className="a-ic round" aria-label={tr(lang, 'darkMode')} aria-pressed={theme === 'dark'} onClick={toggleTheme}><Icon n={theme === 'dark' ? 'sun' : 'moon'} /></button>
}

export function DarkRow({ lang }: { lang: string }) {
  const { theme, toggleTheme } = useTheme()
  return <Row icon="moon" title={tr(lang, 'darkMode')} end={<Toggle label={tr(lang, 'darkMode')} on={theme === 'dark'} onChange={toggleTheme} />} />
}

// ── Messages ────────────────────────────────────────────────────────────────────────────────────

const TOAST = 'app-toast'
export const toast = (text: string) => window.dispatchEvent(new CustomEvent(TOAST, { detail: text }))

export function ToastHost() {
  const [text, setText] = useState('')
  useEffect(() => {
    let timer = 0
    const show = (e: Event) => {
      setText((e as CustomEvent<string>).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => setText(''), 3000)
    }
    window.addEventListener(TOAST, show)
    return () => { window.removeEventListener(TOAST, show); clearTimeout(timer) }
  }, [])
  return <div role="status" aria-live="polite">{text && <div className="a-toast">{text}</div>}</div>
}

// Grey shapes where the cards will be, so the screen doesn't jump when they arrive.
export function Loading({ lang }: { lang: string }) {
  return <div role="status" className="a-skel"><span className="sr-only">{tr(lang, 'loading')}</span>{[0, 1, 2].map((n) => <div key={n} aria-hidden="true" className="a-card"><i /><span><b /><b /></span></div>)}</div>
}

export function LoadFailed({ lang, onRetry }: { lang: string; onRetry: () => void }) {
  return (
    <div className="text-center py-10 flex flex-col items-center gap-3">
      <p className="a-mu">{tr(lang, 'loadFail')}</p>
      <button type="button" className="a-btn soft" onClick={onRetry}>{tr(lang, 'tryAgain')}</button>
    </div>
  )
}

const BADGE: Record<string, [string, AnyKey]> = {
  CONFIRMED: ['ok', 'statusConfirmed'], COMPLETED: ['', 'statusCompleted'],
  CANCELLATION_PENDING: ['ask', 'cancellationRequestedBadge'], CANCELLED: ['off', 'statusCancelled'],
}
export function StatusBadge({ lang, status }: { lang: string; status: string }) {
  const [cls, key] = BADGE[status] ?? BADGE.CANCELLED
  return <span className={`a-badge ${cls}`}>{tr(lang, key)}</span>
}
