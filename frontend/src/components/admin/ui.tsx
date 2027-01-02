import type { ReactNode } from 'react'
import { t } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'

// The owner pages' usual look, for the pages that came from the phone app (2027-01-02).
export const CARD = 'bg-surface border border-line rounded-2xl p-6'
export const ROW = 'w-full text-start bg-surface border border-line rounded-xl px-5 py-4 flex items-center gap-3'
export const PRIMARY = 'bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral text-sm font-medium px-4 py-2 rounded-lg transition-colors'
export const SECONDARY = 'border border-line text-ink hover:bg-cream disabled:opacity-50 text-sm font-medium px-4 py-2 rounded-lg transition-colors'
export const INPUT = 'w-full bg-cream border border-line rounded-lg px-3 py-2.5 text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral'
export const LINK = 'text-sm text-coral-dark hover:text-coral disabled:opacity-50'

export function Modal({ title, lang, wide = false, onClose, children }: { title: ReactNode; lang: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <div onClick={onClose} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true"
        className={`bg-surface rounded-2xl p-6 w-full border border-line max-h-[90vh] overflow-y-auto ${wide ? 'max-w-lg' : 'max-w-sm'}`}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <h2 className="text-ink font-semibold text-lg min-w-0 wrap-anywhere">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t(lang, 'close')}
            className="shrink-0 -m-2 w-11 h-11 flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-cream text-2xl leading-none transition-colors">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Avatar({ name, url, className = 'w-11 h-11' }: { name: string; url?: string | null; className?: string }) {
  return url
    ? <img src={mediaUrl(url)} alt="" className={`${className} shrink-0 rounded-full object-cover border border-line`} />
    : <span aria-hidden className={`${className} shrink-0 rounded-full bg-coral-tint text-coral-dark font-bold flex items-center justify-center`}>{[...name.trim()][0] ?? '·'}</span>
}

// Loading, a failed load with a retry, or the children.
export function Loaded({ lang, query, children }: { lang: string; query: { isLoading: boolean; isLoadingError: boolean; refetch: () => unknown }; children: ReactNode }) {
  if (query.isLoading) return <div className="text-muted py-12 text-center">{t(lang, 'loading')}</div>
  if (query.isLoadingError) return (
    <div className="text-muted py-12 text-center">
      <p className="mb-3">{t(lang, 'loadFail')}</p>
      <button type="button" onClick={() => void query.refetch()} className={SECONDARY}>{t(lang, 'retry')}</button>
    </div>
  )
  return children
}

export function Empty({ title, sub }: { title: string; sub?: string }) {
  return <div className="text-center text-muted py-16"><div className="text-ink font-medium">{title}</div>{sub && <div className="text-sm mt-1">{sub}</div>}</div>
}

// The pages' own small tabs.
export function Tabs<K extends string>({ value, items, onChange }: { value: K; items: [K, ReactNode][]; onChange: (k: K) => void }) {
  return (
    <div className="flex gap-1 bg-surface rounded-xl p-1 border border-line w-fit max-w-full overflow-x-auto">
      {items.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={`px-4 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${value === k ? 'bg-coral text-on-coral' : 'text-muted hover:text-ink'}`}>{label}</button>
      ))}
    </div>
  )
}

export function Switch({ label, hint, on, disabled, onChange }: { label: string; hint?: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
        className="mt-1 w-4 h-4 rounded border-line bg-cream text-coral focus:ring-coral focus:ring-offset-surface" />
      <span>
        <span className="block text-sm font-medium text-ink">{label}</span>
        {hint && <span className="block text-muted text-sm mt-0.5">{hint}</span>}
      </span>
    </label>
  )
}
