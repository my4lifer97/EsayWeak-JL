import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { itemName, t, type TKey } from '../../lib/i18n'
import AppointmentDetailsModal from '../../components/admin/AppointmentDetailsModal'
import { BlockButton, MessageButton } from '../../components/admin/CustomerActions'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import { dayName, fullName, useFollowers, useOwnerCustomers, type Appointment, type OwnerCustomer } from '../../components/admin/ownerData'
import { toast } from '../../components/admin/toast'
import { Avatar, CARD, Empty, INPUT, Loaded, PRIMARY, ROW, SECONDARY, Tabs } from '../../components/admin/ui'
import { useUnsavedChangesGuard } from '../../components/admin/useUnsavedChangesGuard'

const PAGE = 60
const visitsOf = (c: OwnerCustomer, lang: string) => (c.visits === 0 ? t(lang, 'noVisitYet') : `${c.visits} ${t(lang, c.visits === 1 ? 'visit1' : 'visitsW')}`)
const SEARCH = 'w-full max-w-md bg-surface border border-line rounded-lg px-3 py-2 text-ink text-sm placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral'

// ?id= opens one customer's card, ?tab=followers the people who follow the page.
export default function CustomersPage() {
  const { language: lang } = useAuth()
  const [params, setParams] = useSearchParams()
  const id = params.get('id')
  const tab = params.get('tab') === 'followers' ? 'followers' : 'customers'
  if (id) return <CustomerCard key={id} id={id} lang={lang} onBack={() => setParams(tab === 'followers' ? { tab } : {})} />
  const open = (customerId: string) => setParams(tab === 'followers' ? { tab, id: customerId } : { id: customerId })
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-ink mb-6">{t(lang, 'custs')}</h1>
      <div className="mb-4">
        <Tabs value={tab} onChange={(k) => setParams(k === 'followers' ? { tab: k } : {}, { replace: true })}
          items={[['customers', t(lang, 'custs')], ['followers', t(lang, 'followersT')]]} />
      </div>
      {tab === 'customers' ? <Customers lang={lang} onOpen={open} /> : <Followers lang={lang} onOpen={open} />}
    </div>
  )
}

function More({ lang, onClick }: { lang: string; onClick: () => void }) {
  return <div className="text-center pt-2"><button onClick={onClick} className="text-sm text-coral-dark hover:text-coral">{t(lang, 'loadMore')}</button></div>
}

// Everyone who booked here, the latest visitor first.
function Customers({ lang, onOpen }: { lang: string; onOpen: (id: string) => void }) {
  const query = useOwnerCustomers()
  const [text, setText] = useState('')
  const [shown, setShown] = useState(PAGE)
  const q = text.trim().toLowerCase()
  // 050... and +97250... are the same number.
  const digits = q.replace(/\D/g, '').replace(/^0/, '')
  const found = (query.data ?? []).filter((c) => !q || fullName(c).toLowerCase().includes(q) || (digits.length > 2 && c.phone.replace(/\D/g, '').includes(digits)))
  return (
    <Loaded lang={lang} query={query}>
      {query.data?.length === 0 ? <Empty title={t(lang, 'custNone')} sub={t(lang, 'custNoneS')} /> : (
        <>
          <input type="search" dir="auto" value={text} onChange={(e) => { setText(e.target.value); setShown(PAGE) }}
            placeholder={t(lang, 'searchPlaceholder')} aria-label={t(lang, 'searchPlaceholder')} className={`${SEARCH} mb-4`} />
          {found.length === 0 ? <Empty title={t(lang, 'custNoMatch')} /> : (
            <div className="space-y-2">
              {found.slice(0, shown).map((c) => (
                <button key={c.id} onClick={() => onOpen(c.id)} className={`${ROW} hover:bg-cream transition-colors`}>
                  <Avatar name={fullName(c)} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-ink font-medium truncate">{fullName(c)}</span>
                    <span className="block text-muted text-sm">
                      {visitsOf(c, lang)}
                      {c.nextVisit ? ` · ${t(lang, 'nextW')} ${dayName(c.nextVisit, lang)}` : c.lastVisit ? ` · ${t(lang, 'lastW')} ${dayName(c.lastVisit, lang)}` : ''}
                    </span>
                  </span>
                  {c.blocked && <span className="shrink-0 text-xs px-2 py-0.5 rounded-full bg-cream text-muted border border-line">{t(lang, 'blockedW')}</span>}
                </button>
              ))}
              {found.length > shown && <More lang={lang} onClick={() => setShown(shown + PAGE)} />}
            </div>
          )}
        </>
      )}
    </Loaded>
  )
}

// Everyone who follows the page, the newest first. One click blocks someone.
function Followers({ lang, onOpen }: { lang: string; onOpen: (id: string) => void }) {
  const query = useFollowers()
  const [text, setText] = useState('')
  const [only, setOnly] = useState<'all' | 'open' | 'blocked'>('all')
  const [shown, setShown] = useState(PAGE)
  const q = text.trim().toLowerCase()
  const found = (query.data ?? []).filter((f) => f.name.toLowerCase().includes(q) && (only === 'all' || f.blocked === (only === 'blocked')))
  return (
    <Loaded lang={lang} query={query}>
      {query.data?.length === 0 ? <Empty title={t(lang, 'follNone')} sub={t(lang, 'follNoneS')} /> : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <input type="search" dir="auto" value={text} onChange={(e) => { setText(e.target.value); setShown(PAGE) }}
              placeholder={t(lang, 'follFind')} aria-label={t(lang, 'follFind')} className={`${SEARCH} flex-1 min-w-48`} />
            <Tabs value={only} onChange={(k) => { setOnly(k); setShown(PAGE) }} items={[['all', t(lang, 'all')], ['open', t(lang, 'openF')], ['blocked', t(lang, 'blockedF')]]} />
          </div>
          {found.length === 0 ? <Empty title={t(lang, q ? 'custNoMatch' : only === 'blocked' ? 'noneBlocked' : 'noneThere')} /> : (
            <div className="space-y-2">
              {found.slice(0, shown).map((f) => {
                const who = (
                  <>
                    <Avatar name={f.name} />
                    <span className="min-w-0">
                      <span className="block text-ink font-medium truncate">{f.name}</span>
                      {(f.blocked || f.customerId) && <span className="block text-muted text-sm">{t(lang, f.blocked ? 'blockedW' : 'custT')}</span>}
                    </span>
                  </>
                )
                return (
                  <div key={f.accountId} className={ROW}>
                    {f.customerId
                      ? <button onClick={() => onOpen(f.customerId!)} className="min-w-0 flex-1 text-start flex items-center gap-3">{who}</button>
                      : <span className="min-w-0 flex-1 flex items-center gap-3">{who}</span>}
                    <BlockButton accountId={f.accountId} blocked={f.blocked} lang={lang} />
                  </div>
                )
              })}
              {found.length > shown && <More lang={lang} onClick={() => setShown(shown + PAGE)} />}
            </div>
          )}
        </>
      )}
    </Loaded>
  )
}

// One customer: reach them, book for them, private notes, and everything they had here.
function CustomerCard({ id, lang, onBack }: { id: string; lang: string; onBack: () => void }) {
  const query = useOwnerCustomers()
  const c = query.data?.find((x) => x.id === id)
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<Appointment | null>(null)
  const list = useQuery({
    queryKey: ['appointments', 'customer', id],
    queryFn: () => api.get<Appointment[]>('/admin/appointments', { params: { filter: 'all', customerId: id, take: 200 } }).then((r) => r.data),
  })
  const at = (a: Appointment) => a.date + a.startTime
  const coming = (list.data ?? []).filter((a) => a.status === 'CONFIRMED').sort((a, b) => at(a).localeCompare(at(b)))
  const over = (list.data ?? []).filter((a) => a.status !== 'CONFIRMED').sort((a, b) => at(b).localeCompare(at(a)))
  const rows = (title: TKey, all: Appointment[]) => all.length > 0 && (
    <section className={CARD}>
      <h2 className="text-ink font-semibold mb-3">{t(lang, title)}</h2>
      <div className="space-y-2">
        {all.map((a) => (
          <button key={a.id} onClick={() => setOpen(a)} className="w-full text-start flex items-center justify-between gap-3 bg-cream hover:bg-coral-tint/40 rounded-lg px-4 py-2.5 transition-colors">
            <span className="min-w-0">
              <span className="block text-ink text-sm font-medium truncate">{itemName(a.item, lang)}</span>
              <span className="block text-muted text-xs">{dayName(a.date, lang)} <bdi dir="ltr">{a.startTime}</bdi></span>
            </span>
            {(a.noShow || a.status === 'CANCELLED' || a.pendingCancellationApproval) && (
              <span className={`shrink-0 text-xs font-medium ${a.noShow ? 'text-red-600 dark:text-red-400' : a.status === 'CANCELLED' ? 'text-muted' : 'text-amber-700 dark:text-amber-400'}`}>
                {t(lang, a.noShow ? 'noShow' : a.status === 'CANCELLED' ? 'statusCancelled' : 'cancellationRequestedBadge')}
              </span>
            )}
          </button>
        ))}
      </div>
    </section>
  )
  return (
    <div className="max-w-3xl">
      <button onClick={onBack} className="text-muted hover:text-ink text-sm mb-4"><span className="rtl:rotate-180 inline-block">←</span> {t(lang, 'custs')}</button>
      <Loaded lang={lang} query={query}>
        {!c ? <Empty title={t(lang, 'custNoMatch')} /> : (
          <div className="space-y-6">
            <section className={CARD}>
              <div className="flex items-center gap-4">
                <Avatar name={fullName(c)} className="w-16 h-16 text-2xl" />
                <div className="min-w-0">
                  <h1 className="text-2xl font-bold text-ink wrap-anywhere">{fullName(c)}</h1>
                  <div className="text-muted text-sm mt-0.5">
                    {visitsOf(c, lang)}{c.lastVisit && ` · ${t(lang, 'lastW')} ${dayName(c.lastVisit, lang)}`}{!!c.noShows && ` · ${t(lang, 'noShowN').replace('{n}', String(c.noShows))}`}
                  </div>
                  <div className="text-muted text-sm"><bdi dir="ltr">{c.phone}</bdi></div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-5">
                <button onClick={() => setAdding(true)} className={PRIMARY}>{t(lang, 'newAppointment')}</button>
                <MessageButton customer={c} lang={lang} className={SECONDARY} />
                <a href={`tel:${c.phone}`} className={SECONDARY}>📞 {t(lang, 'call')}</a>
                {c.accountId && <span className="ms-auto"><BlockButton accountId={c.accountId} blocked={c.blocked} lang={lang} /></span>}
              </div>
              {c.blocked && <p className="text-muted text-sm mt-3">{t(lang, 'blockedO')}</p>}
            </section>
            {c.ownerNotes !== undefined && <Notes c={c} lang={lang} />}
            <Loaded lang={lang} query={list}>{rows('comingW', coming)}{rows('before', over)}</Loaded>
          </div>
        )}
      </Loaded>
      {adding && c && <NewAppointmentModal lang={lang} initialCustomer={{ customerId: c.id, label: `${fullName(c)} · ${c.phone}` }} onClose={() => setAdding(false)} />}
      {open && <AppointmentDetailsModal key={open.id} id={open.id} initial={open} lang={lang} onClose={() => setOpen(null)} />}
    </div>
  )
}

// What the owner writes for themselves about a customer.
function Notes({ c, lang }: { c: OwnerCustomer; lang: string }) {
  const client = useQueryClient()
  const saved = c.ownerNotes ?? ''
  const [text, setText] = useState(saved)
  const [busy, setBusy] = useState(false)
  const changed = text.trim() !== saved
  const leaving = useUnsavedChangesGuard(changed, lang)
  async function save() {
    setBusy(true)
    try {
      await api.put(`/admin/customers/${c.id}/notes`, { notes: text.trim() })
      await Promise.all(['owner-customers', 'appointments', 'dashboard'].map((key) => client.invalidateQueries({ queryKey: [key] })))
      toast(t(lang, 'noteSaved'))
    } catch (err) { toast(apiError(err) ?? t(lang, 'failedToSave'), true) } finally { setBusy(false) }
  }
  return (
    <section className={CARD}>
      <label htmlFor="customer-notes" className="text-ink font-semibold block mb-1">{t(lang, 'privT')}</label>
      <p className="text-muted text-sm mb-3">{t(lang, 'privS')}</p>
      <textarea id="customer-notes" dir="auto" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} className={`${INPUT} resize-none`} />
      {changed && <button disabled={busy} onClick={() => void save()} className={`${PRIMARY} mt-3`}>{t(lang, busy ? 'saving' : 'saveNote')}</button>}
      {leaving}
    </section>
  )
}
