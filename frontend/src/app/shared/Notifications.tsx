import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'
import Icon from '../icons'
import { BookingChange } from '../customer/Bookings'
import { Nothing } from '../customer/parts'
import { DecideCancel } from '../owner/Chats'
import { ICONS, type NoticeAction } from './Chat'
import { tr, type AnyKey } from '../strings'
import { Avatar, Head, LoadFailed, Loading, toast } from '../ui'
import { messageTime, type Side } from '../util'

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
  const navigate = useNavigate()
  const client = useQueryClient()
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['notifications', side, lang], queryFn: () => http.get<Notification[]>(url).then((r) => r.data), refetchInterval: 15_000 })
  // Seeing them here makes them read, but they stay marked as new until the page is left.
  const [fresh, setFresh] = useState<string[]>([])
  const unread = (data ?? []).filter((n) => n.isNew).map((n) => n.id).join()
  useEffect(() => {
    if (!unread) return
    setFresh((ids) => [...ids, ...unread.split(',')])
    void http.post(`${url}/read`)
      .then(() => client.invalidateQueries({ queryKey: ['app-chats', side, 'unread'] })).catch(() => {})
  }, [unread, client, http, url, side])

  function open(n: Notification) {
    if (side === 'owner') navigate(n.appointmentId ? `/admin/appointments/${n.appointmentId}` : `/admin/app-chats/${n.chatId}`)
    else navigate(n.appointmentId ? `/account/bookings/${n.appointmentId}` : n.url ?? `/${n.chatId}`)
  }
  const [busy, setBusy] = useState(false)
  const [change, setChange] = useState<{ id: string; action: 'move' | 'cancel' | 'decide' } | null>(null)
  async function answer(n: Notification, action: NoticeAction) {
    if (action === 'move' || action === 'cancel' || action === 'decide') return setChange({ id: n.appointmentId!, action })
    if (action !== 'coming') return n.url && navigate(n.url)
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
    <section>
      <h2 className="a-h2 mb-3">{tr(lang, title)}</h2>
      <div className="flex flex-col gap-3">
        {list.map((n) => (
          <div key={n.id} className="a-card">
          <button type="button" className="a-alert" onClick={() => open(n)}>
            <span className="who"><Avatar name={n.name} url={n.logo} s={50} /><Icon n={ICONS[n.kind] ?? 'cal'} s={16} /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-[16px] leading-snug">{n.title}</span>
              <span className="body text-[15px] leading-snug mt-0.5 whitespace-pre-line wrap-anywhere">{n.text}</span>
              {n.over && <span className="block a-mu">{tr(lang, 'gone')}</span>}
              <span className="block a-mu mt-1"><bdi>{n.name}</bdi> · <bdi>{messageTime(n.createdAt, lang)}</bdi></span>
            </span>
            {title === 'alNew' && <span className="new" />}
          </button>
          {!!n.actions?.length && <div className="flex flex-wrap gap-2 mt-3">{n.actions.map((a) => <button key={a} type="button" className={`a-btn flex-auto ${LOOK[a] ?? ''}`} disabled={busy} onClick={() => void answer(n, a)}>{tr(lang, LABELS[a])}</button>)}</div>}
          </div>
        ))}
      </div>
    </section>
  )
  return (
    <div className="a-screen tabbed">
      <Head lang={lang} big title={tr(lang, 'setAl')} />
      <div className="a-body">
        {isLoading ? <Loading lang={lang} /> : !rows ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : rows.length === 0 ? <Nothing icon="bell" title={tr(lang, 'alNone')} sub={tr(lang, side === 'owner' ? 'alNoneO' : 'alNoneS')} />
          : <>{part('alNew', rows.filter(isFresh))}{part('alOld', rows.filter((n) => !isFresh(n)))}</>}
      </div>
      {change && (change.action === 'decide' ? <DecideCancel id={change.id} lang={lang} onClose={() => setChange(null)} />
        : <BookingChange id={change.id} action={change.action} lang={lang} onClose={() => setChange(null)} />)}
    </div>
  )
}
