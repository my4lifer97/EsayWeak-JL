import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { apiError } from '../lib/apiError'
import { openExternal } from '../lib/native'
import { Avatar, B, Badge, bdi, Chips, Count, Icon, Input, LoadFailed, Loading, ltr, T, toast, useColors, useEnv, useGo, V, type At, type IconName, type Scroller } from '../kit/ui'
import { Lift } from '../kit/keyboard'
import { tr, type AnyKey } from '../strings'
import { appPath, messageTime, splitLinks, type Side } from '../util'
import { canRecord, Recorder, useAttach, type Outgoing } from './Attach'
import { Attachment, PlaceCard, wordFor, type Attached } from './Attached'
import { FORM, toForm } from './files'
import { CONTACT, placeIn } from './media'

// What an automatic message (Notifications) can still be answered with; the server leaves out the ones that no longer apply.
export type NoticeAction = 'book' | 'coming' | 'move' | 'cancel' | 'again' | 'take' | 'decide'
export type ChatMessage = {
  id: string; fromOwner: boolean; text: string; isRead: boolean; createdAt: string
  attachment: Attached | null
}
// Anyone writes whenever they like ('open'), unless the owner switched the chat off or blocked this customer.
export type Talk = 'none' | 'open'
// blocked: only the owner is told.
export type ChatPage = { messages: ChatMessage[]; hasOlder: boolean; talk: Talk; blocked?: boolean }

export const useChatPage = <P extends ChatPage = ChatPage>(http: AxiosInstance, side: Side, base: string) => useQuery<P>({
  queryKey: ['app-chat', side, base], queryFn: () => http.get(`${base}/messages`).then((r) => r.data), refetchInterval: 4000,
})

// One conversation between a customer and a business, the same on both sides. `base` is this chat's
// address on the server and `files` where its attachments live; both differ per side.
export default function Chat({ http, base, files, side, name, lang, top, tools, draft, onDraft, onUnblock }: {
  http: AxiosInstance; base: string; files: string; side: Side; name: string; lang: string
  top?: ReactNode; tools?: { icon: IconName; label: AnyKey; onPress: (at: At) => void }[]; draft: string; onDraft: (text: string) => void; onUnblock?: () => void
}) {
  const queryClient = useQueryClient(), C = useColors(), { sab, focused } = useEnv()
  const { data, isLoading, isError, refetch } = useChatPage(http, side, base)
  const talk = data?.talk ?? 'none'
  const [older, setOlder] = useState<Pick<ChatPage, 'messages' | 'hasOlder'> | null>(null)
  const [busy, setBusy] = useState(false), [part, setPart] = useState<number | null>(null), [voice, setVoice] = useState(false)
  const box = useRef<Scroller>(null), low = useRef(true)

  const latest = data?.messages ?? []
  const known = new Set(latest.map((m) => m.id))
  const messages = [...(older?.messages.filter((m) => !known.has(m.id)) ?? []), ...latest]
  const hasOlder = older ? older.hasOlder : !!data?.hasOlder
  const lastId = latest.at(-1)?.id
  // A new message brings the end into view; older ones loaded on top don't.
  useLayoutEffect(() => { low.current = true; const timer = setTimeout(() => box.current?.scrollToEnd({ animated: false }), 30); return () => clearTimeout(timer) }, [lastId, talk])

  // Seen: tell the server, and take the number off the Chats tab.
  const unseen = focused && latest.some((m) => !m.isRead && m.fromOwner !== (side === 'owner'))
  useEffect(() => {
    if (!unseen) return
    http.post(`${base}/read`).then(() => queryClient.invalidateQueries({ queryKey: ['app-chats', side] })).catch(() => {})
  }, [unseen, lastId, base, http, queryClient, side])

  async function send(run: () => Promise<unknown>) {
    setBusy(true)
    try { await run(); return true } catch (err) { toast(apiError(err) ?? tr(lang, 'notSent')); return false } finally {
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
  // One after another. The first that fails stops, and it comes back with the ones after it.
  async function sendFiles(files: Outgoing[]) {
    let sent = 0
    await send(async () => {
      try {
        for (; sent < files.length; sent++) {
          const { file, caption } = files[sent], at = sent
          setPart(at / files.length)
          await http.post(`${base}/attachment`, await toForm({ file }, caption ? { caption } : {}), { ...FORM, onUploadProgress: (e) => { if (e.total) setPart((at + Math.min(1, e.loaded / e.total)) / files.length) } })
        }
      } finally { setPart(null) }
    })
    return files.slice(sent)
  }
  const [attach, sheets, getting] = useAttach({ lang, name, sendFiles, sendText: (text) => send(() => http.post(`${base}/messages`, { text })) })
  async function loadOlder() {
    try {
      const { data: page } = await http.get<ChatPage>(`${base}/messages`, { params: { before: messages[0]?.id } })
      low.current = false
      setOlder((o) => ({ messages: [...page.messages, ...(o?.messages ?? latest)], hasOlder: page.hasOlder }))
    } catch { toast(tr(lang, 'loadFail')) }
  }
  if (isLoading) return <Loading pad lang={lang} />
  if (isError && !data) return <LoadFailed lang={lang} onRetry={() => void refetch()} />

  return (
    <Lift less={sab} style={{ flex: 1 }}>
      {tools && <V c="px-5 pb-2"><Chips>{tools.map((x) => <B key={x.label} c="a-chip gap-1.5" onPress={x.onPress}><Icon n={x.icon} s={17} c="a-ac" />{tr(lang, x.label)}</B>)}</Chips></V>}
      <ScrollView ref={box} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" scrollEventThrottle={64} maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onScroll={({ nativeEvent: e }) => { low.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 80 }}
        onContentSizeChange={() => { if (low.current) box.current?.scrollToEnd({ animated: false }) }} onLayout={() => { if (low.current) box.current?.scrollToEnd({ animated: false }) }}
        contentContainerStyle={{ gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 }}>
        {top}
        {hasOlder && <B c="a-btn link self-center" onPress={() => void loadOlder()}>{tr(lang, 'older')}</B>}
        {messages.length === 0 && talk === 'open' && <T c="a-mu text-center py-10">{tr(lang, 'sayHi')}</T>}
        {messages.map((m) => {
          const mine = m.fromOwner === (side === 'owner'), place = m.attachment ? null : placeIn(m.text)
          return (
            <V key={m.id} ink={mine ? C.onAccent : C.ink} s={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', paddingVertical: 10, paddingHorizontal: 13, borderRadius: 20, backgroundColor: mine ? C.accent : C.surface, boxShadow: C.lift, ...(mine ? { borderTopEndRadius: 6 } : { borderTopStartRadius: 6 }) }}>
              {m.attachment && <Attachment http={http} side={side} url={`${files}/${m.attachment.id}`} file={m.attachment} text={m.text} lang={lang} />}
              {place ? <PlaceCard at={place} lang={lang} /> : !!m.text && m.attachment?.contentType !== CONTACT && <Linked text={m.text} side={side} />}
              <T c="text-[12px] opacity-75 mt-[3px]">{ltr(messageTime(m.createdAt, lang))}</T>
            </V>
          )
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 + sab, borderTopWidth: 1, borderTopColor: C.rule, backgroundColor: C.bg }}>
        {part !== null && (
          <V c="gap-2 pb-3" role="status">
            <T c="a-mu">{tr(lang, 'sendingN').replace('{p}', String(Math.round(part * 100)))}</T>
            <View style={{ height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: C.up }}><View style={{ width: `${part * 100}%`, height: 4, backgroundColor: C.accent }} /></View>
          </V>
        )}
        {data?.blocked ? (
          <V c="gap-2 py-1" role="status">
            <T c="a-mu text-center">{tr(lang, 'blockedO')}</T>
            <B c="a-btn soft" onPress={onUnblock}>{tr(lang, 'unblock')}</B>
          </V>
        ) : talk === 'none' ? <T c="a-mu text-center py-2">{tr(lang, side === 'owner' ? 'offO' : 'offC')}</T> : voice ? <Recorder lang={lang} onDone={(file) => { setVoice(false); if (file) void sendFiles([{ file }]) }} /> : (
          <V c="flex items-end gap-2">
            <B c="a-ic round" s={{ width: 52, height: 52, opacity: busy ? 0.45 : 1 }} disabled={busy} label={tr(lang, 'sendFile')} onPress={attach}>{getting ? <ActivityIndicator color={C.accent} /> : <Icon n="plus" c="a-ac" />}</B>
            <Input multiline c="flex-1" value={draft} onChange={onDraft} label={tr(lang, 'write')} placeholder={tr(lang, 'write')} maxLength={2000} s={{ minHeight: 52, maxHeight: 130 }} />
            {canRecord && !draft.trim() ? <B c="a-ic accent" s={{ width: 52, height: 52, opacity: busy ? 0.45 : 1 }} disabled={busy} label={tr(lang, 'recVoice')} onPress={() => setVoice(true)}><Icon n="mic" /></B>
              : <B c="a-ic accent" s={{ width: 52, height: 52, opacity: busy || !draft.trim() ? 0.45 : 1 }} disabled={busy || !draft.trim()} label={tr(lang, 'chatsSend')} onPress={() => void sendText()}><Icon n="send" flip /></B>}
          </V>
        )}
      </View>
      {sheets}
    </Lift>
  )
}

export const ICONS: Record<string, IconName> = {
  asksCancel: 'help', cancelDeclined: 'cal', coming: 'check', reminderTomorrow: 'bell', reminderSoon: 'bell', slotOpen: 'wait',
  customerMoved: 'swap', ownerMoved: 'swap', customerCancelled: 'x', ownerCancelled: 'x', ownerCancelledSeries: 'x', cancelApproved: 'x', ownerBookedSeries: 'repeat', comment: 'chat',
}

// Links can be tapped. For a customer, one to our own site (a booking link) opens that screen of the app.
function Linked({ text, side }: { text: string; side: Side }) {
  const go = useGo()
  return (
    <T auto selectable c="text-[15px] leading-snug">{splitLinks(text).map((p, i) => {
      const url = p.url
      if (!url) return p.text
      const path = side === 'customer' ? appPath(url) : null
      return <T key={i} role="link" c="underline" onPress={() => { if (path) go(path); else void openExternal(url) }}>{ltr(p.text)}</T>
    })}</T>
  )
}

export type ChatRow = { id: string; name: string; logo?: string | null; lastText: string; lastFromOwner: boolean; lastHasFile: boolean; lastFileType?: string | null; lastAt: string; unread: number; talk: Talk; blocked?: boolean }
export function ChatList({ rows, lang, onOpen }: { rows: ChatRow[]; lang: string; onOpen: (row: ChatRow) => void }) {
  return rows.map((c) => (
    <B key={c.id} c="a-card flex items-center gap-3" onPress={() => onOpen(c)}>
      <Avatar name={c.name} url={c.logo} s={50} />
      <V c="flex-1">
        <V c="flex items-baseline gap-2"><T c="flex-1 truncate text-[17px] font-medium">{c.name}</T><T c="a-mu flex-none">{bdi(messageTime(c.lastAt, lang))}</T></V>
        <V c="flex items-center gap-2 mt-1 min-h-[22px]">
          <T auto c="flex-1 truncate a-mu">{wordFor(lang, c.lastText, c.lastFileType, c.lastHasFile)}</T>
          {c.blocked && <Badge look="off">{tr(lang, 'blockedW')}</Badge>}
          {c.unread > 0 && <Count n={c.unread} />}
        </V>
      </V>
    </B>
  ))
}
