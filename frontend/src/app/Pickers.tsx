import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addMonths, format, getDaysInMonth, isValid, parseISO, startOfMonth } from 'date-fns'
import { dateLocale } from '../lib/dateLocale'
import { openExternal } from '../lib/native'
import Icon, { type IconName } from './icons'
import { tr, type AnyKey } from './strings'
import { Row, Sheet, toast } from './ui'

// The app's own date, time, list and share windows, in place of the phone's. Pages keep their
// ordinary <input type="date">, <input type="time"> and <select> (most are shared with the website,
// which keeps the browser's own); inside the app a tap on one opens a sheet here instead.

type Field = HTMLInputElement | HTMLSelectElement
type Open = { kind: 'date'; el: HTMLInputElement; title?: string } | { kind: 'time'; el: HTMLInputElement; title?: string } | { kind: 'list'; el: HTMLSelectElement; title?: string } | { kind: 'share'; url: string; title: string }

const FIELDS = 'input[type="date"], input[type="time"]'
const SHARE = 'app-share'
export const shareLink = (url: string, title: string) => window.dispatchEvent(new CustomEvent(SHARE, { detail: { url, title } }))

function fieldOf(target: EventTarget | null): Field | null {
  if (!(target instanceof Element)) return null
  const el = target.closest<Field>(`${FIELDS}, select`)
  return el && !el.disabled && !(el instanceof HTMLInputElement && el.readOnly) && !(el instanceof HTMLSelectElement && el.multiple) ? el : null
}

// What the page calls the field: its own label, or the label standing just above it.
function nameOf(el: Element): string | undefined {
  const label = (el as HTMLInputElement).labels?.[0]
  const around = label?.contains(el)
  const before = el.previousElementSibling
  // A label around a tick or a radio names that choice, not a date field that sits inside it.
  const text = el.getAttribute('aria-label')
    ?? (around ? (label!.control === el ? label!.querySelector('span')?.textContent : null) : label?.textContent)
    ?? (before instanceof HTMLLabelElement && !before.control ? before.textContent : null)
    ?? el.getAttribute('placeholder')
  return text?.replace(/[*:]/g, '').trim() || undefined
}

// Sets the value the way typing would, so React's onChange runs.
function setValue(el: Field, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

// A date field shows its value the way the phone is set. app.css shows this text instead.
function showValues(lang: string) {
  for (const el of document.querySelectorAll<HTMLInputElement>(FIELDS)) {
    const date = el.type === 'date'
    const day = date && el.value ? parseISO(el.value) : null
    const text = !el.value ? tr(lang, date ? 'pickDate' : 'pickTime') : day ? format(day, 'd MMM yyyy', { locale: dateLocale(lang) }) : el.value
    if (el.dataset.shown !== text) el.dataset.shown = text
    el.toggleAttribute('data-empty', !el.value)
  }
}

export default function Pickers({ lang }: { lang: string }) {
  const [open, setOpen] = useState<Open | null>(null)

  useEffect(() => {
    showValues(lang)
    const seen = new MutationObserver(() => showValues(lang))
    seen.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['value'] })
    return () => seen.disconnect()
  }, [lang])

  useEffect(() => {
    const show = (el: Field) => {
      ;(document.activeElement as HTMLElement | null)?.blur() // puts the keyboard away
      const title = nameOf(el)
      setOpen(el instanceof HTMLSelectElement ? { kind: 'list', el, title } : { kind: el.type === 'date' ? 'date' : 'time', el, title })
    }
    // The phone's list opens on the press, its date and time windows on the click.
    const press = (e: Event) => { if (fieldOf(e.target)) e.preventDefault() }
    const click = (e: Event) => { const el = fieldOf(e.target); if (el) { e.preventDefault(); show(el) } }
    const key = (e: KeyboardEvent) => {
      const el = fieldOf(e.target)
      if (!el || !['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) return
      e.preventDefault()
      show(el)
    }

    // A field left empty or filled in wrong: our own words instead of the phone's bubble.
    let told = false
    const invalid = (e: Event) => {
      e.preventDefault()
      const el = e.target as HTMLInputElement
      el.setAttribute('aria-invalid', 'true')
      if (told) return
      told = true
      setTimeout(() => { told = false })
      const name = nameOf(el)
      toast(el.validity.typeMismatch && el.type === 'email' ? tr(lang, 'badEmail')
        : `${tr(lang, el.validity.valueMissing ? 'fillIn' : 'checkField')}${name ? `: ${name}` : ''}`)
      el.focus({ preventScroll: true })
      el.scrollIntoView({ block: 'center' })
    }
    const fixed = (e: Event) => (e.target as Element).removeAttribute?.('aria-invalid')
    const share = (e: Event) => setOpen({ kind: 'share', ...(e as CustomEvent<{ url: string; title: string }>).detail })

    document.addEventListener('mousedown', press, true)
    document.addEventListener('click', click, true)
    document.addEventListener('keydown', key, true)
    document.addEventListener('invalid', invalid, true)
    document.addEventListener('input', fixed, true)
    window.addEventListener(SHARE, share)
    return () => {
      document.removeEventListener('mousedown', press, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('invalid', invalid, true)
      document.removeEventListener('input', fixed, true)
      window.removeEventListener(SHARE, share)
    }
  }, [lang])

  // Android's back button on one of the website's dialogs: close it as its ✕ does (which asks first
  // about unsaved changes), or as Escape does where there is no ✕.
  useEffect(() => {
    const onBack = (e: Event) => {
      const dialog = [...document.querySelectorAll('.a-app .fixed.inset-0')].at(-1)
      if (!dialog || document.querySelector('.a-sheet')) return
      e.preventDefault()
      const x = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === '✕')
      if (x) x.click()
      else document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    }
    window.addEventListener('app-back', onBack)
    return () => window.removeEventListener('app-back', onBack)
  }, [])

  // Escape closes this window only, not the dialog it was opened from.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setOpen(null) } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  if (!open) return null
  const close = () => { setOpen(null); if (open.kind !== 'share') open.el.focus({ preventScroll: true }) }
  const pick = (value: string) => { if (open.kind !== 'share' && open.el.isConnected) setValue(open.el, value); close() }

  let title = open.title, body: ReactNode
  if (open.kind === 'date') { title ??= tr(lang, 'pickDate'); body = <DatePick lang={lang} el={open.el} onPick={pick} /> }
  else if (open.kind === 'time') { title ??= tr(lang, 'pickTime'); body = <TimePick lang={lang} value={open.el.value} onPick={pick} /> }
  else if (open.kind === 'list') { title ??= tr(lang, 'pickAny'); body = <ListPick el={open.el} title={title} onPick={pick} /> }
  else { title = tr(lang, 'shareLink'); body = <Share lang={lang} url={open.url} title={open.title} onDone={close} /> }
  return <Sheet over title={title} onClose={close}>{body}</Sheet>
}

function DatePick({ lang, el, onPick }: { lang: string; el: HTMLInputElement; onPick: (v: string) => void }) {
  const today = format(new Date(), 'yyyy-MM-dd')
  const { value, min, max } = el
  const [month, setMonth] = useState(() => {
    const at = parseISO(value || (min > today ? min : today))
    return startOfMonth(isValid(at) ? at : new Date())
  })
  const locale = dateLocale(lang)
  const ym = format(month, 'yyyy-MM')
  const allowed = (d: string) => (!min || d >= min) && (!max || d <= max)
  return (
    <>
      <div className="flex items-center">
        <button type="button" className="a-ic -ms-3" aria-label={tr(lang, 'monthBefore')} disabled={!!min && ym <= min.slice(0, 7)} onClick={() => setMonth(addMonths(month, -1))}><Icon n="back" flip /></button>
        <p className="flex-1 text-center font-semibold text-[17px]" aria-live="polite">{format(month, 'LLLL yyyy', { locale })}</p>
        <button type="button" className="a-ic -me-3" aria-label={tr(lang, 'monthAfter')} disabled={!!max && ym >= max.slice(0, 7)} onClick={() => setMonth(addMonths(month, 1))}><Icon n="next" flip /></button>
      </div>
      <div className="a-cal">
        {/* 4 January 2026 was a Sunday. */}
        {[0, 1, 2, 3, 4, 5, 6].map((n) => <span key={n} aria-hidden="true">{format(new Date(2026, 0, 4 + n), 'EEEEE', { locale })}</span>)}
        {Array.from({ length: getDaysInMonth(month) }, (_, i) => {
          const day = `${ym}-${String(i + 1).padStart(2, '0')}`
          return (
            <button key={day} type="button" style={i === 0 ? { gridColumnStart: month.getDay() + 1 } : undefined} disabled={!allowed(day)}
              className={`${day === value ? 'on' : ''} ${day === today ? 'now' : ''}`} aria-pressed={day === value} aria-current={day === today ? 'date' : undefined}
              aria-label={format(parseISO(day), 'd MMMM yyyy', { locale })} onClick={() => onPick(day)}>{i + 1}</button>
          )
        })}
      </div>
      <div className="flex gap-3">
        {value && !el.required && <button type="button" className="a-btn soft flex-1" onClick={() => onPick('')}>{tr(lang, 'clearIt')}</button>}
        {allowed(today) && <button type="button" className="a-btn soft flex-1" onClick={() => onPick(today)}>{tr(lang, 'today')}</button>}
      </div>
    </>
  )
}

const two = (n: number) => String(n).padStart(2, '0')

function TimePick({ lang, value, onPick }: { lang: string; value: string; onPick: (v: string) => void }) {
  const [hour, setHour] = useState(() => (value ? Number(value.slice(0, 2)) : 9))
  const [minute, setMinute] = useState(() => (value ? Number(value.slice(3, 5)) : 0))
  function step(by: number) {
    const at = (hour * 60 + minute + by + 1440) % 1440
    setHour(Math.floor(at / 60)); setMinute(at % 60)
  }
  const grid = (label: AnyKey, options: number[], now: number, set: (n: number) => void) => (
    <div role="group" aria-label={tr(lang, label)}>
      <p className="a-label">{tr(lang, label)}</p>
      <div className="a-clock" dir="ltr">
        {options.map((n) => <button key={n} type="button" className={n === now ? 'on' : ''} aria-pressed={n === now} onClick={() => set(n)}>{two(n)}</button>)}
      </div>
    </div>
  )
  return (
    <>
      <div className="flex items-center justify-center gap-4" dir="ltr">
        <button type="button" className="a-ic a-step" aria-label={tr(lang, 'minuteLess')} onClick={() => step(-1)}><span aria-hidden="true">−</span></button>
        <output className="text-[40px] leading-none font-bold tabular-nums" aria-live="polite">{two(hour)}:{two(minute)}</output>
        <button type="button" className="a-ic a-step" aria-label={tr(lang, 'minuteMore')} onClick={() => step(1)}><span aria-hidden="true">+</span></button>
      </div>
      {grid('hourL', Array.from({ length: 24 }, (_, n) => n), hour, setHour)}
      {grid('minuteL', Array.from({ length: 12 }, (_, n) => n * 5), minute, setMinute)}
      <button type="button" className="a-btn lg" onClick={() => onPick(`${two(hour)}:${two(minute)}`)}>{tr(lang, 'doneB')}</button>
    </>
  )
}

function ListPick({ el, title, onPick }: { el: HTMLSelectElement; title: string; onPick: (v: string) => void }) {
  // A page's "choose…" line is a prompt, not a choice; once something is chosen it can undo it.
  const options = [...el.options].filter((o) => !(o.value === '' && (el.required || /^[—-]?$/.test(o.text.trim()) || (o.selected && 'prompt' in o.dataset))))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector('[aria-checked="true"]')?.scrollIntoView?.({ block: 'nearest' }) }, [])
  return (
    <div ref={box} role="radiogroup" aria-label={title} className="a-options">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.selected} disabled={o.disabled} onClick={() => onPick(o.value)}>
          <span className="flex-1 min-w-0 wrap-anywhere"><bdi>{o.text}</bdi></span>
          {o.selected && <Icon n="check" />}
        </button>
      ))}
    </div>
  )
}

function Share({ lang, url, title, onDone }: { lang: string; url: string; title: string; onDone: () => void }) {
  const text = encodeURIComponent(`${title}\n${url}`), link = encodeURIComponent(url)
  const go = (to: string) => () => { onDone(); if (to.startsWith('http')) void openExternal(to); else window.location.href = to }
  async function copy() {
    onDone()
    try { await navigator.clipboard.writeText(url); toast(tr(lang, 'copied')) } catch { toast(url) }
  }
  const ways: [IconName, string, () => void][] = [
    ['doc', tr(lang, 'copyLink'), () => void copy()],
    ['chat', 'WhatsApp', go(`https://wa.me/?text=${text}`)],
    ['phone', tr(lang, 'viaSms'), go(`sms:?body=${text}`)],
    ['mail', tr(lang, 'viaMail'), go(`mailto:?subject=${encodeURIComponent(title)}&body=${link}`)],
    ['globe', 'Facebook', go(`https://www.facebook.com/sharer/sharer.php?u=${link}`)],
  ]
  return (
    <>
      <p className="a-mu wrap-anywhere" dir="ltr">{url.replace(/^https?:\/\//, '')}</p>
      <div>{ways.map(([icon, name, onClick]) => <Row key={name} icon={icon} title={name} onClick={onClick} />)}</div>
    </>
  )
}
