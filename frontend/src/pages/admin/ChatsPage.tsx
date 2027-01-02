import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, isToday } from 'date-fns'
import { dateLocale } from '../../lib/dateLocale'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { itemName, t, type TKey } from '../../lib/i18n'
import { useIsTouchPrimary } from '../../lib/useIsTouchPrimary'
import UnreadBadge from '../../components/admin/UnreadBadge'
import ChatAlertsModal, { type ChatAlertSettings } from '../../components/admin/ChatAlertsModal'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import ReadyMessagesModal from '../../components/admin/ReadyMessagesModal'
import AppointmentDetailsModal from '../../components/admin/AppointmentDetailsModal'
import { dayName, siteUrl, useBlock, useComing, useOwnerServices, useSaveSettings, type Appointment } from '../../components/admin/ownerData'
import { Modal, PRIMARY } from '../../components/admin/ui'
import { chatDrafts } from '../../lib/chatDrafts'
import type { CustomerSelection } from '../../components/admin/CustomerPicker'

type ChatSummary = {
  accountId: string; name: string; phone: string; lastText: string; lastFromOwner: boolean; lastHasFile: boolean; lastFileType: string | null
  lastAt: string; unread: number; blocked: boolean
}
type ChatAttachment = { id: string; fileName: string; contentType: string }
type ChatMessage = { id: string; fromOwner: boolean; text: string; isRead: boolean; createdAt: string; attachment: ChatAttachment | null }
type Customer = { accountId: string; name: string; phone: string; customerId: string | null }
// talk: 'open' when messages can be sent, 'none' when the owner switched chatting off or blocked the customer.
type Chat = { customer: Customer; messages: ChatMessage[]; hasOlder: boolean; talk: 'none' | 'open'; blocked: boolean }

// What the server takes (AppChatMedia, checked there too).
const ACCEPTED_FILES = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv'
const MAX_FILE_BYTES = 16 * 1024 * 1024
const MAX_VIDEO_BYTES = 25 * 1024 * 1024
const MAX_TEXT = 4000

// A place sent from the app is a message that is only a map address (AppChatMedia.IsPlace).
const PLACE = /^https:\/\/maps\.google\.com\/\?q=[\d.,-]+$/
const isPlace = (text: string) => text.length < 70 && PLACE.test(text)

// The same chats as in the phone app: customers write from the app, the owner answers from either
// place (AppChatController). Polls, since there is no push on the website.
export default function ChatsPage() {
  const { language: lang } = useAuth()
  const isTouch = useIsTouchPrimary()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const selected = params.get('with')

  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(id)
  }, [search])
  const { data: chats = [], isLoading } = useQuery<ChatSummary[]>({
    queryKey: ['app-chats', 'list', query],
    queryFn: () => api.get('/admin/app-chats', { params: query ? { q: query } : {} }).then((r) => r.data),
    refetchInterval: 5000,
    placeholderData: keepPreviousData,
  })
  const [alertsOpen, setAlertsOpen] = useState(false)
  const { data: settings } = useQuery<{ chatbotInquiryEnabled: boolean } & ChatAlertSettings>({
    queryKey: ['settings'],
    queryFn: () => api.get('/admin/settings').then((r) => r.data),
  })
  const save = useSaveSettings(lang)
  const [turningOn, setTurningOn] = useState(false)

  function open(accountId: string | null) {
    setParams(accountId ? { with: accountId } : {}, { replace: !isTouch })
  }

  const offCard = settings && !settings.chatbotInquiryEnabled && (
    <div className="mb-4 rounded-xl border border-line bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <div className="text-ink text-sm font-medium">{t(lang, 'offT2')}</div>
        <div className="text-muted text-sm mt-0.5">{t(lang, 'offB2')}</div>
      </div>
      <button disabled={turningOn} className={PRIMARY}
        onClick={async () => { setTurningOn(true); await save({ chatbotInquiryEnabled: true }); setTurningOn(false) }}>{t(lang, 'pushYes')}</button>
    </div>
  )
  // The page title with the ⚙️ that opens the alert settings.
  const header = (
    <div className="flex items-center justify-between gap-3 mb-4">
      <h1 className="text-2xl font-bold text-ink">{t(lang, 'navChats')}</h1>
      <button onClick={() => setAlertsOpen(true)} disabled={!settings} aria-label={t(lang, 'chatsSettings')} title={t(lang, 'chatsSettings')}
        className="flex items-center gap-2 border border-line bg-surface hover:bg-cream text-ink text-sm font-medium rounded-xl px-3 py-2 disabled:opacity-50">
        <span>⚙️</span><span>{t(lang, 'chatsSettings')}</span>
      </button>
      {alertsOpen && settings && <ChatAlertsModal lang={lang} settings={settings} onClose={() => setAlertsOpen(false)} />}
    </div>
  )
  const list = (
    <>
      <div className="p-3 border-b border-line space-y-2">
        <input type="search" dir="auto" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder={t(lang, 'searchPlaceholder')} aria-label={t(lang, 'searchPlaceholder')}
          className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral" />
        <div className="flex gap-1 bg-cream rounded-lg p-1 w-fit">
          {([[false, 'all'], [true, 'unreadF']] as const).map(([only, key]) => (
            <button key={key} type="button" aria-pressed={unreadOnly === only} onClick={() => setUnreadOnly(only)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${unreadOnly === only ? 'bg-coral text-on-coral' : 'text-muted hover:text-ink'}`}>{t(lang, key)}</button>
          ))}
        </div>
      </div>
      <ChatList lang={lang} chats={unreadOnly ? chats.filter((c) => c.unread > 0 || c.accountId === selected) : chats} isLoading={isLoading} selected={selected} onOpen={open} searching={!!query || unreadOnly} />
    </>
  )
  const conversation = selected ? (
    <Conversation
      key={selected} lang={lang} accountId={selected}
      unread={chats.find((c) => c.accountId === selected)?.unread ?? 0}
      onBack={isTouch ? () => open(null) : undefined}
      onChanged={() => void queryClient.invalidateQueries({ queryKey: ['app-chats'] })}
    />
  ) : (
    <div className="flex-1 flex items-center justify-center text-muted text-sm">{t(lang, 'chatsPick')}</div>
  )

  if (isTouch) {
    return (
      <div>
        {!selected && header}
        {!selected && offCard}
        {selected ? conversation : list}
      </div>
    )
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)]">
      {header}
      {offCard}
      <div className="flex-1 min-h-0 flex bg-surface border border-line rounded-2xl overflow-hidden">
        <div className="w-80 shrink-0 border-e border-line overflow-y-auto">{list}</div>
        <div className="flex-1 min-w-0 flex flex-col">{conversation}</div>
      </div>
    </div>
  )
}

// The last message in a few words, also when it is a photo or a place.
function preview(c: ChatSummary, lang: string) {
  if (isPlace(c.lastText)) return `📍 ${t(lang, 'locationT')}`
  if (c.lastText || !c.lastHasFile) return c.lastText
  const type = c.lastFileType ?? ''
  const key: TKey = type.startsWith('image/') ? 'photoW' : type.startsWith('video/') ? 'videoW' : type.startsWith('audio/') ? 'voiceW' : type === 'text/vcard' ? 'atContact' : 'file'
  return t(lang, key)
}

function ChatList({ lang, chats, isLoading, selected, onOpen, searching }: {
  lang: string; chats: ChatSummary[]; isLoading: boolean; selected: string | null; onOpen: (accountId: string) => void; searching: boolean
}) {
  if (isLoading) return <div className="text-muted py-12 text-center">{t(lang, 'loading')}</div>
  if (chats.length === 0) return <div className="text-muted py-12 px-4 text-center text-sm">{t(lang, searching ? 'chatsNoMatches' : 'noChatsO')}</div>

  return (
    <ul className="divide-y divide-line">
      {chats.map((c) => (
        <li key={c.accountId}>
          <button
            onClick={() => onOpen(c.accountId)}
            className={`w-full text-start px-4 py-3 flex items-start gap-3 transition-colors ${
              c.accountId === selected ? 'bg-coral-tint' : 'hover:bg-cream'
            } ${c.blocked ? 'opacity-70' : ''}`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className={`truncate text-sm ${c.unread > 0 ? 'font-bold text-ink' : 'font-medium text-ink'}`}><bdi>{c.name}</bdi></span>
                <span className="text-muted text-xs shrink-0">{when(c.lastAt, lang)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 mt-0.5">
                <span className="truncate text-muted text-xs">
                  {c.lastFromOwner && `${t(lang, 'chatsSenderYou')}: `}<bdi>{preview(c, lang)}</bdi>
                </span>
                {c.unread > 0
                  ? <UnreadBadge count={c.unread} label={t(lang, 'chatsUnread').replace('{n}', String(c.unread))} />
                  : c.blocked && <span className="shrink-0 text-[11px] px-1.5 py-0.5 rounded border border-line text-muted">{t(lang, 'blockedW')}</span>}
              </div>
            </div>
          </button>
        </li>
      ))}
    </ul>
  )
}

function Conversation({ lang, accountId, unread, onBack, onChanged }: {
  lang: string; accountId: string; unread: number; onBack?: () => void; onChanged: () => void
}) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const base = `/admin/app-chats/${accountId}`
  const [draft, setDraft] = useState(() => chatDrafts.get(accountId)?.text ?? '')
  const [file, setFile] = useState<File | null>(() => chatDrafts.get(accountId)?.file ?? null)
  useEffect(() => {
    if (draft || file) chatDrafts.set(accountId, { text: draft, file })
    else chatDrafts.delete(accountId)
  }, [accountId, draft, file])
  const [readyOpen, setReadyOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // ok: a done message, shown with a check mark; the rest are plain notes (QA run 9: "the message was cut" had one).
  const [notice, setNotice] = useState<{ text: string; ok?: boolean } | null>(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [serviceId, setServiceId] = useState('')
  const [customerMenu, setCustomerMenu] = useState(false)
  const [booking, setBooking] = useState(false)
  const [details, setDetails] = useState<Appointment | null>(null)
  const navigate = useNavigate()
  const setBlocked = useBlock(lang)
  const bottomRef = useRef<HTMLDivElement>(null)

  const { data: chat, isLoading, isError } = useQuery<Chat>({
    queryKey: ['app-chat', accountId],
    queryFn: () => api.get(`${base}/messages`).then((r) => r.data),
    refetchInterval: 3000,
    retry: false,
  })
  const who = chat?.customer
  const { data: allServices = [] } = useOwnerServices()
  const services = allServices.filter((s) => s.isActive && s.isBookable)
  const { data: coming = [] } = useComing()
  const next = who?.customerId ? coming.find((a) => a.customer.id === who.customerId && a.status === 'CONFIRMED') : undefined

  // Opening the chat (and every new customer message while it's open) reads it.
  useEffect(() => {
    if (unread === 0) return
    api.post(`${base}/read`).then(onChanged).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, unread])

  // Older messages, loaded a page at a time above the latest ones the poll keeps fresh (QA run 11
  // CHAT-62). Once some are loaded, every polled message is kept too, so one that slides out of
  // the latest page doesn't leave a gap.
  const [older, setOlder] = useState<ChatMessage[]>([])
  const [olderHasMore, setOlderHasMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const keepScrollFrom = useRef<number | null>(null)
  useEffect(() => {
    if (chat && older.length > 0) setOlder((prev) => mergeMessages(prev, chat.messages))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat])
  const messages = older.length > 0 ? mergeMessages(older, chat?.messages ?? []) : chat?.messages ?? []
  const hasOlder = older.length > 0 ? olderHasMore : !!chat?.hasOlder

  async function loadOlder() {
    const first = messages[0]
    if (!first) return
    setLoadingOlder(true)
    try {
      const { data } = await api.get<Chat>(`${base}/messages`, { params: { before: first.id } })
      keepScrollFrom.current = listRef.current?.scrollHeight ?? null
      setOlder((prev) => mergeMessages(mergeMessages(prev, chat?.messages ?? []), data.messages))
      setOlderHasMore(data.hasOlder)
    } catch (err) {
      setError(apiError(err) ?? t(lang, 'somethingWentWrong'))
    } finally {
      setLoadingOlder(false)
    }
  }
  // Messages added on top keep the view where it was.
  useLayoutEffect(() => {
    const before = keepScrollFrom.current
    if (before === null || !listRef.current) return
    keepScrollFrom.current = null
    listRef.current.scrollTop += listRef.current.scrollHeight - before
  }, [older])

  const lastId = chat?.messages.at(-1)?.id
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [lastId])

  // Every message posts, then refreshes this chat and the list/badge.
  async function post(work: () => Promise<unknown>, after?: () => void) {
    if (busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await work()
      after?.()
      await queryClient.invalidateQueries({ queryKey: ['app-chat', accountId] })
      onChanged()
    } catch (err) {
      setError(apiError(err) ?? t(lang, 'chatsSendError'))
    } finally {
      setBusy(false)
    }
  }
  function sendFile(f: File, caption: string) {
    const form = new FormData()
    form.append('caption', caption)
    form.append('file', f)
    return api.post(`${base}/attachment`, form)
  }

  // With a chosen file the text is its caption.
  async function send() {
    const sent = draft, sentFile = file
    if (!sent.trim() && !sentFile) return
    await post(() => (sentFile ? sendFile(sentFile, sent.trim()) : api.post(`${base}/messages`, { text: sent.trim() })), () => {
      // Also when this chat was left meanwhile (QA run 6: the draft came back). Only what was sent is
      // cleared: anything typed while it was sending stays (QA run 7).
      const left = chatDrafts.get(accountId)
      if (left?.text === sent && left.file === sentFile) chatDrafts.delete(accountId)
      setDraft((d) => (d === sent ? '' : d.startsWith(sent) ? d.slice(sent.length).trimStart() : d))
      setFile((f) => (f === sentFile ? null : f))
    })
  }

  function pickFile(f: File | undefined) {
    if (fileInput.current) fileInput.current.value = ''
    if (!f) return
    if (f.size > (f.type.startsWith('video/') ? MAX_VIDEO_BYTES : MAX_FILE_BYTES)) { setError(t(lang, 'bigFile')); return }
    setError(null)
    setFile(f)
  }
  function sendLink() {
    const service = services.find((s) => s.id === serviceId)
    const url = siteUrl(user?.slug)
    const text = service ? `${t(lang, 'bookHere').replace('{service}', itemName(service, lang))}\n${url}/book?itemId=${service.id}` : url
    return post(() => api.post(`${base}/messages`, { text }), () => {
      setLinkOpen(false); setServiceId(''); setNotice({ text: t(lang, 'chatsLinkSent'), ok: true })
    })
  }

  const talking = chat?.talk === 'open'
  const selection = who ? customerSelection(who) : null
  const button = 'text-sm font-medium rounded-xl px-3 py-2 disabled:opacity-50'

  return (
    <div className={onBack ? 'flex flex-col h-[calc(100dvh-7rem)]' : 'flex flex-col h-full'}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 border-b border-line bg-surface">
        {onBack && (
          <button onClick={onBack} className="text-muted hover:text-ink text-sm shrink-0">
            <span className="rtl:rotate-180 inline-block">←</span> {t(lang, 'chatsAll')}
          </button>
        )}
        <button onClick={() => who && setCustomerMenu(true)} disabled={!who} title={t(lang, 'chatsCustomerActions')}
          className="min-w-32 flex-1 text-start rounded-lg -mx-1 px-1 hover:bg-cream disabled:hover:bg-transparent">
          <div className="text-ink font-medium truncate underline decoration-dotted underline-offset-4"><bdi>{who?.name ?? '…'}</bdi></div>
          {who && <div className="text-muted text-xs"><bdi dir="ltr">{who.phone}</bdi></div>}
        </button>
        {talking && (
          <button onClick={() => setLinkOpen(!linkOpen)} disabled={busy} className={`${button} border border-line text-ink hover:bg-cream`}>
            {t(lang, 'chatsSendLink')}
          </button>
        )}
      </div>

      {customerMenu && who && (
        <Modal title={<bdi>{who.name}</bdi>} lang={lang} onClose={() => setCustomerMenu(false)}>
          <p className="text-muted text-sm mb-5">{t(lang, 'chatsCustomerActions')}</p>
          <div className="space-y-2">
            <button onClick={() => { setCustomerMenu(false); setBooking(true) }}
              className="w-full bg-coral hover:bg-coral-dark text-on-coral font-semibold py-2.5 rounded-lg">
              📅 {t(lang, 'chatsBookAppointment')}
            </button>
            <button onClick={() => navigate('/admin/recurring', { state: { customer: selection } })}
              className="w-full border border-coral text-coral-dark hover:bg-coral-tint font-semibold py-2.5 rounded-lg">
              🔁 {t(lang, 'chatsAddRecurring')}
            </button>
            <button onClick={() => navigate('/admin/appointments', { state: { search: who.phone } })}
              className="w-full border border-line text-ink hover:bg-cream font-semibold py-2.5 rounded-lg">
              📋 {t(lang, 'chatsCustomerAppointments')}
            </button>
            {who.customerId && (
              <button onClick={() => navigate(`/admin/customers?id=${who.customerId}`)}
                className="w-full border border-line text-ink hover:bg-cream font-semibold py-2.5 rounded-lg">
                👤 {t(lang, 'custT')}
              </button>
            )}
            <a href={`tel:${who.phone}`} className="block text-center w-full border border-line text-ink hover:bg-cream font-semibold py-2.5 rounded-lg">
              📞 {t(lang, 'call')}
            </a>
            <button onClick={() => { setCustomerMenu(false); void setBlocked(accountId, !chat?.blocked) }}
              className={`w-full border border-line hover:bg-cream font-semibold py-2.5 rounded-lg ${chat?.blocked ? 'text-ink' : 'text-red-600'}`}>
              {t(lang, chat?.blocked ? 'unblock' : 'block')}
            </button>
          </div>
        </Modal>
      )}
      {readyOpen && who && (
        <ReadyMessagesModal lang={lang} phone={who.phone} onClose={() => setReadyOpen(false)}
          onPick={(text) => {
            // Cut at the limit with a word, not silently (QA run 7).
            const added = draft.trim() ? `${draft.trimEnd()}\n\n${text}` : text
            setDraft(added.slice(0, MAX_TEXT))
            if (added.length > MAX_TEXT) setNotice({ text: t(lang, 'chatsReadyCut') })
            setReadyOpen(false)
          }} />
      )}
      {booking && selection && (
        <NewAppointmentModal lang={lang} initialCustomer={selection} onClose={() => setBooking(false)} />
      )}
      {details && <AppointmentDetailsModal id={details.id} initial={details} lang={lang} onClose={() => setDetails(null)} />}
      {talking && linkOpen && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line bg-surface">
          <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} aria-label={t(lang, 'chatsPickService')}
            className="flex-1 min-w-40 rounded-xl border border-line bg-cream px-3 py-2 text-sm text-ink">
            <option value="">{t(lang, 'anySvc')}</option>
            {services.map((s) => <option key={s.id} value={s.id}>{itemName(s, lang)}</option>)}
          </select>
          <button onClick={() => void sendLink()} disabled={busy} className={`${button} bg-coral hover:bg-coral-dark text-on-coral`}>
            {t(lang, 'chatsSend')}
          </button>
          <button onClick={() => setLinkOpen(false)} className={`${button} text-muted hover:text-ink`}>{t(lang, 'chatsCancel')}</button>
        </div>
      )}
      {next && (
        <button onClick={() => setDetails(next)} className="text-start px-4 py-2 border-b border-line bg-coral-tint text-coral-dark text-sm hover:opacity-80">
          📅 {dayName(next.date, lang)} <bdi dir="ltr">{next.startTime}</bdi> · {itemName(next.item, lang)}
        </button>
      )}

      {/* A photo grows when it has loaded; at the end of the chat, stay there. */}
      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2 bg-cream" onLoadCapture={(e) => {
        const box = e.currentTarget
        if (box.scrollHeight - box.scrollTop - box.clientHeight < 320) box.scrollTop = box.scrollHeight
      }}>
        {isLoading && <div className="text-muted py-12 text-center">{t(lang, 'loading')}</div>}
        {!chat && isError && <div className="text-muted py-12 text-center text-sm">{t(lang, 'chatsNotFound')}</div>}
        {chat && hasOlder && (
          <div className="text-center">
            <button onClick={loadOlder} disabled={loadingOlder}
              className="text-xs text-coral-dark hover:text-coral border border-line bg-surface rounded-full px-3 py-1 disabled:opacity-50">
              {loadingOlder ? t(lang, 'loading') : t(lang, 'chatsLoadOlder')}
            </button>
          </div>
        )}
        {chat && messages.length === 0 && <div className="text-muted py-12 text-center text-sm">{t(lang, 'sayHi')}</div>}
        {chat && messages.map((m) => <Bubble key={m.id} m={m} lang={lang} />)}
        <div ref={bottomRef} />
      </div>

      {error && <div className="px-4 py-2 text-sm text-red-600 border-t border-line bg-surface">{error}</div>}
      {notice && <div className="px-4 py-2 text-sm text-ink border-t border-line bg-surface">{notice.ok && '✓ '}{notice.text}</div>}
      {!chat ? null : chat.blocked ? (
        <div className="px-4 py-3 text-sm text-muted border-t border-line bg-surface flex flex-wrap items-center justify-between gap-3">
          <span className="flex-1 basis-60">{t(lang, 'blockedO')}</span>
          <button onClick={() => void setBlocked(accountId, false)} className={`${button} border border-line text-ink hover:bg-cream`}>{t(lang, 'unblock')}</button>
        </div>
      ) : !talking ? (
        <div className="px-4 py-3 text-sm text-muted border-t border-line bg-surface">{t(lang, 'offO')}</div>
      ) : (
        <div className="p-3 border-t border-line bg-surface">
          {file && (
            <div className="flex items-center gap-2 mb-2 rounded-lg border border-line bg-cream px-3 py-1.5 text-sm text-ink">
              <span className="shrink-0">{file.type.startsWith('image/') ? '🖼️' : file.type.startsWith('video/') ? '🎬' : file.type.startsWith('audio/') ? '🎤' : '📄'}</span>
              <span className="truncate flex-1" dir="auto">{file.name}</span>
              <span className="text-muted text-xs shrink-0"><bdi dir="ltr">{fileSize(file.size)}</bdi></span>
              <button onClick={() => setFile(null)} aria-label={t(lang, 'chatsRemoveFile')}
                className="shrink-0 w-7 h-7 flex items-center justify-center rounded text-muted hover:text-ink hover:bg-surface">✕</button>
            </div>
          )}
          <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
            <input ref={fileInput} type="file" accept={ACCEPTED_FILES} className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0])} />
            <button onClick={() => fileInput.current?.click()} disabled={busy} aria-label={t(lang, 'chatsAttach')} title={t(lang, 'chatsAttach')}
              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-xl border border-line text-lg hover:bg-cream disabled:opacity-50">
              📎
            </button>
            <button onClick={() => setReadyOpen(true)} disabled={busy} aria-label={t(lang, 'chatsReady')} title={t(lang, 'chatsReady')}
              className="shrink-0 w-11 h-11 flex items-center justify-center rounded-xl border border-line text-lg hover:bg-cream disabled:opacity-50">
              ⚡
            </button>
            <VoiceButton lang={lang} disabled={busy} onError={setError} onDone={(f) => void post(() => sendFile(f, ''))} />
            <textarea
              value={draft}
              onChange={(e) => { setDraft(e.target.value); if (notice && !notice.ok) setNotice(null) }}
              onKeyDown={(e) => {
                // Enter sends on a keyboard; on a phone Enter is a new line and the button sends.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !onBack) { e.preventDefault(); void send() }
              }}
              rows={2}
              maxLength={MAX_TEXT}
              dir="auto"
              placeholder={t(lang, 'chatsPlaceholder')}
              className="order-first basis-full sm:order-none sm:basis-0 flex-1 min-w-0 resize-none rounded-xl border border-line bg-cream px-3 py-2 text-sm text-ink focus:outline-none focus:border-coral"
            />
            <button
              onClick={() => void send()}
              disabled={busy || (!draft.trim() && !file)}
              className="bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral text-sm font-medium rounded-xl px-4 py-2.5 ms-auto sm:ms-0"
            >
              {t(lang, 'chatsSend')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// A voice message: one click starts it, the next one sends it. Recorded as MP4 where the browser can,
// because an iPhone doesn't play the others. Its length is in its name, as the phone app writes it.
function VoiceButton({ lang, disabled, onDone, onError }: { lang: string; disabled: boolean; onDone: (f: File) => void; onError: (text: string) => void }) {
  const recorder = useRef<MediaRecorder | null>(null)
  const keep = useRef(true)
  const [seconds, setSeconds] = useState<number | null>(null)
  const recording = seconds !== null
  useEffect(() => {
    if (!recording) return
    const timer = setInterval(() => setSeconds((s) => (s ?? 0) + 1), 1000)
    return () => clearInterval(timer)
  }, [recording])
  // Leaving the chat drops it, and lets the microphone go.
  useEffect(() => () => { keep.current = false; if (recorder.current?.state === 'recording') recorder.current.stop() }, [])
  // Five minutes at most, as a file it would otherwise grow without end.
  useEffect(() => { if (seconds !== null && seconds >= 300) recorder.current?.stop() }, [seconds])
  if (!('MediaRecorder' in window) || !navigator.mediaDevices) return null

  async function start() {
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch { onError(t(lang, 'noMic')); return }
    const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((x) => MediaRecorder.isTypeSupported(x))
    const made = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const parts: Blob[] = [], from = Date.now()
    keep.current = true
    made.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    made.onstop = () => {
      stream.getTracks().forEach((x) => x.stop())
      setSeconds(null)
      const length = Math.round((Date.now() - from) / 1000)
      if (!keep.current || length < 1 || !parts.length) return
      const mp4 = made.mimeType.startsWith('audio/mp4')
      onDone(new File(parts, `voice-${length}.${mp4 ? 'm4a' : 'weba'}`, { type: mp4 ? 'audio/mp4' : 'audio/webm' }))
    }
    recorder.current = made
    made.start()
    setSeconds(0)
  }
  const stop = (send: boolean) => { keep.current = send; recorder.current?.stop() }

  if (!recording) return (
    <button onClick={() => void start()} disabled={disabled} aria-label={t(lang, 'recVoice')} title={t(lang, 'recVoice')}
      className="shrink-0 w-11 h-11 flex items-center justify-center rounded-xl border border-line text-lg hover:bg-cream disabled:opacity-50">🎤</button>
  )
  return (
    <span className="shrink-0 h-11 flex items-center gap-1 rounded-xl border border-red-400 px-2 text-sm text-ink" role="status">
      <span className="text-red-600" aria-hidden>●</span>
      <bdi dir="ltr" aria-label={t(lang, 'recording')}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</bdi>
      <button onClick={() => stop(false)} aria-label={t(lang, 'recDrop')} title={t(lang, 'recDrop')} className="w-8 h-8 rounded text-muted hover:text-ink hover:bg-cream">✕</button>
      <button onClick={() => stop(true)} className="font-medium text-coral-dark hover:text-coral px-1">{t(lang, 'chatsSend')}</button>
    </span>
  )
}

function Bubble({ m, lang }: { m: ChatMessage; lang: string }) {
  const place = isPlace(m.text)
  return (
    <div className={`flex ${m.fromOwner ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-2xl px-3 py-2 ${m.fromOwner ? 'bg-coral text-on-coral' : 'bg-surface text-ink border border-line'}`}>
        {m.attachment && <AttachmentView attachment={m.attachment} light={!m.fromOwner} lang={lang} />}
        {place
          ? <a href={m.text} target="_blank" rel="noreferrer" className="text-sm underline">📍 {t(lang, 'locationT')}</a>
          : m.text && <div className="text-sm whitespace-pre-wrap wrap-anywhere" dir="auto"><Linked text={m.text} /></div>}
        <div className={`text-[11px] mt-1 ${m.fromOwner ? 'text-on-coral/80' : 'text-muted'}`}>
          {when(m.createdAt, lang)}{m.fromOwner && (m.isRead ? ' ✓✓' : ' ✓')}
        </div>
      </div>
    </div>
  )
}

// Web addresses inside a message open in a new tab.
function Linked({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<>"']+)/g).map((part, i) => i % 2
    ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="underline break-all" dir="ltr">{part}</a>
    : part)
}

// A photo or file in the chat (the owner's or the customer's). Its bytes need the owner's token (not
// a public link), so it's fetched with the api client: a photo shows as a picture, a voice note or
// video plays here, anything else is a button that saves it.
function AttachmentView({ attachment, light, lang }: { attachment: ChatAttachment; light: boolean; lang: string }) {
  const kind = attachment.contentType.split('/')[0]
  const inline = kind === 'image' || kind === 'audio' || kind === 'video'
  const source = `/admin/app-chats/attachments/${attachment.id}`
  // Its own object URL, revoked when the bubble goes away: cached ones were never freed, so
  // memory grew over a long session (QA run 5).
  const [url, setUrl] = useState<string>()
  // A failed load stayed a grey box for good (QA run 7): it shows a retry instead.
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!inline) return
    let href: string | undefined
    let cancelled = false
    setLoadFailed(false)
    api.get(source, { responseType: 'blob' })
      .then((r) => {
        href = URL.createObjectURL(r.data as Blob)
        if (cancelled) URL.revokeObjectURL(href)
        else setUrl(href)
      })
      .catch(() => { if (!cancelled) setLoadFailed(true) })
    return () => {
      cancelled = true
      if (href) URL.revokeObjectURL(href)
    }
  }, [source, inline, attempt])

  const [downloadFailed, setDownloadFailed] = useState(false)
  async function download() {
    setDownloadFailed(false)
    let r
    try {
      r = await api.get(source, { responseType: 'blob' })
    } catch {
      setDownloadFailed(true) // nothing happened at all before (QA run 6)
      return
    }
    const href = URL.createObjectURL(r.data as Blob)
    const a = document.createElement('a')
    a.href = href
    a.download = attachment.fileName
    a.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  }

  if (inline && !url && loadFailed)
    return (
      <button onClick={() => setAttempt((a) => a + 1)}
        className={`${kind === 'audio' ? 'w-60 h-10' : 'w-48 h-32'} rounded-lg mb-1 bg-black/10 text-sm flex items-center justify-center gap-1`}>
        <span>⚠️</span><span className="underline">{t(lang, 'chatsRetry')}</span>
      </button>
    )
  if (inline && !url) return <div className={`${kind === 'audio' ? 'w-60 h-10' : 'w-48 h-32'} rounded-lg mb-1 bg-black/10`} />
  if (kind === 'image')
    return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={attachment.fileName} className="rounded-lg max-h-64 mb-1" /></a>
  if (kind === 'audio') return <audio controls src={url} className="max-w-full mb-1" />
  if (kind === 'video') return <video controls src={url} className="rounded-lg max-h-64 max-w-full mb-1" />
  return (
    <button onClick={download}
      className={`flex items-center gap-2 mb-1 rounded-lg px-2 py-1.5 text-sm text-start ${light ? 'bg-cream text-ink' : 'bg-on-coral/20 text-on-coral'}`}>
      <span>{attachment.contentType.startsWith('text/vcard') ? '👤' : '📄'}</span><span className="underline break-all" dir="auto">{attachment.fileName}</span>
      {downloadFailed && <span className="text-xs">⚠️</span>}
    </button>
  )
}

// The union of two message lists, oldest first (the server's order: time, then id).
function mergeMessages(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const m of a) byId.set(m.id, m)
  for (const m of b) byId.set(m.id, m)
  return [...byId.values()].sort((x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt) || (x.id < y.id ? -1 : 1))
}

// The chat's customer for the appointment forms: the existing one, or a new one with the name and
// phone from the chat filled in.
function customerSelection(who: Customer): CustomerSelection {
  if (who.customerId) return { customerId: who.customerId, label: `${who.name} · ${who.phone}` }
  const [first = '', ...rest] = who.name.trim().split(/\s+/)
  return { customerName: first, customerFamilyName: rest.join(' '), customerPhone: who.phone }
}

function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// The server's times are UTC.
function when(iso: string, lang: string) {
  const d = new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`)
  return isToday(d) ? format(d, 'HH:mm') : format(d, 'd MMM HH:mm', { locale: dateLocale(lang) })
}
