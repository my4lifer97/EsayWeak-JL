import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { KeyboardAvoidingView, ScrollView, View } from 'react-native'
import { Image } from 'expo-image'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { apiError } from '../lib/apiError'
import { API_URL } from '../lib/config'
import { openExternal } from '../lib/native'
import { getToken } from '../lib/store'
import { Avatar, B, Badge, bdi, Chips, Count, Icon, Input, LoadFailed, Loading, ltr, Sheet, T, toast, useColors, useEnv, useGo, V, type At, type IconName, type Scroller } from '../kit/ui'
import { tr, type AnyKey } from '../strings'
import { appPath, messageTime, splitLinks, type Side } from '../util'
import { FORM, toForm, useFilePick, type Picked } from './files'

// An automatic message, told in this side's words. `actions` are what this side can still do about
// it; the server leaves out the ones that no longer apply. What happened to a booking is only on
// Notifications; the chat shows the ones about talking itself.
export type NoticeAction = 'book' | 'coming' | 'move' | 'cancel' | 'again' | 'take' | 'decide'
export type Notice = { kind: string; title: string; appointmentId: string | null; actions: NoticeAction[]; url: string | null; over: boolean }
export type ChatMessage = {
  id: string; fromOwner: boolean; text: string; isRead: boolean; createdAt: string
  attachment: { id: string; fileName: string; contentType: string } | null
  notice?: Notice | null
}
// An older server still sends the ones about bookings here too.
const inChat = (m: ChatMessage) => !m.notice || m.notice.kind.startsWith('talk')
// Nobody writes until the customer has asked to talk and the owner approved.
export type Talk = 'none' | 'asked' | 'open'
// mayAsk false: the owner switched talking off. Automatic messages still arrive.
export type ChatPage = { messages: ChatMessage[]; hasOlder: boolean; talk: Talk; mayAsk?: boolean }

export const useChatPage = <P extends ChatPage = ChatPage>(http: AxiosInstance, side: Side, base: string) => useQuery<P>({
  queryKey: ['app-chat', side, base], queryFn: () => http.get(`${base}/messages`).then((r) => r.data), refetchInterval: 4000,
})

// One conversation between a customer and a business, the same on both sides. `base` is this chat's
// address on the server and `files` where its attachments live; both differ per side.
export default function Chat({ http, base, files, side, name, lang, top, tools, draft, onDraft }: {
  http: AxiosInstance; base: string; files: string; side: Side; name: string; lang: string
  top?: ReactNode; tools?: { icon: IconName; label: AnyKey; onPress: (at: At) => void }[]; draft: string; onDraft: (text: string) => void
}) {
  const queryClient = useQueryClient(), C = useColors(), { sab, focused } = useEnv(), go = useGo()
  const { data, isLoading, isError, refetch } = useChatPage(http, side, base)
  const talk = data?.talk ?? 'none'
  const [older, setOlder] = useState<Pick<ChatPage, 'messages' | 'hasOlder'> | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<Scroller>(null), low = useRef(true)

  const latest = data?.messages ?? []
  const known = new Set(latest.map((m) => m.id))
  const messages = [...(older?.messages.filter((m) => !known.has(m.id)) ?? []), ...latest]
  const hasOlder = older ? older.hasOlder : !!data?.hasOlder
  const shown = messages.filter(inChat)
  const lastId = latest.filter(inChat).at(-1)?.id
  // A new message brings the end into view; older ones loaded on top don't.
  useLayoutEffect(() => { low.current = true; const timer = setTimeout(() => box.current?.scrollToEnd({ animated: false }), 30); return () => clearTimeout(timer) }, [lastId, talk])

  // Seen: tell the server, and take the number off the Chats tab.
  const unseen = focused && latest.some((m) => inChat(m) && !m.isRead && m.fromOwner !== (side === 'owner'))
  useEffect(() => {
    if (!unseen) return
    http.post(`${base}/read`).then(() => queryClient.invalidateQueries({ queryKey: ['app-chats', side] })).catch(() => {})
  }, [unseen, lastId, base, http, queryClient, side])

  async function send(run: () => Promise<unknown>) {
    setBusy(true)
    try { await run(); return true } catch (err) { toast(apiError(err) ?? tr(lang, 'notSent')); return false } finally {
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
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      {tools && <V c="px-5 pb-2"><Chips>{tools.map((x) => <B key={x.label} c="a-chip gap-1.5" onPress={x.onPress}><Icon n={x.icon} s={17} c="a-ac" />{tr(lang, x.label)}</B>)}</Chips></V>}
      <ScrollView ref={box} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" scrollEventThrottle={64} maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onScroll={({ nativeEvent: e }) => { low.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 80 }}
        onContentSizeChange={() => { if (low.current) box.current?.scrollToEnd({ animated: false }) }} onLayout={() => { if (low.current) box.current?.scrollToEnd({ animated: false }) }}
        contentContainerStyle={{ gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 }}>
        {top}
        {hasOlder && <B c="a-btn link self-center" onPress={() => void loadOlder()}>{tr(lang, 'older')}</B>}
        {shown.length === 0 && <T c="a-mu text-center py-10">{tr(lang, talk === 'open' ? 'sayHi' : side === 'owner' ? 'introO' : data?.mayAsk === false ? 'offC' : 'introC')}</T>}
        {shown.map((m) => {
          const mine = m.fromOwner === (side === 'owner')
          if (m.notice) return <NoticeCard key={m.id} notice={m.notice} text={m.text} at={m.createdAt} lang={lang} onBook={(url) => go(url)} />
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
        {talk === 'asked' ? (
          <V c="pt-1 gap-3" role="status">
            <T c="font-medium">{tr(lang, side === 'owner' ? 'wantsTalk' : 'askWait').replace('{name}', bdi(name))}</T>
            {side === 'owner' ? <TalkAnswer http={http} base={base} lang={lang} busy={busy} run={send} /> : <B c="a-btn soft" disabled={busy} onPress={() => void send(() => http.post(`${base}/talk/end`))}>{tr(lang, 'askUndo')}</B>}
          </V>
        ) : talk === 'none' ? (side === 'owner' || data?.mayAsk === false ? <T c="a-mu text-center py-2">{tr(lang, data?.mayAsk !== false ? 'closedO' : side === 'owner' ? 'offO' : 'offC')}</T>
          : <B c="a-btn lg" disabled={busy} onPress={() => void send(() => http.post(`${base}/talk`))}><Icon n="chat" s={20} />{tr(lang, 'askTalk')}</B>
        ) : (
          <V c="flex items-end gap-2">
            <B c="a-ic" s={{ width: 52, height: 52 }} disabled={busy} label={tr(lang, 'sendFile')} onPress={pick}><Icon n="cam" /></B>
            <Input multiline c="flex-1" value={draft} onChange={onDraft} label={tr(lang, 'write')} placeholder={tr(lang, 'write')} maxLength={2000} s={{ minHeight: 52, maxHeight: 130 }} />
            <B c="a-ic accent" s={{ width: 52, height: 52, opacity: busy || !draft.trim() ? 0.45 : 1 }} disabled={busy || !draft.trim()} label={tr(lang, 'chatsSend')} onPress={() => void sendText()}><Icon n="send" flip /></B>
          </V>
        )}
      </View>
      {picker}
    </KeyboardAvoidingView>
  )
}

export function TalkAnswer({ http, base, lang, busy, run, onApproved }: { http: AxiosInstance; base: string; lang: string; busy: boolean; run: (call: () => Promise<unknown>) => Promise<unknown>; onApproved?: () => void }) {
  const answer = (approve: boolean) => void run(async () => { await http.post(`${base}/talk`, { approve }); if (approve) onApproved?.() })
  return <V c="flex gap-2"><B c="a-btn flex-1" disabled={busy} onPress={() => answer(true)}>{tr(lang, 'approve')}</B><B c="a-btn soft flex-1" disabled={busy} onPress={() => answer(false)}>{tr(lang, 'notNow')}</B></V>
}

// Ends an open chat. The owner can send the services list with the goodbye.
export function EndTalk({ http, base, side, lang, onClose }: { http: AxiosInstance; base: string; side: Side; lang: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  async function end(sendServiceList: boolean) {
    setBusy(true)
    try { await (side === 'owner' ? http.post(`${base}/finish`, { sendServiceList }) : http.post(`${base}/talk/end`)) } catch (err) { toast(apiError(err) ?? tr(lang, 'loadFail')) }
    for (const key of ['app-chat', 'app-chats']) void queryClient.invalidateQueries({ queryKey: [key] })
    onClose()
  }
  return (
    <Sheet title={tr(lang, 'endTalk')} onClose={onClose}>
      <T c="a-mu">{tr(lang, side === 'owner' ? 'endTalkQ' : 'endTalkC')}</T>
      <B c="a-btn lg" disabled={busy} onPress={() => void end(false)}>{tr(lang, 'chatsFinishOnly')}</B>
      {side === 'owner' && <B c="a-btn lg soft" disabled={busy} onPress={() => void end(true)}>{tr(lang, 'chatsFinishWithServices')}</B>}
    </Sheet>
  )
}

export const ICONS: Record<string, IconName> = {
  talkAsked: 'chat', talkOpened: 'chat', talkWithdrawn: 'x', talkDeclined: 'x', talkEnded: 'check', talkEndedServices: 'check',
  asksCancel: 'help', cancelDeclined: 'cal', coming: 'check', reminderTomorrow: 'bell', reminderSoon: 'bell', slotOpen: 'wait',
  customerMoved: 'swap', ownerMoved: 'swap', customerCancelled: 'x', ownerCancelled: 'x', ownerCancelledSeries: 'x', cancelApproved: 'x', ownerBookedSeries: 'repeat',
}

function NoticeCard({ notice, text, at, lang, onBook }: { notice: Notice; text: string; at: string; lang: string; onBook: (url: string) => void }) {
  const { url } = notice
  return (
    <V c="a-notice">
      <V c="flex items-center gap-2 font-semibold"><Icon n={ICONS[notice.kind] ?? 'cal'} s={19} c="a-ac" /><T c="flex-1">{notice.title}</T></V>
      <T auto c="mt-1.5 text-[15px] leading-snug">{text}</T>
      <T c="a-mu text-[12px] mt-1.5">{ltr(messageTime(at, lang))}</T>
      {url && notice.actions.includes('book') && <B c="a-btn soft mt-3" onPress={() => onBook(url)}>{tr(lang, 'mBook')}</B>}
    </V>
  )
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

export type ChatRow = { id: string; name: string; logo?: string | null; lastText: string; lastFromOwner: boolean; lastHasFile: boolean; lastAt: string; unread: number; talk: Talk }
export function ChatList({ rows, side, lang, onOpen }: { rows: ChatRow[]; side: Side; lang: string; onOpen: (row: ChatRow) => void }) {
  return rows.map((c) => (
    <B key={c.id} c="a-card flex items-center gap-3" onPress={() => onOpen(c)}>
      <Avatar name={c.name} url={c.logo} s={50} />
      <V c="flex-1">
        <V c="flex items-baseline gap-2"><T c="flex-1 truncate text-[17px] font-medium">{c.name}</T><T c="a-mu flex-none">{bdi(messageTime(c.lastAt, lang))}</T></V>
        <V c="flex items-center gap-2 mt-1 min-h-[22px]">
          <T auto c="flex-1 truncate a-mu">{c.lastText || (c.lastHasFile ? tr(lang, 'file') : '')}</T>
          {c.talk !== 'none' && <Badge look={c.talk === 'open' ? 'ok' : 'ask'}>{tr(lang, c.talk === 'open' ? 'chatsOpenBadge' : side === 'owner' ? 'tagAsk' : 'tagWait')}</Badge>}
          {c.unread > 0 && <Count n={c.unread} />}
        </V>
      </V>
    </B>
  ))
}
