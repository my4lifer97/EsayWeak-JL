import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import { useAuth } from '../../lib/auth'
import { itemName } from '../../lib/i18n'
import { localToday } from '../../lib/localDate'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, LangPill, Links, LoadFailed, Loading, Logo } from '../ui'
import { greeting } from '../util'
import { useSaveSettings } from './Settings'
import { fullName, useComing, type OwnerAppt } from './data'
import { When } from '../customer/parts'
import { MessageBtn } from './parts'

export default function Today() {
  const { user, language: lang } = useAuth()
  const navigate = useNavigate()
  const save = useSaveSettings()
  const [adding, setAdding] = useState(false)
  const { data = [], isLoading, isError, refetch } = useComing()
  const asks = data.filter((a) => a.pendingCancellationApproval && a.status === 'CONFIRMED')
  const today = data.filter((a) => a.date.slice(0, 10) === localToday())
  return (
    <div className="a-screen tabbed">
      <div className="a-hero top">
        <Links />
        <div className="relative flex items-center gap-2">
          <Logo /><span className="flex-1 text-[21px] font-bold">Torlink</span>
          <LangPill value={lang} onChange={(l) => void save.language(l)} />
        </div>
        <h1 className="relative m-0 mt-7 text-[28px] font-bold wrap-anywhere">{greeting(lang)}, {user?.name}</h1>
        <p className="relative m-0 mt-1.5 text-[15px]" style={{ color: '#c9dedc' }}><b>{today.length}</b> {tr(lang, 'apptsToday')}</p>
      </div>
      <div className="a-body relative" style={{ marginTop: -46 }}>
        {asks.length === 0 ? <div className="a-card flex items-center gap-3"><Icon n="check" className="a-ac" />{tr(lang, 'noAsk')}</div> : asks.map((a) => (
          <div key={a.id} className="a-card">
            <div className="flex items-center gap-3">
              <Avatar name={a.customer.name} s={48} />
              <span className="flex-1 min-w-0"><span className="block text-[17px] font-medium wrap-anywhere">{fullName(a.customer)}</span><span className="a-mu">{itemName(a.item, lang)}</span></span>
              <span className="a-ac text-[13px]">{tr(lang, 'asksCancel')}</span>
            </div>
            <When date={a.date} time={a.startTime} lang={lang} className="text-xl font-semibold my-3.5" />
            <div className="flex gap-2">
              <button type="button" className="a-btn flex-1" onClick={() => navigate(`/admin/appointments/${a.id}?decide=1`)}>{tr(lang, 'decide')}</button>
              <MessageBtn customer={a.customer} lang={lang} className="a-btn soft flex-1" />
            </div>
          </div>
        ))}
        <div className="flex items-center">
          <h2 className="a-h2 flex-1">{tr(lang, 'today')}</h2>
          <button type="button" className="a-btn link" onClick={() => setAdding(true)}><Icon n="plus" s={18} />{tr(lang, 'newAppointment')}</button>
        </div>
        {isLoading ? <Loading lang={lang} /> : isError && data.length === 0 ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : today.length === 0 ? <div className="a-card a-mu">{tr(lang, 'freeDay')}</div>
          : <div className="a-rows">{today.map((a) => <TodayRow key={a.id} a={a} lang={lang} onClick={() => navigate(`/admin/appointments/${a.id}`)} />)}</div>}
      </div>
      {adding && <NewAppointmentModal lang={lang} defaultDate={localToday()} onClose={() => setAdding(false)} />}
    </div>
  )
}

function TodayRow({ a, lang, onClick }: { a: OwnerAppt; lang: string; onClick: () => void }) {
  const over = a.status === 'COMPLETED'
  const note = over ? tr(lang, 'statusCompleted') : a.pendingCancellationApproval ? tr(lang, 'asksCancel')
    : a.attendanceStatus ? tr(lang, a.attendanceStatus === 'CONFIRMED' ? 'attendanceConfirmed' : 'attendanceAsked') : ''
  return (
    <button type="button" className="a-row" style={{ minHeight: 60, opacity: over ? 0.6 : 1 }} onClick={onClick}>
      <bdi dir="ltr" className="font-semibold w-12">{a.startTime}</bdi>
      <span className="w-1 h-9 rounded-full shrink-0" style={{ background: a.recurringSeriesId ? '#8A4B6B' : '#2F6A70' }} />
      <span className="flex-1 min-w-0"><span className="block font-medium wrap-anywhere">{fullName(a.customer)}</span><span className="block a-mu wrap-anywhere">{itemName(a.item, lang)}</span></span>
      <span className="text-[13px] max-w-[90px] text-end" style={{ color: a.pendingCancellationApproval && !over ? 'var(--ac)' : a.attendanceStatus === 'CONFIRMED' && !over ? 'var(--ok)' : 'rgb(var(--color-muted))' }}>{note}</span>
    </button>
  )
}
