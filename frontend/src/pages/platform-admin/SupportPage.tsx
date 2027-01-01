import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { platformAdminApi } from '../../lib/platformAdminApi'
import { apiError } from '../../lib/apiError'
import ThemeToggle from '../../components/ThemeToggle'

type Summary = {
  id: string; reference: string; category: string; subject: string; status: 'Open' | 'Closed'
  createdAt: string; updatedAt: string; businessId: string; businessName: string; businessSlug: string
  lastFromAdmin: boolean; messageCount: number
}
type Message = { id: string; fromAdmin: boolean; text: string; createdAt: string }
type Detail = {
  id: string; reference: string; category: string; subject: string; status: 'Open' | 'Closed'
  createdAt: string; updatedAt: string; closedAt: string | null; businessId: string; businessName: string; businessSlug: string
  businessEmail: string; businessPhone: string | null; messages: Message[]
}

const TABS = ['Open', 'Closed', 'All'] as const
type Tab = (typeof TABS)[number]

const CATEGORY_LABELS: Record<string, string> = {
  WhatsAppBot: 'WhatsApp bot', Appointments: 'Appointments & calendar', Account: 'Account & login',
  Payment: 'Payment', Suggestion: 'Suggestion', Other: 'Other', DeleteAccount: 'Delete my account',
}

const SUPPORT_OPEN_COUNT_KEY = ['platform-admin-support-open-count']
const when = (iso: string) => format(parseISO(iso), 'MMM d, yyyy HH:mm')

// Support tickets from business owners (backend SupportController). Opening a ticket here shows
// the owner's email and phone, so the admin can call or write directly, or add a note that the
// owner sees on their Support page and gets by email. ?ticket=<id> opens one (the alert email links it).
export default function PlatformAdminSupportPage() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>('Open')
  const openId = params.get('ticket')

  const { data: tickets } = useQuery<Summary[]>({
    queryKey: ['platform-admin-support', tab],
    queryFn: () => platformAdminApi.get('/platform-admin/support/tickets', { params: { status: tab } }).then((r) => r.data),
    refetchInterval: 60000,
  })

  function select(id: string | null) {
    const next = new URLSearchParams(params)
    if (id) next.set('ticket', id); else next.delete('ticket')
    setParams(next, { replace: true })
  }

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ['platform-admin-support'] })
    queryClient.invalidateQueries({ queryKey: SUPPORT_OPEN_COUNT_KEY })
  }

  return (
    <div className="min-h-screen bg-cream text-ink p-6">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <Link to="/platform-admin" className="text-muted hover:text-ink text-sm inline-block">← Back</Link>
          <ThemeToggle />
        </div>
        <h1 className="text-xl font-bold mb-6">Support tickets</h1>

        <div className="flex gap-1 mb-4">
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${tab === t ? 'bg-coral text-on-coral' : 'text-muted hover:text-ink hover:bg-surface'}`}>
              {t}
            </button>
          ))}
        </div>

        <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-2">
            {!tickets ? (
              <div className="text-muted text-sm py-8 text-center">Loading…</div>
            ) : tickets.length === 0 ? (
              <div className="text-muted text-sm py-8 text-center">No {tab === 'All' ? '' : tab.toLowerCase() + ' '}tickets.</div>
            ) : tickets.map((t) => (
              <button key={t.id} onClick={() => select(t.id)}
                className={`w-full text-left bg-surface border rounded-xl p-3 transition-colors ${openId === t.id ? 'border-coral' : 'border-line hover:border-muted'}`}>
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm wrap-anywhere">{t.subject}</div>
                    <div className="text-muted text-xs mt-1 wrap-anywhere">
                      {t.businessName} · {CATEGORY_LABELS[t.category] ?? t.category}
                    </div>
                    <div className="text-muted text-xs">#{t.reference} · {when(t.updatedAt)}</div>
                  </div>
                  {t.status === 'Open' && !t.lastFromAdmin && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300 shrink-0">Waiting for you</span>
                  )}
                  {t.status === 'Closed' && <span className="text-xs px-2 py-0.5 rounded-full bg-cream text-muted border border-line shrink-0">Closed</span>}
                </div>
              </button>
            ))}
          </div>

          <div>
            {openId ? <TicketDetail id={openId} onChanged={refresh} onClose={() => select(null)} />
              : <div className="text-muted text-sm py-8 text-center">Choose a ticket.</div>}
          </div>
        </div>
      </div>
    </div>
  )
}

function TicketDetail({ id, onChanged, onClose }: { id: string; onChanged: () => void; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = ['platform-admin-support-ticket', id]

  const { data: ticket, isError } = useQuery<Detail>({
    queryKey: key,
    queryFn: () => platformAdminApi.get(`/platform-admin/support/tickets/${id}`).then((r) => r.data),
  })

  async function run(action: () => Promise<{ data: Detail }>) {
    setBusy(true)
    setError('')
    try {
      const { data } = await action()
      queryClient.setQueryData(key, data)
      onChanged()
      return true
    } catch (err) {
      setError(apiError(err) ?? 'Something went wrong')
      return false
    } finally { setBusy(false) }
  }

  async function sendNote(e: FormEvent) {
    e.preventDefault()
    if (!note.trim()) return
    if (await run(() => platformAdminApi.post(`/platform-admin/support/tickets/${id}/messages`, { text: note.trim() }))) setNote('')
  }

  if (isError) return <div className="text-muted text-sm py-8 text-center">Ticket not found.</div>
  if (!ticket) return <div className="text-muted text-sm py-8 text-center">Loading…</div>

  return (
    <div className="bg-surface border border-line rounded-2xl p-4 space-y-4">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="font-semibold wrap-anywhere">{ticket.subject}</h2>
          <div className="text-muted text-xs mt-1">
            #{ticket.reference} · {CATEGORY_LABELS[ticket.category] ?? ticket.category} · opened {when(ticket.createdAt)}
            {ticket.status === 'Closed' && ticket.closedAt && <> · closed {when(ticket.closedAt)}</>}
          </div>
        </div>
        <button onClick={onClose} className="text-muted hover:text-ink text-sm" aria-label="Close panel">✕</button>
      </div>

      <div className="bg-cream border border-line rounded-xl p-3 text-sm space-y-1">
        <div className="font-medium wrap-anywhere">
          <Link to={`/platform-admin/businesses/${ticket.businessId}`} className="hover:underline">{ticket.businessName}</Link>
          <span className="text-muted"> /{ticket.businessSlug}</span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <a href={`mailto:${ticket.businessEmail}?subject=${encodeURIComponent(`Re: ticket #${ticket.reference} - ${ticket.subject}`)}`}
            className="text-coral hover:underline wrap-anywhere">✉ {ticket.businessEmail}</a>
          {ticket.businessPhone
            ? <a href={`tel:${ticket.businessPhone}`} className="text-coral hover:underline">📞 {ticket.businessPhone}</a>
            : <span className="text-muted">No phone saved</span>}
        </div>
      </div>

      <div className="space-y-2">
        {ticket.messages.map((m) => (
          <div key={m.id} className={`rounded-xl p-3 text-sm ${m.fromAdmin ? 'bg-coral/10 border border-coral/30' : 'bg-cream border border-line'}`}>
            <div className="text-muted text-xs mb-1">{m.fromAdmin ? 'You (note to owner)' : ticket.businessName} · {when(m.createdAt)}</div>
            <div className="whitespace-pre-wrap wrap-anywhere" dir="auto">{m.text}</div>
          </div>
        ))}
      </div>

      <form onSubmit={sendNote} className="space-y-2">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={4000} dir="auto"
          placeholder="Add a note for the owner. They see it on their Support page and get it by email."
          className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-coral" />
        {error && <div className="text-red-500 text-sm">{error}</div>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || !note.trim()}
            className="bg-coral hover:bg-coral-dark text-on-coral font-semibold rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">
            Send note
          </button>
          {ticket.status === 'Open' ? (
            <button type="button" disabled={busy} onClick={() => run(() => platformAdminApi.post(`/platform-admin/support/tickets/${id}/close`))}
              className="border border-line rounded-lg px-4 py-1.5 text-sm hover:bg-cream disabled:opacity-50">Close ticket</button>
          ) : (
            <button type="button" disabled={busy} onClick={() => run(() => platformAdminApi.post(`/platform-admin/support/tickets/${id}/reopen`))}
              className="border border-line rounded-lg px-4 py-1.5 text-sm hover:bg-cream disabled:opacity-50">Reopen</button>
          )}
        </div>
      </form>
    </div>
  )
}
