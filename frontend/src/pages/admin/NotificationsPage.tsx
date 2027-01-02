import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, isToday } from 'date-fns'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { dateLocale } from '../../lib/dateLocale'
import { t } from '../../lib/i18n'
import AppointmentDetailsModal from '../../components/admin/AppointmentDetailsModal'
import { UNREAD_KEY } from '../../components/admin/ownerData'
import { Avatar, Empty, Loaded, PRIMARY } from '../../components/admin/ui'

type Notification = {
  id: string; chatId: string; name: string; logo: string | null; title: string; text: string
  createdAt: string; isNew: boolean; appointmentId: string | null; url: string | null; over: boolean; actions?: string[]
}

// A post's address in the app is another page here.
const placeOf = (url: string) => {
  const comments = /[?&]comments=([^&]+)/.exec(url)?.[1]
  return url.startsWith('/admin/posts') ? `/admin/page${comments ? `?comments=${comments}` : ''}` : null
}

// What customers did, newest first: booked, moved, cancelled, asked to cancel, commented.
export default function NotificationsPage() {
  const { language: lang } = useAuth()
  const navigate = useNavigate()
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['notifications', lang],
    queryFn: () => api.get<Notification[]>('/admin/app-notifications').then((r) => r.data),
    refetchInterval: 15_000,
  })
  const rows = query.data ?? []
  // Seeing them here makes them read, but they stay marked as new until the page is left.
  const [fresh, setFresh] = useState<string[]>([])
  const unread = rows.filter((n) => n.isNew).map((n) => n.id).join()
  useEffect(() => {
    if (!unread) return
    setFresh((ids) => [...ids, ...unread.split(',')])
    void api.post('/admin/app-notifications/read').then(() => client.invalidateQueries({ queryKey: UNREAD_KEY })).catch(() => {})
  }, [unread, client])
  const [open, setOpen] = useState<{ id: string; decide?: boolean } | null>(null)

  function go(n: Notification) {
    if (n.appointmentId) setOpen({ id: n.appointmentId })
    else navigate((n.url && placeOf(n.url)) ?? `/admin/chats?with=${n.chatId}`)
  }
  const isFresh = (n: Notification) => n.isNew || fresh.includes(n.id)
  const part = (title: 'alNew' | 'alOld', list: Notification[]) => list.length > 0 && (
    <section>
      <h2 className="text-ink font-semibold text-lg mb-3">{t(lang, title)}</h2>
      <div className="space-y-2">
        {list.map((n) => (
          <div key={n.id} className="bg-surface border border-line rounded-xl px-5 py-4 flex flex-wrap items-center gap-3">
            <button onClick={() => go(n)} className="min-w-0 flex-1 basis-56 text-start flex items-start gap-3">
              <Avatar name={n.name} url={n.logo} />
              <span className="min-w-0">
                <span className="block text-ink text-sm font-medium wrap-anywhere">{title === 'alNew' && <span aria-hidden className="inline-block w-2 h-2 rounded-full bg-coral me-1.5" />}{n.title}</span>
                <span className="block text-muted text-sm wrap-anywhere" dir="auto">{n.text}</span>
                {n.over && <span className="block text-muted text-sm">{t(lang, 'gone')}</span>}
                <span className="block text-muted text-xs mt-1"><bdi>{n.name}</bdi> · <bdi>{when(n.createdAt, lang)}</bdi></span>
              </span>
            </button>
            {n.actions?.includes('decide') && n.appointmentId && (
              <button onClick={() => setOpen({ id: n.appointmentId!, decide: true })} className={PRIMARY}>{t(lang, 'decide')}</button>
            )}
          </div>
        ))}
      </div>
    </section>
  )
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-ink mb-6">{t(lang, 'navNotices')}</h1>
      <Loaded lang={lang} query={query}>
        {rows.length === 0 ? <Empty title={t(lang, 'alNone')} sub={t(lang, 'alNoneO')} />
          : <div className="space-y-6">{part('alNew', rows.filter(isFresh))}{part('alOld', rows.filter((n) => !isFresh(n)))}</div>}
      </Loaded>
      {open && <AppointmentDetailsModal key={open.id} id={open.id} decide={open.decide} lang={lang} onClose={() => setOpen(null)} />}
    </div>
  )
}

function when(iso: string, lang: string) {
  const d = new Date(iso)
  return isToday(d) ? format(d, 'HH:mm') : format(d, 'd MMM HH:mm', { locale: dateLocale(lang) })
}
