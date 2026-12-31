import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { useNavigate } from 'react-router-dom'
import { apiError } from '../../lib/apiError'
import { openExternal } from '../../lib/native'
import Icon, { type IconName } from '../icons'
import { tr, type AppKey } from '../strings'
import { Avatar, LoadFailed, Loading, toast } from '../ui'
import { appPath, messageTime, splitLinks } from '../util'

// What an automatic message (Notifications) can still be answered with; the server leaves out the ones that no longer apply.
export type NoticeAction = 'book' | 'coming' | 'move' | 'cancel' | 'again' | 'take' | 'decide'

export type ChatMessage = {
  id: string; fromOwner: boolean; text: string; isRead: boolean; createdAt: string
  attachment: { id: string; fileName: string; contentType: string } | null
}
// Anyone writes whenever they like ('open'), unless the owner switched the chat off or blocked this customer.
export type Talk = 'none' | 'open'
// blocked: only the owner is told.
export type ChatPage = { messages: ChatMessage[]; hasOlder: boolean; talk: Talk; blocked?: boolean }

export const useChatPage = <T extends ChatPage = ChatPage>(http: AxiosInstance, side: 'customer' | 'owner', base: string) => useQuery<T>({
  queryKey: ['app-chat', side, base],
  queryFn: () => http.get(`${base}/messages`).then((r) => r.data),
  refetchInterval: 4000,
})

// One conversation between a customer and a business, the same on both sides. `base` is this chat's
// address on the server and `files` where its attachments live; both differ per side.
export default function Chat({ http, base, files, side, lang, top, tools, draft, onDraft, onUnblock }: {
  http: AxiosInstance; base: string; files: string; side: 'customer' | 'owner'; lang: string
  top?: ReactNode; tools?: { icon: IconName; label: AppKey; onClick: (e: MouseEvent<HTMLButtonElement>) => void }[]
  draft: string; onDraft: (text: string) => void; onUnblock?: () => void
}) {
  const queryClient = useQueryClient()
  const { data, isLoading, isError, refetch } = useChatPage(http, side, base)
  const talk = data?.talk ?? 'none'
  const [older, setOlder] = useState<Pick<ChatPage, 'messages' | 'hasOlder'> | null>(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)

  const latest = data?.messages ?? []
  const known = new Set(latest.map((m) => m.id))
  const messages = [...(older?.messages.filter((m) => !known.has(m.id)) ?? []), ...latest]
  const hasOlder = older ? older.hasOlder : !!data?.hasOlder
  const lastId = latest.at(-1)?.id

  useLayoutEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [lastId, talk])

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
      // Also after a refusal: the owner may have just blocked this customer.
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

  if (isLoading) return <Loading lang={lang} />
  if (isError && !data) return <LoadFailed lang={lang} onRetry={() => void refetch()} />

  return (
    <>
      {tools && <div className="a-tools"><div className="a-chips">{tools.map((x) => <button key={x.label} type="button" className="a-chip" onClick={x.onClick}><Icon n={x.icon} s={17} className="a-ac" />{tr(lang, x.label)}</button>)}</div></div>}
      <div className="flex flex-col gap-2.5 px-5 pt-3" style={{ paddingBottom: 'calc(150px + var(--sab))' }}>
        {top}
        {hasOlder && <button type="button" className="a-btn link self-center" onClick={loadOlder}>{tr(lang, 'older')}</button>}
        {messages.length === 0 && talk === 'open' && <p className="a-mu text-center py-10">{tr(lang, 'sayHi')}</p>}
        {messages.map((m) => {
          const mine = m.fromOwner === (side === 'owner')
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
        {data?.blocked ? (
          <div role="status" className="py-1">
            <p className="a-mu text-center m-0 mb-2">{tr(lang, 'blockedO')}</p>
            <button type="button" className="a-btn soft w-full" onClick={onUnblock}>{tr(lang, 'unblock')}</button>
          </div>
        ) : talk === 'none' ? <p className="a-mu text-center m-0 py-2">{tr(lang, side === 'owner' ? 'offO' : 'offC')}</p>
        : <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void sendText() }}>
          <button type="button" className="a-ic" style={{ width: 52, height: 52 }} disabled={busy} aria-label={tr(lang, 'sendFile')} onClick={() => picker.current?.click()}><Icon n="cam" /></button>
          <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp,.pdf,.doc,.docx,.xls,.xlsx"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) sendFile(f) }} />
          <textarea rows={1} dir="auto" value={draft} onChange={(e) => onDraft(e.target.value)} placeholder={tr(lang, 'write')} aria-label={tr(lang, 'write')} maxLength={2000}
            className="a-input resize-none flex-1 min-w-0" style={{ minHeight: 52, maxHeight: 130, fieldSizing: 'content' } as React.CSSProperties} />
          <button type="submit" className="a-ic accent" style={{ width: 52, height: 52 }} disabled={busy || !draft.trim()} aria-label={tr(lang, 'chatsSend')}><Icon n="send" flip /></button>
        </form>}
      </div>
    </>
  )
}

export const ICONS: Record<string, IconName> = {
  asksCancel: 'help', cancelDeclined: 'cal', coming: 'check', reminderTomorrow: 'bell', reminderSoon: 'bell', slotOpen: 'wait',
  customerMoved: 'swap', ownerMoved: 'swap', customerCancelled: 'x', ownerCancelled: 'x', ownerCancelledSeries: 'x', cancelApproved: 'x', ownerBookedSeries: 'repeat',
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

export type ChatRow = { id: string; name: string; logo?: string | null; lastText: string; lastFromOwner: boolean; lastHasFile: boolean; lastAt: string; unread: number; talk: Talk; blocked?: boolean }

export function ChatList({ rows, lang, onOpen }: { rows: ChatRow[]; lang: string; onOpen: (row: ChatRow) => void }) {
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
          {c.blocked && <span className="a-badge off">{tr(lang, 'blockedW')}</span>}
          {c.unread > 0 && <span className="a-count">{c.unread}</span>}
        </span>
      </span>
    </button>
  ))
}
