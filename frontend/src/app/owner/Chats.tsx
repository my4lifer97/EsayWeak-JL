import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import type { CustomerSelection } from '../../components/admin/CustomerPicker'
import CancelOptionsModal from '../../components/admin/CancelOptionsModal'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import ReadyMessagesModal from '../../components/admin/ReadyMessagesModal'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { itemName } from '../../lib/i18n'
import { Attached } from '../customer/Bookings'
import { Nothing } from '../customer/parts'
import Icon from '../icons'
import Chat, { ChatList, EndTalk, useChatPage, type ChatPage, type Notice, type NoticeAction } from '../shared/Chat'
import { tr } from '../strings'
import { Avatar, Head, LoadFailed, Loading, Row, Sheet, toast } from '../ui'
import { websiteUrl } from './Hub'
import { useComing, useOwnerChats, useServices, useSettings } from './data'

export function OwnerChats() {
  const { language: lang } = useAuth()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [fresh, setFresh] = useState(false)
  const { data = [], isLoading, isError, refetch } = useOwnerChats(q.trim())
  // Someone waiting for an answer to talk counts as unread too.
  const waiting = data.filter((c) => c.unread > 0 || c.talk === 'asked')
  const rows = fresh ? waiting : data
  return (
    <div className="a-screen tabbed">
      <Head lang={lang} mid title={tr(lang, 'navChats')} />
      <div className="a-body">
        <label className="a-search"><Icon n="search" s={20} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr(lang, 'searchPlaceholder')} aria-label={tr(lang, 'searchPlaceholder')} /></label>
        <div className="a-seg">
          <button type="button" className={`a-chip ${fresh ? '' : 'on'}`} aria-pressed={!fresh} onClick={() => setFresh(false)}>{tr(lang, 'all')}</button>
          <button type="button" className={`a-chip ${fresh ? 'on' : ''}`} aria-pressed={fresh} onClick={() => setFresh(true)}>{tr(lang, 'unreadF')}{waiting.length > 0 && <span className="a-count ms-2">{waiting.length}</span>}</button>
        </div>
        <p className="a-mu m-0">{tr(lang, 'introO')}</p>
        {isLoading ? <Loading lang={lang} /> : isError && data.length === 0 ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : rows.length === 0 ? <Nothing icon="chat" title={tr(lang, q ? 'noCustomersFound' : fresh ? 'noneThere' : 'noChatsO')} />
          : <ChatList side="owner" rows={rows} lang={lang} onOpen={(c) => navigate(`/admin/app-chats/${c.id}`)} />}
      </div>
    </div>
  )
}

type Person = { accountId: string; name: string; phone: string; customerId: string | null }
// Someone who has only written so far is not a saved customer yet, so the forms get their details.
const customerOf = (p: Person): CustomerSelection => p.customerId ? { customerId: p.customerId, label: p.name }
  : { customerName: p.name.split(' ')[0], customerFamilyName: p.name.split(' ').slice(1).join(' '), customerPhone: p.phone }
const drafts = new Map<string, string>()

export function OwnerThread() {
  const { accountId = '' } = useParams()
  const { user, language: lang } = useAuth()
  const draftKey = `${user?.id} ${accountId}`
  const navigate = useNavigate()
  const base = `/admin/app-chats/${accountId}`
  const { data: page } = useChatPage<ChatPage & { customer: Person }>(api, 'owner', base)
  const who = page?.customer
  const talking = page?.talk === 'open'
  const { data: coming = [] } = useComing()
  const next = who?.customerId ? coming.find((a) => a.customer.id === who.customerId && a.status === 'CONFIRMED') : undefined
  const [draft, setText] = useState(() => drafts.get(draftKey) ?? '')
  const [open, setOpen] = useState<'tools' | 'ready' | 'book' | 'link' | 'end' | null>(null)
  const [deciding, setDeciding] = useState<string>()
  const queryClient = useQueryClient()
  const { data: services = [] } = useServices()
  const { data: settings } = useSettings()
  function setDraft(v: string) { setText(v); drafts.set(draftKey, v) }

  function refresh() { for (const key of ['app-chat', 'app-chats', 'appointments']) void queryClient.invalidateQueries({ queryKey: [key] }) }
  function onNotice(n: Notice, action: NoticeAction | null) {
    if (action === 'decide') setDeciding(n.appointmentId!)
    else if (n.appointmentId) navigate(`/admin/appointments/${n.appointmentId}`)
  }

  async function sendLink(service?: { id: string; name: string }) {
    setOpen(null)
    const url = websiteUrl(user?.slug)
    try {
      await api.post(`${base}/messages`, { text: service ? `${tr(lang, 'bookHere').replace('{service}', service.name)}\n${url}/book?itemId=${service.id}` : url })
      refresh()
      toast(tr(lang, 'chatsLinkSent'))
    } catch { toast(tr(lang, 'notSent')) }
  }

  return (
    <div className="a-screen" style={{ paddingBottom: 0 }}>
      <Head lang={lang} back="/admin/chats" right={<button type="button" className="a-ic" aria-label={tr(lang, 'actions')} disabled={!who} onClick={() => setOpen('tools')}><Icon n="plus" /></button>} title={
        <span className="flex items-center gap-3"><Avatar name={who?.name ?? ' '} s={44} /><span className="min-w-0"><span className="block text-[17px] font-semibold truncate">{who?.name}</span><span className="block a-mu font-normal">{tr(lang, 'customer')}</span></span></span>} />
      <Chat http={api} base={base} files="/admin/app-chats/attachments" side="owner" name={who?.name ?? ''} lang={lang} quick={['oq1', 'oq2', 'oq3']} draft={draft} onDraft={setDraft} onNotice={onNotice}
        top={next && <Attached date={next.date} time={next.startTime} sub={itemName(next.item, lang)} lang={lang} onClick={() => navigate(`/admin/appointments/${next.id}`)} />} />
      {open === 'tools' && who && (
        <Sheet title={tr(lang, 'actions')} onClose={() => setOpen(null)}>
          <div>
            <Row icon="cal" title={tr(lang, 'chatsBookAppointment')} onClick={() => setOpen('book')} />
            <Row icon="repeat" title={tr(lang, 'chatsAddRecurring')} onClick={() => navigate('/admin/recurring', { state: { customer: customerOf(who) } })} />
            {talking && <Row icon="share" title={tr(lang, 'chatsSendLink')} onClick={() => setOpen('link')} />}
            <Row icon="list" title={tr(lang, 'chatsCustomerAppointments')} onClick={() => navigate(`/admin/appointments?show=all&q=${encodeURIComponent(who.phone)}`)} />
            {talking && <Row icon="chat" title={tr(lang, 'chatsReady')} onClick={() => setOpen('ready')} />}
            <a className="a-row" href={`tel:${who.phone}`}><Icon n="phone" className="a-ac" />{tr(lang, 'call')} <bdi dir="ltr" className="a-mu">{who.phone}</bdi></a>
            {talking && <Row icon="check" title={tr(lang, 'endTalk')} onClick={() => setOpen('end')} />}
          </div>
        </Sheet>
      )}
      {open === 'end' && <EndTalk http={api} base={base} side="owner" lang={lang} onClose={() => setOpen(null)} />}
      {open === 'link' && (
        <Sheet title={tr(lang, 'chatsSendLink')} onClose={() => setOpen(null)}>
          <div>
            <Row icon="share" title={tr(lang, 'anySvc')} onClick={() => void sendLink()} />
            {services.filter((s) => s.isBookable).map((s) => <Row key={s.id} icon="tag" title={itemName(s, lang)} onClick={() => void sendLink({ id: s.id, name: itemName(s, lang) })} />)}
          </div>
        </Sheet>
      )}
      {deciding && <CancelOptionsModal lang={lang} appointmentId={deciding} waitlistEnabled={settings?.waitlistEnabled ?? false} pendingCancellation onClose={() => setDeciding(undefined)} onDone={() => { setDeciding(undefined); refresh() }} />}
      {open === 'ready' && who && <ReadyMessagesModal lang={lang} phone={who.phone} onClose={() => setOpen(null)} onPick={(text) => { setDraft(text); setOpen(null) }} />}
      {open === 'book' && who && (
        <NewAppointmentModal lang={lang} onClose={() => { setOpen(null); refresh() }} initialCustomer={customerOf(who)} />
      )}
    </div>
  )
}
