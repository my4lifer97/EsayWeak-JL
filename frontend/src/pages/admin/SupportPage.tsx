import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { dateLocale } from '../../lib/dateLocale'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { t, type TKey } from '../../lib/i18n'

const SUPPORT_CATEGORIES = ['WhatsAppBot', 'Appointments', 'Account', 'Payment', 'Suggestion', 'Other'] as const

type SupportMessage = { id: string; fromAdmin: boolean; text: string; createdAt: string }
type Ticket = {
  id: string; reference: string; category: string; subject: string; status: 'Open' | 'Closed'
  createdAt: string; updatedAt: string; messages: SupportMessage[]
}
type Contact = { email: string | null; phone: string | null }

const TICKETS_KEY = ['admin-support-tickets']
const inputCls = 'w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-coral'

// Owner's Support page: the platform's contact details, a form that opens a ticket (emailed to
// support), and the owner's tickets with support's answers. See backend SupportController.
export default function SupportPage() {
  const { language: lang } = useAuth()
  const queryClient = useQueryClient()
  const [category, setCategory] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const { data: contact } = useQuery<Contact>({
    queryKey: ['admin-support-contact'],
    queryFn: () => api.get('/admin/support/contact').then((r) => r.data),
  })
  const { data: tickets = [], isLoading } = useQuery<Ticket[]>({
    queryKey: TICKETS_KEY,
    queryFn: () => api.get('/admin/support/tickets').then((r) => r.data),
    refetchInterval: 60000,
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSent(false)
    if (!category) { setError(t(lang, 'supportChooseCategory')); return }
    setBusy(true)
    try {
      await api.post('/admin/support/tickets', { category, subject: subject.trim(), message: message.trim() })
      setCategory(''); setSubject(''); setMessage('')
      setSent(true)
      queryClient.invalidateQueries({ queryKey: TICKETS_KEY })
    } catch (err) {
      setError(apiError(err) ?? t(lang, 'supportSendFailed'))
    } finally { setBusy(false) }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-ink mb-2">{t(lang, 'navSupport')}</h1>
      <p className="text-muted text-sm mb-6">{t(lang, 'supportIntro')}</p>

      {(contact?.email || contact?.phone) && (
        <div className="bg-surface border border-line rounded-2xl p-4 mb-6">
          <h2 className="text-ink font-semibold mb-2">{t(lang, 'supportContact')}</h2>
          <div className="space-y-1 text-sm">
            {contact.email && (
              <div><span className="text-muted">{t(lang, 'supportEmailLabel')}: </span>
                <a href={`mailto:${contact.email}`} className="text-coral hover:underline wrap-anywhere"><bdi dir="ltr">{contact.email}</bdi></a></div>
            )}
            {contact.phone && (
              <div><span className="text-muted">{t(lang, 'supportPhoneLabel')}: </span>
                <a href={`tel:${contact.phone}`} className="text-coral hover:underline"><bdi dir="ltr">{contact.phone}</bdi></a></div>
            )}
          </div>
        </div>
      )}

      <form onSubmit={submit} className="bg-surface border border-line rounded-2xl p-4 mb-8 space-y-3">
        <h2 className="text-ink font-semibold">{t(lang, 'supportNewTicket')}</h2>
        <label className="block">
          <span className="text-muted text-xs">{t(lang, 'supportCategory')}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            <option value="">{t(lang, 'supportChooseCategory')}</option>
            {SUPPORT_CATEGORIES.map((c) => <option key={c} value={c}>{t(lang, `supportCat_${c}` as TKey)}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-muted text-xs">{t(lang, 'supportSubject')}</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} required dir="auto" className={inputCls} />
        </label>
        <label className="block">
          <span className="text-muted text-xs">{t(lang, 'supportMessage')}</span>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={4000} required rows={5} dir="auto" className={inputCls} />
        </label>
        {error && <div className="text-red-500 text-sm">{error}</div>}
        {sent && <div className="text-green-600 dark:text-green-400 text-sm">{t(lang, 'supportSent')}</div>}
        <button type="submit" disabled={busy}
          className="bg-coral hover:bg-coral-dark text-white font-semibold rounded-lg px-5 py-2 text-sm disabled:opacity-50">
          {t(lang, 'supportSend')}
        </button>
      </form>

      <h2 className="text-ink font-semibold mb-3">{t(lang, 'supportMyTickets')}</h2>
      {isLoading ? (
        <div className="text-muted py-8 text-center">{t(lang, 'loading')}</div>
      ) : tickets.length === 0 ? (
        <div className="text-muted py-8 text-center">{t(lang, 'supportNoTickets')}</div>
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => <TicketCard key={ticket.id} ticket={ticket} lang={lang} />)}
        </div>
      )}
    </div>
  )
}

function TicketCard({ ticket, lang }: { ticket: Ticket; lang: string }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lastFromAdmin = ticket.messages[ticket.messages.length - 1]?.fromAdmin

  async function sendReply(e: FormEvent) {
    e.preventDefault()
    if (!reply.trim()) return
    setBusy(true)
    setError('')
    try {
      await api.post(`/admin/support/tickets/${ticket.id}/messages`, { text: reply.trim() })
      setReply('')
      queryClient.invalidateQueries({ queryKey: TICKETS_KEY })
    } catch (err) {
      setError(apiError(err) ?? t(lang, 'supportSendFailed'))
    } finally { setBusy(false) }
  }

  return (
    <div className="bg-surface border border-line rounded-2xl">
      <button type="button" onClick={() => setOpen(!open)} className="w-full text-start p-4 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-ink font-medium wrap-anywhere">{ticket.subject}</div>
          <div className="text-muted text-xs mt-1">
            <bdi dir="ltr">#{ticket.reference}</bdi> · {t(lang, `supportCat_${ticket.category}` as TKey)} ·{' '}
            {format(parseISO(ticket.updatedAt), 'MMM d, HH:mm', { locale: dateLocale(lang) })}
          </div>
        </div>
        <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${ticket.status === 'Open'
          ? (lastFromAdmin ? 'bg-coral text-white' : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300')
          : 'bg-cream text-muted border border-line'}`}>
          {lastFromAdmin && ticket.status === 'Open' ? t(lang, 'supportFromTeam') : t(lang, ticket.status === 'Open' ? 'supportStatusOpen' : 'supportStatusClosed')}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-2">
          {ticket.messages.map((m) => (
            <div key={m.id} className={`rounded-xl p-3 text-sm ${m.fromAdmin ? 'bg-coral/10 border border-coral/30' : 'bg-cream border border-line'}`}>
              <div className="text-muted text-xs mb-1">
                {t(lang, m.fromAdmin ? 'supportFromTeam' : 'supportFromYou')} · {format(parseISO(m.createdAt), 'MMM d, HH:mm', { locale: dateLocale(lang) })}
              </div>
              <div className="text-ink whitespace-pre-wrap wrap-anywhere" dir="auto">{m.text}</div>
            </div>
          ))}
          {ticket.status === 'Closed' ? (
            <div className="text-muted text-sm pt-1">{t(lang, 'supportClosedNote')}</div>
          ) : (
            <form onSubmit={sendReply} className="pt-1 space-y-2">
              <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} maxLength={4000} dir="auto"
                placeholder={t(lang, 'supportReplyPlaceholder')} className={inputCls} />
              {error && <div className="text-red-500 text-sm">{error}</div>}
              <button type="submit" disabled={busy || !reply.trim()}
                className="bg-coral hover:bg-coral-dark text-white font-semibold rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">
                {t(lang, 'supportReplySend')}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
