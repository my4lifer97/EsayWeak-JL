import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useDraft } from '../lib/drafts'
import { itemName } from '../lib/i18n'
import { call } from '../lib/native'
import { Avatar, B, Body, Count, Head, Icon, LoadFailed, Loading, ltr, Menu, Nothing, Screen, Search, Seg, T, toast, useEnv, useGo, useQ, V, type At } from '../kit/ui'
import { Attached } from '../customer/Account'
import Chat, { ChatList, EndTalk, useChatPage, type ChatPage } from '../shared/Chat'
import { tr } from '../strings'
import { CancelOptions, NewAppointment } from './BookingSheets'
import type { CustomerSelection } from './CustomerPicker'
import { useComing, useOwnerChats, useServices, useSettings } from './data'
import { handOver, websiteUrl } from './parts'
import ReadyMessages from './ReadyMessages'
import { useSaveSettings } from './saving'

export function OwnerChats() {
  const { language: lang } = useAuth()
  const go = useGo()
  const [q, setQ] = useState(''), [fresh, setFresh] = useState(false), [busy, setBusy] = useState(false)
  const { data = [], isLoading, isError, refetch } = useOwnerChats(q.trim())
  const { data: settings } = useSettings()
  const save = useSaveSettings()
  // Someone waiting for an answer to talk counts as unread too.
  const waiting = data.filter((c) => c.unread > 0 || c.talk === 'asked')
  const rows = fresh ? waiting : data
  const off = settings?.chatbotInquiryEnabled === false
  async function turnOn() {
    setBusy(true)
    if (await save({ chatbotInquiryEnabled: true })) toast(tr(lang, 'onNow'))
    setBusy(false)
  }
  return (
    <Screen tabbed head={<Head lang={lang} big title={tr(lang, 'navChats')} right={<B c="a-ic" label={tr(lang, 'chatSet')} onPress={() => go('/admin/settings/chat')}><Icon n="gear" /></B>} />}>
      <Body>
        <Search value={q} onChange={setQ} label={tr(lang, 'searchPlaceholder')} lang={lang} />
        <Seg value={fresh ? 'new' : 'all'} onChange={(k) => setFresh(k === 'new')} items={[['all', tr(lang, 'all')], ['new', waiting.length ? <V key="n" c="flex items-center gap-2"><T>{tr(lang, 'unreadF')}</T><Count n={waiting.length} /></V> : tr(lang, 'unreadF')]]} />
        {off ? (
          <V c="a-card">
            <V c="flex items-start gap-3"><Icon n="chat" c="a-ac" style={{ marginTop: 2 }} /><V c="flex-1"><T c="text-[17px] font-semibold">{tr(lang, 'offT2')}</T><T c="a-mu mt-1">{tr(lang, 'offB2')}</T></V></V>
            <B c="a-btn lg mt-4" disabled={busy} onPress={() => void turnOn()}>{tr(lang, 'pushYes')}</B>
          </V>
        ) : <T c="a-mu">{tr(lang, 'introO')}</T>}
        {isLoading ? <Loading lang={lang} /> : isError && data.length === 0 ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : rows.length === 0 ? (off && !q && !fresh ? null : <Nothing icon="chat" title={tr(lang, q ? 'noCustomersFound' : fresh ? 'noneThere' : 'noChatsO')} />)
          : <ChatList side="owner" rows={rows} lang={lang} onOpen={(c) => go(`/admin/app-chats/${c.id}`)} />}
      </Body>
    </Screen>
  )
}

type Writer = { accountId: string; name: string; phone: string; customerId: string | null }
// Someone who has only written so far is not a saved customer yet, so the forms get their details.
const customerOf = (p: Writer): CustomerSelection => p.customerId ? { customerId: p.customerId, label: p.name }
  : { customerName: p.name.split(' ')[0], customerFamilyName: p.name.split(' ').slice(1).join(' '), customerPhone: p.phone }

export function OwnerThread() {
  const accountId = useQ().accountId ?? ''
  const { user, language: lang } = useAuth()
  const go = useGo(), { sat } = useEnv()
  const base = `/admin/app-chats/${accountId}`
  const { data: page } = useChatPage<ChatPage & { customer: Writer }>(api, 'owner', base)
  const who = page?.customer, talking = page?.talk === 'open'
  const { data: coming = [] } = useComing()
  const next = who?.customerId ? coming.find((a) => a.customer.id === who.customerId && a.status === 'CONFIRMED') : undefined
  const [draft, setDraft] = useDraft(`${user?.id} ${accountId}`)
  const [open, setOpen] = useState<'ready' | 'book' | 'end' | null>(null)
  const [tools, setTools] = useState<At | null>(null), [links, setLinks] = useState<At | null>(null)
  const queryClient = useQueryClient()
  const { data: services = [] } = useServices()
  function refresh() { for (const key of ['app-chat', 'app-chats', 'appointments']) void queryClient.invalidateQueries({ queryKey: [key] }) }
  async function sendLink(service?: { id: string; name: string }) {
    const url = websiteUrl(user?.slug)
    try {
      await api.post(`${base}/messages`, { text: service ? `${tr(lang, 'bookHere').replace('{service}', service.name)}\n${url}/book?itemId=${service.id}` : url })
      refresh()
      toast(tr(lang, 'chatsLinkSent'))
    } catch { toast(tr(lang, 'notSent')) }
  }
  return (
    <V c="flex-1" s={{ paddingTop: sat }}>
      <Head lang={lang} back="/admin/chats" right={<B c="a-ic" label={tr(lang, 'actions')} disabled={!who} onPress={setTools}><Icon n="plus" /></B>} title={
        <V c="flex items-center gap-3"><Avatar name={who?.name ?? ' '} s={44} /><V c="flex-1"><T c="truncate text-[17px] font-semibold">{who?.name}</T><T c="a-mu">{tr(lang, 'customer')}</T></V></V>} />
      <Chat http={api} base={base} files="/admin/app-chats/attachments" side="owner" name={who?.name ?? ''} lang={lang} draft={draft} onDraft={setDraft}
        top={next && <Attached date={next.date} time={next.startTime} sub={itemName(next.item, lang)} lang={lang} onPress={() => go(`/admin/appointments/${next.id}`)} />} />
      {tools && who && <Menu at={tools} label={tr(lang, 'actions')} onClose={() => setTools(null)} items={[
        { icon: 'cal', title: tr(lang, 'chatsBookAppointment'), onClick: () => setOpen('book') },
        { icon: 'repeat', title: tr(lang, 'chatsAddRecurring'), onClick: () => { handOver(customerOf(who)); go('/admin/recurring') } },
        ...(talking ? [{ icon: 'share', title: tr(lang, 'chatsSendLink'), onClick: () => setLinks(tools) } as const] : []),
        { icon: 'list', title: tr(lang, 'chatsCustomerAppointments'), onClick: () => go(`/admin/appointments?show=all&q=${encodeURIComponent(who.phone)}`) },
        ...(talking ? [{ icon: 'chat', title: tr(lang, 'chatsReady'), onClick: () => setOpen('ready') } as const] : []),
        { icon: 'phone', title: tr(lang, 'call'), sub: ltr(who.phone), onClick: () => call(who.phone) },
        ...(talking ? [{ icon: 'check', title: tr(lang, 'endTalk'), onClick: () => setOpen('end') } as const] : []),
      ]} />}
      {links && <Menu at={links} label={tr(lang, 'chatsSendLink')} onClose={() => setLinks(null)} items={[
        { icon: 'share', title: tr(lang, 'anySvc'), onClick: () => void sendLink() },
        ...services.filter((s) => s.isBookable).map((s) => ({ key: s.id, icon: 'tag', title: itemName(s, lang), onClick: () => void sendLink({ id: s.id, name: itemName(s, lang) }) }) as const),
      ]} />}
      {open === 'end' && <EndTalk http={api} base={base} side="owner" lang={lang} onClose={() => setOpen(null)} />}
      {open === 'ready' && who && <ReadyMessages lang={lang} phone={who.phone} onClose={() => setOpen(null)} onPick={(text) => { setDraft(text); setOpen(null) }} />}
      {open === 'book' && who && <NewAppointment lang={lang} onClose={() => { setOpen(null); refresh() }} initialCustomer={customerOf(who)} />}
    </V>
  )
}

// Answering a customer's request to cancel, from Alerts.
export function DecideCancel({ id, lang, onClose }: { id: string; lang: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { data: settings } = useSettings()
  function done() {
    for (const key of ['notifications', 'appointments']) void queryClient.invalidateQueries({ queryKey: [key] })
    onClose()
  }
  return <CancelOptions lang={lang} appointmentId={id} waitlistEnabled={settings?.waitlistEnabled ?? false} pending onClose={onClose} onDone={done} />
}
