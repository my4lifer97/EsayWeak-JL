import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { Avatar, B, bdi, Body, H2, Head, Icon, LoadFailed, Loading, Nothing, Screen, T, toast, useColors, useEnv, useGo, V } from '../kit/ui'
import { BookingChange } from '../customer/Bookings'
import { DecideCancel } from '../owner/Chats'
import { tr, type AnyKey } from '../strings'
import { messageTime, type Side } from '../util'
import { ICONS, type NoticeAction } from './Chat'

type Notification = {
  id: string; chatId: string; name: string; logo: string | null; kind: string; title: string; text: string
  createdAt: string; isNew: boolean; appointmentId: string | null; url: string | null; over: boolean
  // Missing from an older server.
  actions?: NoticeAction[]
}
// Answered right here; a tap on the message itself opens the booking.
const LABELS: Record<NoticeAction, AnyKey> = { book: 'mBook', coming: 'coming', move: 'moveB', cancel: 'cancelB', again: 'again', take: 'takeIt', decide: 'decide' }
const LOOK: Partial<Record<NoticeAction, string>> = { move: 'soft', cancel: 'soft a-red' }

// What happened to bookings, newest first: a customer about every business, an owner about every customer.
export default function Notifications({ side }: { side: Side }) {
  const owner = useAuth().language, customer = useCustomerAuth().language
  const lang = side === 'owner' ? owner : customer
  const http: AxiosInstance = side === 'owner' ? api : customerApi
  const url = side === 'owner' ? '/admin/app-notifications' : '/customer/notifications'
  const go = useGo(), client = useQueryClient(), C = useColors(), { focused } = useEnv()
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['notifications', side, lang], queryFn: () => http.get<Notification[]>(url).then((r) => r.data), refetchInterval: 15_000 })
  // Seeing them here makes them read, but they stay marked as new until the page is left.
  const [fresh, setFresh] = useState<string[]>([])
  const unread = (data ?? []).filter((n) => n.isNew).map((n) => n.id).join()
  useEffect(() => {
    if (!unread || !focused) return
    setFresh((ids) => [...ids, ...unread.split(',')])
    void http.post(`${url}/read`).then(() => client.invalidateQueries({ queryKey: ['app-chats', side, 'unread'] })).catch(() => {})
  }, [unread, focused, client, http, url, side])
  useEffect(() => { if (!focused) setFresh([]) }, [focused])

  function open(n: Notification) {
    if (side === 'owner') go(n.appointmentId ? `/admin/appointments/${n.appointmentId}` : n.url ?? `/admin/app-chats/${n.chatId}`)
    else go(n.appointmentId ? `/account/bookings/${n.appointmentId}` : n.url ?? `/${n.chatId}`)
  }
  const [busy, setBusy] = useState(false)
  const [change, setChange] = useState<{ id: string; action: 'move' | 'cancel' | 'decide' } | null>(null)
  async function answer(n: Notification, action: NoticeAction) {
    if (action === 'move' || action === 'cancel' || action === 'decide') { setChange({ id: n.appointmentId!, action }); return }
    if (action !== 'coming') { if (n.url) go(n.url); return }
    setBusy(true)
    try {
      await http.post(`/customer/appointments/${n.appointmentId}/attendance`)
      await refetch()
      toast(tr(lang, 'comingT'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  // An older server has no such list.
  const rows = data ?? ((error as { response?: { status?: number } } | null)?.response?.status === 404 ? [] : null)
  const isFresh = (n: Notification) => n.isNew || fresh.includes(n.id)
  const part = (title: 'alNew' | 'alOld', list: Notification[]) => list.length > 0 && (
    <View>
      <H2 c="mb-3">{tr(lang, title)}</H2>
      <V c="gap-3">
        {list.map((n) => (
          <V key={n.id} c="a-card">
            <B c="flex items-start gap-3" onPress={() => open(n)}>
              <View>
                <Avatar name={n.name} url={n.logo} s={50} />
                <V c="items-center justify-center" ink={C.onAccent} s={{ position: 'absolute', bottom: -4, end: -4, width: 26, height: 26, borderRadius: 13, backgroundColor: C.accent, borderWidth: 2, borderColor: C.surface }}><Icon n={ICONS[n.kind] ?? 'cal'} s={14} /></V>
              </View>
              <V c="flex-1">
                <T c="font-semibold text-[16px] leading-snug">{n.title}</T>
                <T auto c="text-[15px] leading-snug mt-0.5">{n.text}</T>
                {n.over && <T c="a-mu">{tr(lang, 'gone')}</T>}
                <T c="a-mu mt-1">{bdi(n.name)} · {bdi(messageTime(n.createdAt, lang))}</T>
              </V>
              {title === 'alNew' && <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: C.accent }} />}
            </B>
            {!!n.actions?.length && <V c="flex flex-wrap gap-2 mt-3">{n.actions.map((a) => <B key={a} c={`a-btn ${LOOK[a] ?? ''}`} s={{ flexGrow: 1 }} disabled={busy} onPress={() => void answer(n, a)}>{tr(lang, LABELS[a])}</B>)}</V>}
          </V>
        ))}
      </V>
    </View>
  )
  return (
    <Screen tabbed head={<Head lang={lang} big title={tr(lang, 'setAl')} />}>
      <Body>
        {isLoading ? <Loading lang={lang} /> : !rows ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : rows.length === 0 ? <Nothing icon="bell" title={tr(lang, 'alNone')} sub={tr(lang, side === 'owner' ? 'alNoneO' : 'alNoneS')} />
          : <>{part('alNew', rows.filter(isFresh))}{part('alOld', rows.filter((n) => !isFresh(n)))}</>}
      </Body>
      {change && (change.action === 'decide' ? <DecideCancel id={change.id} lang={lang} onClose={() => setChange(null)} />
        : <BookingChange id={change.id} action={change.action} lang={lang} onClose={() => setChange(null)} />)}
    </Screen>
  )
}
