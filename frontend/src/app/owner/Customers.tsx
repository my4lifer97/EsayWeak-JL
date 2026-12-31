import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { itemName } from '../../lib/i18n'
import { Nothing } from '../customer/parts'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, Head, LoadFailed, Loading, Row, StatusBadge } from '../ui'
import { dayName, dots } from '../util'
import { fullName, statusOf, useCustomers, type OwnerAppt, type OwnerCustomer } from './data'
import { useBlock, useMessage } from './parts'

const visitsOf = (c: OwnerCustomer, lang: string) => (c.visits === 0 ? tr(lang, 'noVisitYet') : `${c.visits} ${tr(lang, c.visits === 1 ? 'visit1' : 'visitsW')}`)

// Everyone who booked here, the latest visitor first.
export function Customers() {
  const { language: lang } = useAuth()
  const navigate = useNavigate()
  const { data = [], isLoading, isLoadingError, refetch } = useCustomers()
  const [text, setText] = useState('')
  const [shown, setShown] = useState(60)
  const q = text.trim().toLowerCase(), digits = q.replace(/\D/g, '').replace(/^0/, '')
  const found = data.filter((c) => !q || fullName(c).toLowerCase().includes(q) || (digits.length > 2 && c.phone.replace(/\D/g, '').includes(digits)))
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/business?tab=tools" title={tr(lang, 'custs')} />
      <div className="a-body">
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="user" title={tr(lang, 'custNone')} sub={tr(lang, 'custNoneS')} />
          : (
            <>
              <label className="a-search"><Icon n="search" s={20} /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr(lang, 'searchPlaceholder')} aria-label={tr(lang, 'searchPlaceholder')} /></label>
              {found.length === 0 ? <Nothing icon="search" title={tr(lang, 'custNoMatch')} /> : (
                <div className="a-rows">
                  {found.slice(0, shown).map((c) => (
                    <button key={c.id} type="button" className="a-row plain" onClick={() => navigate(`/admin/customers/${c.id}`)}>
                      <Avatar name={fullName(c)} s={46} />
                      <span className="flex-1 min-w-0"><span className="block font-semibold wrap-anywhere">{fullName(c)}</span>
                        <span className="block a-mu">{dots(visitsOf(c, lang), c.nextVisit ? `${tr(lang, 'nextW')} ${dayName(c.nextVisit, lang)}` : c.lastVisit && `${tr(lang, 'lastW')} ${dayName(c.lastVisit, lang)}`)}</span></span>
                      <Icon n="next" s={18} flip className="opacity-60" />
                    </button>
                  ))}
                  {found.length > shown && <button type="button" className="a-btn soft" onClick={() => setShown(shown + 60)}>{tr(lang, 'more')}</button>}
                </div>
              )}
            </>
          )}
      </div>
    </div>
  )
}

// One customer: reach them, book for them, and everything they had here.
export function CustomerCard() {
  const { id = '' } = useParams()
  const { language: lang } = useAuth()
  const { data, isLoading, refetch } = useCustomers()
  const c = data?.find((x) => x.id === id)
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/customers" title={tr(lang, 'custT')} />
      {c ? <Card c={c} lang={lang} /> : isLoading ? <Loading lang={lang} /> : data ? <Nothing icon="user" title={tr(lang, 'custNoMatch')} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
    </div>
  )
}

function Card({ c, lang }: { c: OwnerCustomer; lang: string }) {
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const message = useMessage(c, lang), setBlocked = useBlock(lang)
  const list = useQuery({
    queryKey: ['appointments', 'customer', c.id],
    queryFn: () => api.get<OwnerAppt[]>('/admin/appointments', { params: { filter: 'all', customerId: c.id, take: 200 } }).then((r) => r.data),
  })
  const at = (a: OwnerAppt) => a.date + a.startTime
  const coming = (list.data ?? []).filter((a) => a.status === 'CONFIRMED').sort((a, b) => at(a).localeCompare(at(b)))
  const over = (list.data ?? []).filter((a) => a.status !== 'CONFIRMED').sort((a, b) => at(b).localeCompare(at(a)))
  const rows = (title: string, all: OwnerAppt[]) => all.length > 0 && (
    <section>
      <h2 className="a-h2 mb-3">{title}</h2>
      <div className="a-rows">
        {all.map((a) => <Row key={a.id} title={<span className="font-medium">{itemName(a.item, lang)}</span>} sub={<>{dayName(a.date, lang)}, <bdi dir="ltr">{a.startTime}</bdi></>}
          end={a.status === 'COMPLETED' ? undefined : <StatusBadge lang={lang} status={statusOf(a)} />} onClick={() => navigate(`/admin/appointments/${a.id}`)} />)}
      </div>
    </section>
  )
  return (
    <div className="a-body">
      <div className="flex flex-col items-center text-center">
        <span className="a-ring"><Avatar name={fullName(c)} s={84} /></span>
        <h2 className="m-0 mt-3 text-[22px] leading-tight font-bold wrap-anywhere">{fullName(c)}</h2>
        <p className="a-mu m-0 mt-1">{dots(visitsOf(c, lang), c.lastVisit && `${tr(lang, 'lastW')} ${dayName(c.lastVisit, lang)}`)}</p>
      </div>
      <button type="button" className="a-btn lg" onClick={() => setAdding(true)}><Icon n="plus" s={20} />{tr(lang, 'newAppointment')}</button>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="a-btn soft" onClick={() => void message.open()}><Icon n="chat" s={18} />{tr(lang, 'message')}</button>
        <a className="a-btn soft" href={`tel:${c.phone}`}><Icon n="phone" s={18} />{tr(lang, 'call')}</a>
      </div>
      {c.accountId && (
        <div className="flex flex-col gap-2">
          {c.blocked && <p className="a-mu text-center m-0">{tr(lang, 'blockedO')}</p>}
          <button type="button" className={`a-btn ${c.blocked ? 'soft' : 'danger'}`} onClick={() => void setBlocked(c.accountId!, !c.blocked)}>{tr(lang, c.blocked ? 'unblock' : 'block')}</button>
        </div>
      )}
      {list.isLoading ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
        : <>{rows(tr(lang, 'comingW'), coming)}{rows(tr(lang, 'before'), over)}</>}
      {message.sheet}
      {adding && <NewAppointmentModal lang={lang} initialCustomer={{ customerId: c.id, label: `${fullName(c)} · ${c.phone}` }} onClose={() => { setAdding(false); void list.refetch() }} />}
    </div>
  )
}
