import { useId, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import { mediaUrl } from '../lib/media'
import { useTheme } from '../lib/theme'
import { useEscapeKey } from '../components/useEscapeKey'
import Icon, { type IconName } from './icons'
import { tr, type AnyKey } from './strings'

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
  return <button type="button" className="a-ic" aria-label={tr(lang, 'back')} onClick={onClick}><Icon n="back" s={20} flip /></button>
}

// Screen header: round back button, title, optional button at the end. `big` is a tab's own title.
export function Head({ lang, title, back, big, right }: {
  lang: string; title?: ReactNode; back?: string | (() => void); big?: boolean; right?: ReactNode
}) {
  const goBack = useBack(typeof back === 'string' ? back : '/')
  return (
    <header className="a-head">
      {back && <BackBtn lang={lang} onClick={typeof back === 'function' ? back : goBack} />}
      <h1 className={big ? 'big' : ''}>{title}</h1>
      {right}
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
      <rect {...left} stroke="#FF9A62" mask={`url(#${id}o)`} /><rect {...right} stroke="#F6F1EA" mask={`url(#${id}w)`} />
    </svg>
  )
}

export function Links() {
  return (
    <svg aria-hidden="true" className="links" width="200" height="100" viewBox="200 0 190 100" fill="none" stroke="#17494E" strokeWidth="16">
      <rect x="214" y="-22" width="130" height="68" rx="34" /><rect x="296" y="12" width="130" height="68" rx="34" />
    </svg>
  )
}

// ── People and places ───────────────────────────────────────────────────────────────────────────

const TINTS = ['#A34A28', '#8A4B6B', '#46703F', '#2F6A70', '#6B5A2A', '#54508A']
function tintOf(name: string) {
  let h = 0
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0
  return TINTS[h % TINTS.length]
}

export function Avatar({ name, url, s = 48 }: { name: string; url?: string | null; s?: number }) {
  const [broken, setBroken] = useState(false)
  const size = { width: s, height: s, borderRadius: s * 0.35, fontSize: s * 0.38 }
  if (url && !broken) return <img src={mediaUrl(url)} alt="" className="a-avatar" style={size} onError={() => setBroken(true)} />
  return <span aria-hidden="true" className="a-avatar" style={{ ...size, background: tintOf(name) }}>{[...name.trim()][0]?.toUpperCase() ?? '?'}</span>
}

// Drawn scene per kind of business; any other kind gets the Torlink links on its own colour.
const SCENES: Record<string, { bg: string; paths: [string, string][] }> = {
  barber: { bg: '#7A3520', paths: [['#4E2114', 'M0 110H350V150H0Z'], ['#F3E3CF', 'M62 24h34v86H62ZM56 14h46v12H56ZM56 104h46v12H56Z'], ['#0F3B3F', 'M62 44l34-20v16L62 60ZM62 74l34-20v16L62 90ZM62 104l34-20v16l-20 10H62Z'], ['#D98B4A', 'M186 26h108a14 14 0 0 1 14 14v56H172V40a14 14 0 0 1 14-14Z']] },
  beauty: { bg: '#6B3552', paths: [['#45203A', 'M0 118H350V150H0Z'], ['#F0C9B8', 'M175 12a52 52 0 1 0 .1 0Z'], ['#9A5B7B', 'M175 22a42 42 0 1 0 .1 0Z'], ['#FFB547', 'M66 74h22v44H66ZM70 52h14v22H70ZM262 88h40v30h-40ZM272 76h20v12h-20Z']] },
  clinic: { bg: '#35563A', paths: [['#213A27', 'M0 116H350V150H0Z'], ['#EFE6D2', 'M118 78h114a12 12 0 0 1 12 12v12H106V90a12 12 0 0 1 12-12ZM116 102h12v18h-12ZM222 102h12v18h-12Z'], ['#8DB56B', 'M286 116c-6-30 2-60 18-82c12 24 10 56-6 82ZM282 116c-20-10-30-28-30-50c20 8 32 26 34 50Z'], ['#FFB547', 'M52 26h16v16h16v16H68v16H52V58H36V42h16Z']] },
}
function sceneFor(type: string | null | undefined) {
  if (!type) return null
  if (/barber|hair/.test(type)) return SCENES.barber
  if (/beauty|nail|spa|makeup|cosmet|brow|lash|tattoo/.test(type)) return SCENES.beauty
  if (/clinic|medical|dent|physio|therap|doctor|health|massage/.test(type)) return SCENES.clinic
  return null
}

export function Cover({ type, name, h }: { type?: string | null; name: string; h: number }) {
  const scene = sceneFor(type)
  return (
    <svg aria-hidden="true" width="100%" height={h} viewBox="0 0 350 150" preserveAspectRatio="xMidYMid slice" className="block"
      style={{ background: scene?.bg ?? tintOf(name) }}>
      {scene ? scene.paths.map(([fill, d]) => <path key={d} fill={fill} d={d} />)
        : <g fill="none" stroke="#fff" strokeOpacity=".16" strokeWidth="17"><rect x="60" y="34" width="140" height="74" rx="37" /><rect x="152" y="62" width="140" height="74" rx="37" /></g>}
    </svg>
  )
}

export function Stars({ value, s = 16 }: { value: number; s?: number }) {
  return (
    <span className="a-ac inline-flex" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} width={s} height={s} viewBox="0 0 24 24" fill={n <= Math.round(value) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
          <path d="M12 4l2.500 5.100 5.500.8-4 3.900 1 5.600-5-2.700-5 2.700 1-5.600-4-3.900 5.500-.8z" />
        </svg>
      ))}
    </span>
  )
}

// ── Controls ────────────────────────────────────────────────────────────────────────────────────

export function Row({ icon, title, sub, end, onClick, danger }: {
  icon?: IconName; title: ReactNode; sub?: ReactNode; end?: ReactNode; onClick?: () => void; danger?: boolean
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
  const style = danger ? { color: 'var(--red)' } : undefined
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
  return <label className="block"><span className="a-label">{label}</span><textarea rows={3} {...area} className="a-input resize-none" /></label>
}

export function Sheet({ title, children, onClose, label }: { title?: string; label?: string; children: ReactNode; onClose: () => void }) {
  useEscapeKey(onClose)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus() }, [])
  return (
    <div className="a-sheet-bg" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title ?? label} className="a-sheet outline-none" onClick={(e) => e.stopPropagation()}>
        {title && <h2 className="m-0 text-[21px] font-bold wrap-anywhere">{title}</h2>}
        {children}
      </div>
    </div>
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

export function LangPill({ value, onChange }: { value: string; onChange: (l: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-label={tr(value, 'language')} onClick={() => setOpen(true)}
        className="h-11 px-3.5 rounded-full flex items-center gap-[7px] text-sm font-semibold" style={{ background: 'var(--hero-dark)', color: '#f6f1ea' }}>
        <Icon n="globe" s={18} />{LANGS.find(([k]) => k === value)?.[1] ?? 'English'}
      </button>
      {open && (
        <Sheet title={tr(value, 'language')} onClose={() => setOpen(false)}>
          <div className="a-card" style={{ padding: 0 }}><LangSeg value={value} onChange={(l) => { onChange(l); setOpen(false) }} /></div>
        </Sheet>
      )}
    </>
  )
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
