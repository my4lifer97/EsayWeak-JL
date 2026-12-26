import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { useNavigate } from 'react-router-dom'
import { apiError } from '../../lib/apiError'
import { openExternal } from '../../lib/native'
import Icon, { type IconName } from '../icons'
import { tr, type AnyKey, type AppKey } from '../strings'
import { Avatar, LoadFailed, Loading, Sheet, toast } from '../ui'
import { appPath, messageTime, splitLinks } from '../util'

// An automatic message: something that happened to a booking, told in this side's words. `actions`
// are what this side can still do about it; the server leaves out the ones that no longer apply.
export type NoticeAction = 'book' | 'coming' | 'move' | 'cancel' | 'again' | 'take' | 'decide'
export type Notice = { kind: string; title: string; appointmentId: string | null; actions: NoticeAction[]; url: string | null; over: boolean }

export type ChatMessage = {
  id: string; fromOwner: boolean; text: string; isRead: boolean; createdAt: string
  attachment: { id: string; fileName: string; contentType: string } | null
  notice?: Notice | null
}
// Nobody writes until the customer has asked to talk and the owner approved.
export type Talk = 'none' | 'asked' | 'open'
export type ChatPage = { messages: ChatMessage[]; hasOlder: boolean; talk: Talk }

export const useChatPage = <T extends ChatPage = ChatPage>(http: AxiosInstance, side: 'customer' | 'owner', base: string) => useQuery<T>({
  queryKey: ['app-chat', side, base],
  queryFn: () => http.get(`${base}/messages`).then((r) => r.data),
  refetchInterval: 4000,
})

// One conversation between a customer and a business, the same on both sides. `base` is this chat's
// address on the server and `files` where its attachments live; both differ per side.
export default function Chat({ http, base, files, side, name, lang, quick, top, tools, onNotice, draft, onDraft }: {
  http: AxiosInstance; base: string; files: string; side: 'customer' | 'owner'; name: string; lang: string
  quick: AppKey[]; top?: ReactNode; tools?: { icon: IconName; label: AppKey; onClick: () => void }[]
  // action null: the message itself was tapped, to open its booking.
  onNotice: (notice: Notice, action: NoticeAction | null) => void | Promise<unknown>
  draft: string; onDraft: (text: string) => void
}) {
  const queryClient = useQueryClient()
  const { data, isLoading, isError, refetch } = useChatPage(http, side, base)
  const talk = data?.talk ?? 'none'
  const [older, setOlder] = useState<Omit<ChatPage, 'talk'> | null>(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  const latest = data?.messages ?? []
  const known = new Set(latest.map((m) => m.id))
  const messages = [...(older?.messages.filter((m) => !known.has(m.id)) ?? []), ...latest]
  const hasOlder = older ? older.hasOlder : !!data?.hasOlder
  const lastId = latest.at(-1)?.id

  const buttons = latest.at(-1)?.notice?.actions.length

  useLayoutEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [lastId, buttons, talk])

  // Something new here is often a change to a booking, shown above the chat and in its menu.
  useEffect(() => {
    if (lastId) void queryClient.invalidateQueries({ queryKey: [side === 'owner' ? 'appointments' : 'my-bookings'] })
  }, [lastId, side, queryClient])

  // Seen: tell the server, and take the number off the Chats tab.
  const unseen = latest.some((m) => !m.isRead && m.fromOwner !== (side === 'owner'))
  useEffect(() => {
    if (!unseen) return
    http.post(`${base}/read`).then(() => queryClient.invalidateQueries({ queryKey: ['app-chats', side] })).catch(() => {})
  }, [unseen, lastId, base, http, queryClient, side])

  async function send(run: () => Promise<unknown>) {
    setBusy(true)
    try {
      await run()
      return true
    } catch (err) {
      toast(apiError(err) ?? tr(lang, 'notSent'))
      return false
    } finally {
      // Also after a refusal: the other side may have just ended the chat.
      await refetch()
      void queryClient.invalidateQueries({ queryKey: ['app-chats', side] })
      setBusy(false)
    }
  }

  async function sendText() {
    if (!draft.trim() || busy) return
    if (await send(() => http.post(`${base}/messages`, { text: draft.trim() }))) onDraft('')
  }

  function sendFile(file: File) {
    const form = new FormData()
    form.append('file', file)
    void send(() => http.post(`${base}/attachment`, form))
  }

  async function loadOlder() {
    try {
      const { data: page } = await http.get<ChatPage>(`${base}/messages`, { params: { before: messages[0]?.id } })
      setOlder((o) => ({ messages: [...page.messages, ...(o?.messages ?? latest)], hasOlder: page.hasOlder }))
    } catch { toast(tr(lang, 'loadFail')) }
  }

  async function act(notice: Notice, action: NoticeAction | null) {
    if (busy) return
    setBusy(true)
    try { await onNotice(notice, action) } finally { setBusy(false) }
  }

  if (isLoading) return <Loading lang={lang} />
  if (isError && !data) return <LoadFailed lang={lang} onRetry={() => void refetch()} />

  return (
    <>
      {tools && <div className="a-tools"><div className="a-chips">{tools.map((x) => <button key={x.label} type="button" className="a-chip" onClick={x.onClick}><Icon n={x.icon} s={17} className="a-ac" />{tr(lang, x.label)}</button>)}</div></div>}
      <div className="flex flex-col gap-2.5 px-5 pt-3" style={{ paddingBottom: 'calc(150px + var(--sab))' }}>
        {top}
        {hasOlder && <button type="button" className="a-btn link self-center" onClick={loadOlder}>{tr(lang, 'older')}</button>}
        {messages.length === 0 && <p className="a-mu text-center py-10">{tr(lang, talk === 'open' ? 'sayHi' : side === 'owner' ? 'introO' : 'introC')}</p>}
        {messages.map((m) => {
          const mine = m.fromOwner === (side === 'owner')
          if (m.notice) return <NoticeCard key={m.id} notice={m.notice} text={m.text} at={m.createdAt} mine={mine} lang={lang} busy={busy} onAct={(a) => void act(m.notice!, a)} />
          return (
            <div key={m.id} className={`a-bubble ${mine ? 'me' : ''}`} dir="auto">
              {m.attachment && <Attachment http={http} url={`${files}/${m.attachment.id}`} file={m.attachment} lang={lang} />}
              <Linked text={m.text} side={side} />
              <small dir="ltr" className="text-start">{messageTime(m.createdAt, lang)}</small>
            </div>
          )
        })}
        {/* Stops above the bar with the message box. */}
        <div ref={end} style={{ scrollMarginBottom: 'calc(150px + var(--sab))' }} />
      </div>
      <div className="fixed bottom-0 inset-x-0 mx-auto max-w-[520px] z-20 px-5 pt-2.5"
        style={{ background: 'rgb(var(--color-cream))', borderTop: '1px solid var(--rule)', paddingBottom: 'calc(14px + var(--sab))' }}>
        {/* Goes to the box, not out: a stray tap must not answer a customer. */}
        {talk === 'open' && <div className="a-chips tags mb-2.5">
          {quick.map((q) => <button key={q} type="button" className="a-chip" onClick={() => { onDraft(`${draft.trim()} ${tr(lang, q)}`.trim()); box.current?.focus() }}>{tr(lang, q)}</button>)}
        </div>}
        {talk === 'asked' ? (
          <div role="status" className="pt-1">
            <p className="m-0 mb-3 font-medium wrap-anywhere">{tr(lang, side === 'owner' ? 'wantsTalk' : 'askWait').replace('{name}', name)}</p>
            {side === 'owner' ? <TalkAnswer http={http} base={base} lang={lang} busy={busy} run={send} />
              : <button type="button" className="a-btn soft w-full" disabled={busy} onClick={() => void send(() => http.post(`${base}/talk/end`))}>{tr(lang, 'askUndo')}</button>}
          </div>
        ) : talk === 'none' ? (side === 'owner' ? <p className="a-mu text-center m-0 py-2">{tr(lang, 'closedO')}</p>
          : <button type="button" className="a-btn lg" disabled={busy} onClick={() => void send(() => http.post(`${base}/talk`))}><Icon n="chat" s={20} />{tr(lang, 'askTalk')}</button>
        ) : <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void sendText() }}>
          <button type="button" className="a-ic" style={{ width: 52, height: 52 }} disabled={busy} aria-label={tr(lang, 'sendFile')} onClick={() => picker.current?.click()}><Icon n="cam" /></button>
          <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp,.pdf,.doc,.docx,.xls,.xlsx"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) sendFile(f) }} />
          <textarea ref={box} rows={1} dir="auto" value={draft} onChange={(e) => onDraft(e.target.value)} placeholder={tr(lang, 'write')} aria-label={tr(lang, 'write')} maxLength={2000}
            className="a-input resize-none flex-1 min-w-0" style={{ minHeight: 52, maxHeight: 130, fieldSizing: 'content' } as React.CSSProperties} />
          <button type="submit" className="a-ic accent" style={{ width: 52, height: 52 }} disabled={busy || !draft.trim()} aria-label={tr(lang, 'chatsSend')}><Icon n="send" flip /></button>
        </form>}
      </div>
    </>
  )
}

export function TalkAnswer({ http, base, lang, busy, run, onApproved }: { http: AxiosInstance; base: string; lang: string; busy: boolean; run: (call: () => Promise<unknown>) => Promise<unknown>; onApproved?: () => void }) {
  const answer = (approve: boolean) => void run(async () => { await http.post(`${base}/talk`, { approve }); if (approve) onApproved?.() })
  return (
    <div className="flex gap-2">
      <button type="button" className="a-btn flex-1" disabled={busy} onClick={() => answer(true)}>{tr(lang, 'approve')}</button>
      <button type="button" className="a-btn soft flex-1" disabled={busy} onClick={() => answer(false)}>{tr(lang, 'notNow')}</button>
    </div>
  )
}

// Ends an open chat. The owner can send the services list with the goodbye.
export function EndTalk({ http, base, side, lang, onClose }: { http: AxiosInstance; base: string; side: 'customer' | 'owner'; lang: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  async function end(sendServiceList: boolean) {
    setBusy(true)
    try {
      await (side === 'owner' ? http.post(`${base}/finish`, { sendServiceList }) : http.post(`${base}/talk/end`))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'loadFail')) }
    for (const key of ['app-chat', 'app-chats']) void queryClient.invalidateQueries({ queryKey: [key] })
    onClose()
  }
  return (
    <Sheet title={tr(lang, 'endTalk')} onClose={onClose}>
      <p className="a-mu m-0">{tr(lang, side === 'owner' ? 'endTalkQ' : 'endTalkC')}</p>
      <button type="button" className="a-btn lg" disabled={busy} onClick={() => void end(false)}>{tr(lang, 'chatsFinishOnly')}</button>
      {side === 'owner' && <button type="button" className="a-btn lg soft" disabled={busy} onClick={() => void end(true)}>{tr(lang, 'chatsFinishWithServices')}</button>}
    </Sheet>
  )
}

const ICONS: Record<string, IconName> = {
  talkAsked: 'chat', talkOpened: 'chat', talkWithdrawn: 'x', talkDeclined: 'x', talkEnded: 'check', talkEndedServices: 'check',
  asksCancel: 'help', cancelDeclined: 'cal', coming: 'check', reminderTomorrow: 'bell', reminderSoon: 'bell', slotOpen: 'wait',
  customerMoved: 'swap', ownerMoved: 'swap', customerCancelled: 'x', ownerCancelled: 'x', ownerCancelledSeries: 'x', cancelApproved: 'x', ownerBookedSeries: 'repeat',
}
const LABELS: Record<NoticeAction, AnyKey> = { book: 'mBook', coming: 'coming', move: 'moveB', cancel: 'cancelB', again: 'again', take: 'takeIt', decide: 'decide' }
const MAIN: NoticeAction[] = ['coming', 'take', 'decide', 'again']

function NoticeCard({ notice, text, at, mine, lang, busy, onAct }: {
  notice: Notice; text: string; at: string; mine: boolean; lang: string; busy: boolean; onAct: (a: NoticeAction | null) => void
}) {
  const body = (
    <>
      <span className="flex items-center gap-2 font-semibold"><Icon n={ICONS[notice.kind] ?? 'cal'} s={19} className="a-ac" /><span className="flex-1 min-w-0">{notice.title}</span>
        {notice.appointmentId && <Icon n="next" s={16} flip className="opacity-60" />}</span>
      <span className="block mt-1.5 text-[15px] leading-snug whitespace-pre-wrap wrap-anywhere">{text}</span>
      {notice.over && <span className="block a-mu mt-1.5">{tr(lang, 'gone')}</span>}
      <small dir="ltr" className="block a-mu text-start mt-1.5">{messageTime(at, lang)}</small>
    </>
  )
  return (
    <div className={`a-notice ${mine ? 'me' : ''}`}>
      {notice.appointmentId ? <button type="button" className="block w-full text-start" onClick={() => onAct(null)}>{body}</button> : body}
      {notice.actions.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3">
          {notice.actions.map((a) => <button key={a} type="button" disabled={busy} className={`a-btn flex-auto ${MAIN.includes(a) ? '' : a === 'cancel' ? 'soft a-red' : 'soft'}`} onClick={() => onAct(a)}>{tr(lang, LABELS[a])}</button>)}
        </div>
      )}
    </div>
  )
}

// Links can be tapped. For a customer, one to our own site (a booking link) opens that screen of the app.
function Linked({ text, side }: { text: string; side: 'customer' | 'owner' }) {
  const navigate = useNavigate()
  return splitLinks(text).map((p, i) => {
    if (!p.url) return p.text
    const path = side === 'customer' ? appPath(p.url) : null
    // The app's own address as href: setUpNativeApp sends any other one to the phone's browser first.
    return path
      ? <a key={i} href={path} dir="ltr" className="underline" onClick={(e) => { e.preventDefault(); navigate(path) }}>{p.text}</a>
      : <a key={i} href={p.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="underline">{p.text}</a>
  })
}

// Files need the sign-in header, which <img src> can't send, so they are fetched and shown from memory.
function Attachment({ http, url, file, lang }: { http: AxiosInstance; url: string; file: { fileName: string; contentType: string }; lang: string }) {
  const image = file.contentType.startsWith('image/')
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!image) return
    let made = ''
    let gone = false
    http.get(url, { responseType: 'blob' }).then((r) => {
      if (gone) return
      made = URL.createObjectURL(r.data as Blob)
      setSrc(made)
    }).catch(() => {})
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [http, url, image])

  if (image) return src ? <img src={src} alt={file.fileName} className="rounded-[var(--r)] max-h-64 mb-1.5" /> : <span className="block w-40 h-28 rounded-[var(--r)] mb-1.5" style={{ background: 'rgb(0 0 0 / .12)' }} />

  async function open() {
    try {
      // In the phone's browser, which can save and show it; the app itself can't.
      const { data } = await http.get<{ path: string }>(`${url}/link`)
      await openExternal(`${import.meta.env.VITE_API_URL ?? ''}${data.path}`)
    } catch { toast(tr(lang, 'loadFail')) }
  }
  return <button type="button" onClick={open} className="flex items-center gap-2 underline mb-1 min-h-[32px]"><Icon n="doc" s={18} />{file.fileName || tr(lang, 'file')}</button>
}

export type ChatRow = { id: string; name: string; logo?: string | null; lastText: string; lastFromOwner: boolean; lastHasFile: boolean; lastAt: string; unread: number; talk: Talk }

export function ChatList({ rows, side, lang, onOpen }: { rows: ChatRow[]; side: 'customer' | 'owner'; lang: string; onOpen: (row: ChatRow) => void }) {
  return rows.map((c) => (
    <button key={c.id} type="button" className="a-card flex items-center gap-3" onClick={() => onOpen(c)}>
      <Avatar name={c.name} url={c.logo} s={50} />
      <span className="flex-1 min-w-0">
        <span className="flex items-baseline gap-2">
          <span className="flex-1 min-w-0 truncate text-[17px] font-medium">{c.name}</span>
          <bdi className="a-mu">{messageTime(c.lastAt, lang)}</bdi>
        </span>
        <span className="flex items-center gap-2 mt-1 min-h-[22px]">
          <span className="flex-1 min-w-0 truncate a-mu a-line" dir="auto">{c.lastText || (c.lastHasFile ? tr(lang, 'file') : '')}</span>
          {c.talk !== 'none' && <span className={`a-badge ${c.talk === 'open' ? 'ok' : 'ask'}`} style={{ maxWidth: 'none' }}>{tr(lang, c.talk === 'open' ? 'chatsOpenBadge' : side === 'owner' ? 'tagAsk' : 'tagWait')}</span>}
          {c.unread > 0 && <span className="a-count">{c.unread}</span>}
        </span>
      </span>
    </button>
  ))
}
