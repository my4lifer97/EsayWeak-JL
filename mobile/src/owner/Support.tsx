import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { dateLocale } from '../lib/dateLocale'
import { t, type TKey } from '../lib/i18n'
import { Area, B, Badge, Body, Err, Field, Form, H2, Head, Loading, LoadFailed, ltr, Quiet, Screen, Submit, T, useColors, V } from '../kit/ui'
import { Select } from '../kit/pickers'

const CATEGORIES = ['WhatsAppBot', 'Appointments', 'Account', 'Payment', 'Suggestion', 'Other', 'DeleteAccount'] as const
type Message = { id: string; fromAdmin: boolean; text: string; createdAt: string }
type Ticket = { id: string; reference: string; category: string; subject: string; status: 'Open' | 'Closed'; createdAt: string; updatedAt: string; messages: Message[] }
const KEY = ['admin-support-tickets']
const when = (iso: string, lang: string) => `${format(parseISO(iso), 'd MMM', { locale: dateLocale(lang) })}, ${ltr(format(parseISO(iso), 'HH:mm'))}`

// Opens a ticket, which is emailed to support, and shows the owner's tickets with support's answers.
export default function Support() {
  const { language: lang } = useAuth()
  const client = useQueryClient()
  const [category, setCategory] = useState(''), [subject, setSubject] = useState(''), [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [sent, setSent] = useState(false)
  const { data: tickets = [], isLoading, isLoadingError, refetch } = useQuery<Ticket[]>({ queryKey: KEY, queryFn: () => api.get('/admin/support/tickets').then((r) => r.data), refetchInterval: 60_000 })
  async function submit() {
    setError(''); setSent(false); setBusy(true)
    try {
      await api.post('/admin/support/tickets', { category, subject: subject.trim(), message: message.trim() })
      setCategory(''); setSubject(''); setMessage(''); setSent(true)
      void client.invalidateQueries({ queryKey: KEY })
    } catch (err) { setError(apiError(err) ?? t(lang, 'supportSendFailed')) } finally { setBusy(false) }
  }
  return (
    <Screen head={<Head lang={lang} back="/admin/business" title={t(lang, 'navSupport')} />}>
      <Body>
        <T c="a-mu">{t(lang, 'supportIntro')}</T>
        <V c="a-card gap-3.5">
          <Form lang={lang} onSubmit={() => void submit()}>
            <H2>{t(lang, 'supportNewTicket')}</H2>
            <Select label={t(lang, 'supportCategory')} prompt={t(lang, 'supportChooseCategory')} required value={category} onChange={setCategory} options={CATEGORIES.map((c) => ({ value: c, label: t(lang, `supportCat_${c}` as TKey) }))} />
            <Field label={t(lang, 'supportSubject')} required maxLength={120} value={subject} onChange={setSubject} />
            <Area label={t(lang, 'supportMessage')} required rows={5} maxLength={4000} value={message} onChange={setMessage} />
            <Err>{error}</Err>
            {sent && <T role="status" c="text-ok text-sm">{t(lang, 'supportSent')}</T>}
            <Submit disabled={busy}>{t(lang, 'supportSend')}</Submit>
          </Form>
        </V>
        <H2>{t(lang, 'supportMyTickets')}</H2>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} /> : tickets.length === 0 ? <Quiet>{t(lang, 'supportNoTickets')}</Quiet> : tickets.map((x) => <Card key={x.id} ticket={x} lang={lang} />)}
      </Body>
    </Screen>
  )
}

function Card({ ticket, lang }: { ticket: Ticket; lang: string }) {
  const client = useQueryClient(), C = useColors()
  const [open, setOpen] = useState(false), [reply, setReply] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const answered = ticket.status === 'Open' && ticket.messages[ticket.messages.length - 1]?.fromAdmin
  async function send() {
    setBusy(true); setError('')
    try { await api.post(`/admin/support/tickets/${ticket.id}/messages`, { text: reply.trim() }); setReply(''); void client.invalidateQueries({ queryKey: KEY }) }
    catch (err) { setError(apiError(err) ?? t(lang, 'supportSendFailed')) } finally { setBusy(false) }
  }
  return (
    <V c="a-card gap-3">
      <B c="flex items-start gap-3" aria-expanded={open} onPress={() => setOpen(!open)}>
        <V c="flex-1"><T auto c="font-semibold">{ticket.subject}</T><T c="a-mu mt-1">{ltr(`#${ticket.reference}`)} · {t(lang, `supportCat_${ticket.category}` as TKey)} · {when(ticket.updatedAt, lang)}</T></V>
        <Badge look={answered ? 'ok' : ticket.status === 'Open' ? 'ask' : ''}>{t(lang, answered ? 'supportFromTeam' : ticket.status === 'Open' ? 'supportStatusOpen' : 'supportStatusClosed')}</Badge>
      </B>
      {open && (
        <>
          {ticket.messages.map((m) => (
            <V key={m.id} c="bg-up rounded-[18px] p-3" s={{ borderWidth: 1.5, borderColor: m.fromAdmin ? C.accent : 'transparent' }}>
              <T c="a-mu text-[13px] mb-1">{t(lang, m.fromAdmin ? 'supportFromTeam' : 'supportFromYou')} · {when(m.createdAt, lang)}</T><T auto c="text-[15px]">{m.text}</T>
            </V>
          ))}
          {ticket.status === 'Closed' ? <T c="a-mu">{t(lang, 'supportClosedNote')}</T> : (
            <>
              <Area label={t(lang, 'supportReplyPlaceholder')} value={reply} maxLength={4000} onChange={setReply} />
              <Err>{error}</Err>
              <B c="a-btn" disabled={busy || !reply.trim()} onPress={() => void send()}>{t(lang, 'supportReplySend')}</B>
            </>
          )}
        </>
      )}
    </V>
  )
}
