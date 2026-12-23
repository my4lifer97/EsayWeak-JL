import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { apiError } from '../../lib/apiError'
import Icon from '../icons'
import { tr, type AppKey } from '../strings'
import { Avatar, LoadFailed, Loading, toast } from '../ui'
import { messageTime } from '../util'

export type ChatMessage = {
  id: string; fromOwner: boolean; text: string; isRead: boolean; createdAt: string
  attachment: { id: string; fileName: string; contentType: string } | null
}
export type ChatPage = { messages: ChatMessage[]; hasOlder: boolean }

// One conversation between a customer and a business, the same on both sides. `base` is this chat's
// address on the server and `files` where its attachments live; both differ per side.
export default function Chat({ http, base, files, side, lang, quick, top, draft, onDraft }: {
  http: AxiosInstance; base: string; files: string; side: 'customer' | 'owner'; lang: string
  quick: AppKey[]; top?: ReactNode; draft: string; onDraft: (text: string) => void
}) {
  const queryClient = useQueryClient()
  const key = ['app-chat', side, base]
  const { data, isLoading, isError, refetch } = useQuery<ChatPage>({
    queryKey: key,
    queryFn: () => http.get(`${base}/messages`).then((r) => r.data),
    refetchInterval: 4000,
  })
  const [older, setOlder] = useState<ChatPage | null>(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)

  const latest = data?.messages ?? []
  const known = new Set(latest.map((m) => m.id))
  const messages = [...(older?.messages.filter((m) => !known.has(m.id)) ?? []), ...latest]
  const hasOlder = older ? older.hasOlder : !!data?.hasOlder
  const lastId = latest.at(-1)?.id

  useLayoutEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [lastId])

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
      await refetch()
      void queryClient.invalidateQueries({ queryKey: ['app-chats', side] })
      return true
    } catch (err) {
      toast(apiError(err) ?? tr(lang, 'notSent'))
      return false
    } finally { setBusy(false) }
  }

  async function sendText(text: string) {
    if (!text.trim() || busy) return
    if (await send(() => http.post(`${base}/messages`, { text: text.trim() })) && text === draft) onDraft('')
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
      <div className="flex flex-col gap-2.5 px-4 pt-3" style={{ paddingBottom: 'calc(150px + var(--sab))' }}>
        {top}
        {hasOlder && <button type="button" className="a-btn link self-center" onClick={loadOlder}>{tr(lang, 'older')}</button>}
        {messages.length === 0 && <p className="a-mu text-center py-10">{tr(lang, 'sayHi')}</p>}
        {messages.map((m) => {
          const mine = m.fromOwner === (side === 'owner')
          return (
            <div key={m.id} className={`a-bubble ${mine ? 'me' : ''}`} dir="auto">
              {m.attachment && <Attachment http={http} url={`${files}/${m.attachment.id}`} file={m.attachment} lang={lang} />}
              {m.text}
              <small dir="ltr" className="text-start">{messageTime(m.createdAt, lang)}</small>
            </div>
          )
        })}
        <div ref={end} />
      </div>
      <div className="fixed bottom-0 inset-x-0 mx-auto max-w-[520px] z-20 px-4 pt-2"
        style={{ background: 'rgb(var(--color-cream))', paddingBottom: 'calc(14px + var(--sab))' }}>
        <div className="a-chips mb-2.5">
          {quick.map((q) => <button key={q} type="button" className="a-chip a-ac" disabled={busy} onClick={() => void sendText(tr(lang, q))}>{tr(lang, q)}</button>)}
        </div>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void sendText(draft) }}>
          <button type="button" className="a-ic" style={{ width: 50, height: 50, borderRadius: 25 }} disabled={busy} aria-label={tr(lang, 'sendFile')} onClick={() => picker.current?.click()}><Icon n="cam" /></button>
          <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) sendFile(f) }} />
          <textarea rows={1} dir="auto" value={draft} onChange={(e) => onDraft(e.target.value)} placeholder={tr(lang, 'write')} aria-label={tr(lang, 'write')} maxLength={2000}
            className="a-input resize-none flex-1 min-w-0" style={{ borderRadius: 25, minHeight: 50, maxHeight: 130, fieldSizing: 'content' } as React.CSSProperties} />
          <button type="submit" className="a-ic accent" style={{ width: 50, height: 50, borderRadius: 25 }} disabled={busy || !draft.trim()} aria-label={tr(lang, 'chatsSend')}><Icon n="send" flip /></button>
        </form>
      </div>
    </>
  )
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

  if (image) return src ? <img src={src} alt={file.fileName} className="rounded-2xl max-h-64 mb-1.5" /> : <span className="block w-40 h-28 rounded-2xl mb-1.5" style={{ background: 'rgb(0 0 0 / .12)' }} />

  async function open() {
    try {
      const { data } = await http.get(url, { responseType: 'blob' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(data as Blob)
      a.download = file.fileName
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    } catch { toast(tr(lang, 'loadFail')) }
  }
  return <button type="button" onClick={open} className="flex items-center gap-2 underline mb-1 min-h-[32px]"><Icon n="doc" s={18} />{file.fileName || tr(lang, 'file')}</button>
}

export type ChatRow = { id: string; name: string; logo?: string | null; lastText: string; lastFromOwner: boolean; lastHasFile: boolean; lastAt: string; unread: number }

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
          <span className="flex-1 min-w-0 truncate a-mu" dir="auto">{c.lastText || (c.lastHasFile ? tr(lang, 'file') : '')}</span>
          {c.unread > 0 && <span className="a-count">{c.unread}</span>}
        </span>
      </span>
    </button>
  ))
}
