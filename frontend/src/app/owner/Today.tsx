import { Fragment, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import { useAuth } from '../../lib/auth'
import { formatDay } from '../../lib/dateLocale'
import { itemName } from '../../lib/i18n'
import { localToday } from '../../lib/localDate'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import Icon from '../icons'
import { PushOffer } from '../PushOffer'
import { TalkAnswer, type ChatRow } from '../shared/Chat'
import { tr } from '../strings'
import { Avatar, Hello, LoadFailed, Loading, Row, toast } from '../ui'
import { dayName } from '../util'
import { fullName, useComing, useOwnerChats, useSchedule, useServices, useSettings, type OwnerAppt } from './data'
import { shareLink } from '../Pickers'
import { websiteUrl } from './Hub'
import { When } from '../customer/parts'
import { MessageBtn } from './parts'
import { useOwnerLanguage } from './Settings'

export default function Today() {
  const { user, language: lang } = useAuth()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const [allAsks, setAllAsks] = useState(false)
  const setLang = useOwnerLanguage()
  const { data: s } = useSettings()
  const name = s?.name ?? user?.name ?? ''
  const first = s?.ownerFirstName || name
  const person = s?.ownerFirstName ? `${first} ${s.ownerFamilyName ?? ''}`.trim() : name
  const { data = [], isLoading, isLoadingError, isSuccess, dataUpdatedAt, refetch } = useComing()
  const known = isSuccess || dataUpdatedAt > 0
  const asks = data.filter((a) => a.pendingCancellationApproval && a.status === 'CONFIRMED')
  const talks = (useOwnerChats().data ?? []).filter((c) => c.talk === 'asked')
  const today = data.filter((a) => a.date.slice(0, 10) === localToday())
  // With nothing left today, the day is not empty of news: show what comes next.
  const later = today.some((a) => a.status === 'CONFIRMED') ? [] : data.filter((a) => a.date.slice(0, 10) > localToday()).slice(0, 3)
  const clock = format(new Date(), 'HH:mm')
  const passed = today.filter((a) => a.startTime <= clock).length
  return (
    <div className="a-screen tabbed">
      <Hello lang={lang} onLang={(l) => void setLang(l)} name={person} first={first} mark={<Avatar name={name} url={s?.logo} s={36} />} />
      <div className="flex flex-col items-center text-center px-5">
        <h1 className="m-0 text-[25px] leading-tight font-bold">{formatDay(new Date(), lang, 'long')}</h1>
        {known && <p className="a-mu m-0 mt-1">{today.length === 1 ? tr(lang, 'oneToday') : `${today.length} ${tr(lang, 'apptsToday')}`}</p>}
        <div className="flex justify-center gap-2 mt-4">
          <button type="button" className="a-reach" onClick={() => setAdding(true)}><span><Icon n="plus" /></span>{tr(lang, 'qNew')}</button>
          <button type="button" className="a-reach" onClick={() => navigate('/admin/schedule')}><span><Icon n="clock" /></span>{tr(lang, 'hoursT')}</button>
          <button type="button" className="a-reach" onClick={() => navigate('/admin/appointments')}><span><Icon n="list" /></span>{tr(lang, 'appointments')}</button>
          <button type="button" className="a-reach" onClick={(e) => shareLink(e.currentTarget, websiteUrl(user?.slug), name)}><span><Icon n="share" /></span>{tr(lang, 'qShare')}</button>
        </div>
      </div>
      <div className="a-body" style={{ paddingTop: 20 }}>
        <Start lang={lang} />
        {!known || (talks.length > 0 && asks.length === 0) ? null : asks.length === 0 ? <p className="m-0 flex items-center gap-2 a-mu"><Icon n="check" s={18} className="a-ac" />{tr(lang, 'noAsk')}</p> : (allAsks ? asks : asks.slice(0, 2)).map((a) => (
          <div key={a.id} className="a-ask">
            <div className="text-sm font-semibold" style={{ color: 'var(--ask)' }}>{tr(lang, 'asksCancel')}</div>
            <div className="mt-0.5 text-[20px] font-semibold wrap-anywhere">{fullName(a.customer)}</div>
            <div className="a-mu mb-3 wrap-anywhere">{dayName(a.date, lang)}, <bdi dir="ltr">{a.startTime}</bdi> · {itemName(a.item, lang)}</div>
            <div className="flex gap-2">
              <button type="button" className="a-btn flex-1" onClick={() => navigate(`/admin/appointments/${a.id}?decide=1`)}>{tr(lang, 'decide')}</button>
              <MessageBtn customer={a.customer} lang={lang} className="a-btn soft flex-1" />
            </div>
          </div>
        ))}
        {/* The first ones only: the day itself must stay in sight. */}
        {!allAsks && asks.length > 2 && <button type="button" className="a-btn soft" onClick={() => setAllAsks(true)}>{asks.length === 3 ? tr(lang, 'oneCancel') : `${asks.length - 2} ${tr(lang, 'moreCancels')}`}</button>}
        {known && talks.slice(0, 2).map((c) => <TalkCard key={c.id} c={c} lang={lang} />)}
        {known && talks.length > 2 && <button type="button" className="a-btn soft" onClick={() => navigate('/admin/chats')}>{talks.length === 3 ? tr(lang, 'oneAsk') : `${talks.length - 2} ${tr(lang, 'moreAsks')}`}</button>}
        {known && <PushOffer side="owner" lang={lang} />}
        <h2 className="a-h2">{tr(lang, 'today')}</h2>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : today.length === 0 ? <p className="a-card a-mu m-0">{tr(lang, 'freeDay')}</p>
          : (
            <ul className="a-visits">
              {today.map((a, i) => (
                <Fragment key={a.id}>
                  {i === passed && <Now lang={lang} clock={clock} />}
                  <TodayRow a={a} lang={lang} onClick={() => navigate(`/admin/appointments/${a.id}`)} />
                </Fragment>
              ))}
              {passed === today.length && <Now lang={lang} clock={clock} />}
            </ul>
          )}
        {later.length > 0 && <h2 className="a-h2">{tr(lang, 'upcoming')}</h2>}
        {later.map((a) => (
          <button key={a.id} type="button" className="a-card flex items-center gap-3" onClick={() => navigate(`/admin/appointments/${a.id}`)}>
            <Avatar name={fullName(a.customer)} s={46} />
            <span className="flex-1 min-w-0"><span className="block font-semibold wrap-anywhere">{fullName(a.customer)}</span><span className="block a-mu wrap-anywhere">{itemName(a.item, lang)}</span>{a.pendingCancellationApproval && <span className="block text-[13px] font-medium" style={{ color: 'var(--ask)' }}>{tr(lang, 'asksCancel')}</span>}</span>
            <When date={a.date} time={a.startTime} lang={lang} className="text-[15px] font-medium text-end" />
          </button>
        ))}
      </div>
      {adding && <NewAppointmentModal lang={lang} defaultDate={localToday()} onClose={() => setAdding(false)} />}
    </div>
  )
}

// Without services and hours nobody can book, so a new owner is led there first.
function Start({ lang }: { lang: string }) {
  const navigate = useNavigate()
  const { data: services } = useServices()
  const { data: schedule } = useSchedule()
  if (!services || !schedule) return null
  const steps = [[services.some((x) => x.isBookable), 'st1', '/admin/services'], [schedule.workingHours.some((h) => h.isActive), 'st2', '/admin/schedule']] as const
  if (steps.every(([ok]) => ok)) return null
  return (
    <section>
      <h2 className="a-h2 mb-3">{tr(lang, 'startHere')}</h2>
      <div className="a-rows">{steps.map(([ok, label, to], i) => <Row key={to} icon={ok ? 'check' : i ? 'clock' : 'tag'} tile={ok ? 'var(--t-green)' : undefined} title={tr(lang, label)} onClick={() => navigate(to)} />)}</div>
    </section>
  )
}

// Someone who wants to talk. Approving opens the chat right away.
function TalkCard({ c, lang }: { c: ChatRow; lang: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const path = `/admin/app-chats/${c.id}`
  async function run(call: () => Promise<unknown>) {
    setBusy(true)
    try { await call() } catch (err) { toast(apiError(err) ?? tr(lang, 'loadFail')) }
    await queryClient.invalidateQueries({ queryKey: ['app-chats', 'owner'] })
    setBusy(false)
  }
  return (
    <div className="a-ask">
      <button type="button" className="block w-full text-start mb-3" onClick={() => navigate(path)}>
        <span className="block a-ac text-sm font-semibold">{tr(lang, 'tagAsk')}</span>
        <span className="block mt-0.5 text-[20px] font-semibold wrap-anywhere">{c.name}</span>
      </button>
      <TalkAnswer http={api} base={path} lang={lang} busy={busy} run={run} onApproved={() => navigate(path)} />
    </div>
  )
}

function TodayRow({ a, lang, onClick }: { a: OwnerAppt; lang: string; onClick: () => void }) {
  const over = a.status === 'COMPLETED'
  const note = over ? tr(lang, 'statusCompleted') : a.pendingCancellationApproval ? tr(lang, 'asksCancel')
    : a.attendanceStatus ? tr(lang, a.attendanceStatus === 'CONFIRMED' ? 'attendanceConfirmed' : 'attendanceAsked') : ''
  const name = fullName(a.customer)
  return (
    <li className={over ? 'done' : ''}>
      <button type="button" className="plain" onClick={onClick}>
        <span className="when"><bdi dir="ltr" className={`text-[17px] font-semibold ${over ? 'text-muted' : 'a-ac'}`}>{a.startTime}</bdi></span>
        <Avatar name={name} s={46} />
        <span className="flex-1 min-w-0"><span className="flex items-center gap-1.5 font-semibold wrap-anywhere">{name}{a.recurringSeriesId && <Icon n="repeat" s={15} className="a-ac" />}</span><span className="block a-mu wrap-anywhere">{itemName(a.item, lang)}</span>
          {note && <span className="block text-[13px] font-medium" style={{ color: over ? 'rgb(var(--color-muted))' : a.pendingCancellationApproval ? 'var(--ask)' : a.attendanceStatus === 'CONFIRMED' ? 'var(--ok)' : 'rgb(var(--color-muted))' }}>{note}</span>}</span>
      </button>
    </li>
  )
}

// Where the clock stands among today's appointments.
const Now = ({ lang, clock }: { lang: string; clock: string }) => <li className="a-today"><b className="a-ac font-semibold">{tr(lang, 'now')}</b><bdi dir="ltr" className="text-muted">{clock}</bdi></li>
