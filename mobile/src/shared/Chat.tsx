import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { Image } from 'expo-image'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { apiError } from '../lib/apiError'
import { API_URL } from '../lib/config'
import { openExternal } from '../lib/native'
import { getToken } from '../lib/store'
import { Avatar, B, Badge, bdi, Chips, Count, Icon, Input, LoadFailed, Loading, ltr, T, toast, useColors, useEnv, useGo, V, type At, type IconName, type Scroller } from '../kit/ui'
import { Lift } from '../kit/keyboard'
import { tr, type AnyKey } from '../strings'
import { appPath, messageTime, splitLinks, type Side } from '../util'
import { FORM, toForm, useFilePick, type Picked } from './files'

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
  const [busy, setBusy] = useState(false)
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
  const [pick, picker] = useFilePick(lang, (file: Picked) => void send(async () => http.post(`${base}/attachment`, await toForm({ file }), FORM)), { docs: true })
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
          const mine = m.fromOwner === (side === 'owner')
          return (
            <V key={m.id} ink={mine ? C.onAccent : C.ink} s={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', paddingVertical: 10, paddingHorizontal: 13, borderRadius: 20, backgroundColor: mine ? C.accent : C.surface, boxShadow: C.lift, ...(mine ? { borderTopEndRadius: 6 } : { borderTopStartRadius: 6 }) }}>
              {m.attachment && <Attachment http={http} side={side} url={`${files}/${m.attachment.id}`} file={m.attachment} lang={lang} />}
              {!!m.text && <Linked text={m.text} side={side} />}
              <T c="text-[12px] opacity-75 mt-[3px]">{ltr(messageTime(m.createdAt, lang))}</T>
            </V>
          )
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 + sab, borderTopWidth: 1, borderTopColor: C.rule, backgroundColor: C.bg }}>
        {data?.blocked ? (
          <V c="gap-2 py-1" role="status">
            <T c="a-mu text-center">{tr(lang, 'blockedO')}</T>
            <B c="a-btn soft" onPress={onUnblock}>{tr(lang, 'unblock')}</B>
          </V>
        ) : talk === 'none' ? <T c="a-mu text-center py-2">{tr(lang, side === 'owner' ? 'offO' : 'offC')}</T> : (
          <V c="flex items-end gap-2">
            <B c="a-ic" s={{ width: 52, height: 52 }} disabled={busy} label={tr(lang, 'sendFile')} onPress={pick}><Icon n="cam" /></B>
            <Input multiline c="flex-1" value={draft} onChange={onDraft} label={tr(lang, 'write')} placeholder={tr(lang, 'write')} maxLength={2000} s={{ minHeight: 52, maxHeight: 130 }} />
            <B c="a-ic accent" s={{ width: 52, height: 52, opacity: busy || !draft.trim() ? 0.45 : 1 }} disabled={busy || !draft.trim()} label={tr(lang, 'chatsSend')} onPress={() => void sendText()}><Icon n="send" flip /></B>
          </V>
        )}
      </View>
      {picker}
    </Lift>
  )
}

export const ICONS: Record<string, IconName> = {
  asksCancel: 'help', cancelDeclined: 'cal', coming: 'check', reminderTomorrow: 'bell', reminderSoon: 'bell', slotOpen: 'wait',
  customerMoved: 'swap', ownerMoved: 'swap', customerCancelled: 'x', ownerCancelled: 'x', ownerCancelledSeries: 'x', cancelApproved: 'x', ownerBookedSeries: 'repeat',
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

// Photos are fetched with the sign-in; a document opens in the phone's browser, which can save and show it.
function Attachment({ http, url, file, lang, side }: { http: AxiosInstance; url: string; file: { fileName: string; contentType: string }; lang: string; side: Side }) {
  const [ratio, setRatio] = useState(1.4)
  // One object for as long as it is shown: a new one would load the photo again.
  const photo = useMemo(() => ({ uri: `${API_URL}/api${url}`, headers: { Authorization: `Bearer ${getToken(side === 'owner' ? 'token' : 'customerToken')}` } }), [url, side])
  if (file.contentType.startsWith('image/')) {
    const width = Math.min(230, 256 * ratio)
    return <Image source={photo} accessibilityLabel={file.fileName} contentFit="cover" transition={150}
      onLoad={(e) => setRatio(e.source.width / e.source.height)} style={{ width, height: width / ratio, maxWidth: '100%', borderRadius: 14, marginBottom: 6, backgroundColor: 'rgba(0,0,0,.12)' }} />
  }
  async function open() {
    try {
      const { data } = await http.get<{ path: string }>(`${url}/link`)
      await openExternal(`${API_URL}${data.path}`)
    } catch { toast(tr(lang, 'loadFail')) }
  }
  return <B c="flex items-center gap-2 mb-1 min-h-[32px]" onPress={() => void open()}><Icon n="doc" s={18} /><T c="underline text-[15px]">{file.fileName || tr(lang, 'file')}</T></B>
}

export type ChatRow = { id: string; name: string; logo?: string | null; lastText: string; lastFromOwner: boolean; lastHasFile: boolean; lastAt: string; unread: number; talk: Talk; blocked?: boolean }
export function ChatList({ rows, lang, onOpen }: { rows: ChatRow[]; lang: string; onOpen: (row: ChatRow) => void }) {
  return rows.map((c) => (
    <B key={c.id} c="a-card flex items-center gap-3" onPress={() => onOpen(c)}>
      <Avatar name={c.name} url={c.logo} s={50} />
      <V c="flex-1">
        <V c="flex items-baseline gap-2"><T c="flex-1 truncate text-[17px] font-medium">{c.name}</T><T c="a-mu flex-none">{bdi(messageTime(c.lastAt, lang))}</T></V>
        <V c="flex items-center gap-2 mt-1 min-h-[22px]">
          <T auto c="flex-1 truncate a-mu">{c.lastText || (c.lastHasFile ? tr(lang, 'file') : '')}</T>
          {c.blocked && <Badge look="off">{tr(lang, 'blockedW')}</Badge>}
          {c.unread > 0 && <Count n={c.unread} />}
        </V>
      </V>
    </B>
  ))
}
