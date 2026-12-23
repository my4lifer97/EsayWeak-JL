import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import CancelOptionsModal from '../../components/admin/CancelOptionsModal'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import RescheduleModal from '../../components/admin/RescheduleModal'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { itemName } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { When } from '../customer/parts'
import { meta } from '../customer/Business'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, Head, LoadFailed, Loading, Sheet, StatusBadge } from '../ui'
import { fullName, statusOf, useServices, useSettings, type OwnerAppt } from './data'
import { useMessage } from './parts'

const PAGE = 50
const STATUSES = [['', 'allStatuses'], ['CONFIRMED', 'statusConfirmed'], ['COMPLETED', 'statusCompleted'], ['CANCELLED', 'statusCancelled']] as const
const TYPES = [['', 'allTypes'], ['recurring', 'recurringOnly'], ['onetime', 'oneTimeOnly']] as const

export function Appointments() {
  const { language: lang } = useAuth()
  const navigate = useNavigate()
  // In the address, so Back from an appointment returns to the same list.
  const [params, setParams] = useSearchParams()
  const filter = params.get('show') ?? 'upcoming', status = params.get('status') ?? '', type = params.get('type') ?? '', item = params.get('item') ?? ''
  const [text, setText] = useState(params.get('q') ?? '')
  const [search, setSearch] = useState(text)
  const [sheet, setSheet] = useState<'filters' | 'new' | null>(null)
  function put(key: string, value: string) { setParams((p) => { if (value) p.set(key, value); else p.delete(key); return p }, { replace: true }) }
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(text.trim()); put('q', text.trim()) }, 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])
  const { data: services = [] } = useServices()
  const list = useInfiniteQuery({
    queryKey: ['appointments', 'list', filter, search, item, status, type],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.get<OwnerAppt[]>('/admin/appointments', { params: { filter, skip: pageParam, take: PAGE, search: search || undefined, itemId: item || undefined, status: status || undefined, type: type || undefined } })
      .then((r) => ({ items: r.data, total: Number(r.headers['x-total-count']) || r.data.length })),
    getNextPageParam: (last, pages) => { const n = pages.reduce((s, p) => s + p.items.length, 0); return last.items.length && n < last.total ? n : undefined },
    placeholderData: keepPreviousData,
  })
  // The backend's "upcoming" starts at midnight; what is already over today isn't upcoming.
  const rows = (list.data?.pages.flatMap((p) => p.items) ?? []).filter((a) => filter !== 'upcoming' || status || statusOf(a) !== 'COMPLETED')
  const filtered = !!(status || type || item)
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/business" title={tr(lang, 'appointments')} right={<button type="button" className="a-ic accent" aria-label={tr(lang, 'newAppointment')} onClick={() => setSheet('new')}><Icon n="plus" /></button>} />
      <div className="a-body">
        <div className="flex gap-2">
          <label className="a-search"><Icon n="search" s={20} /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr(lang, 'searchPlaceholder')} aria-label={tr(lang, 'searchPlaceholder')} /></label>
          <button type="button" className={`a-ic ${filtered ? 'accent' : ''}`} style={{ width: 48, height: 48 }} aria-label={tr(lang, 'filters')} onClick={() => setSheet('filters')}><Icon n="filter" /></button>
        </div>
        <div className="a-chips">
          {(['upcoming', 'today', 'past', 'all'] as const).map((f) => <button key={f} type="button" className={`a-chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => put('show', f)}>{tr(lang, f)}</button>)}
        </div>
        {list.isLoading || (list.isPlaceholderData && rows.length === 0) ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
          : rows.length === 0 && !list.hasNextPage ? <p className="a-mu text-center py-10">{tr(lang, 'noAppointments')}</p> : rows.map((a) => (
            <button key={a.id} type="button" className="a-card flex items-center gap-3" onClick={() => navigate(`/admin/appointments/${a.id}`)}>
              <Avatar name={a.customer.name} s={46} />
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5 font-medium wrap-anywhere">{fullName(a.customer)}{a.recurringSeriesId && <Icon n="repeat" s={15} className="a-ac" />}</span>
                <span className="block a-mu wrap-anywhere">{itemName(a.item, lang)}</span>
                <When date={a.date} time={a.startTime} lang={lang} className="text-[15px]" />
              </span>
              <StatusBadge lang={lang} status={statusOf(a)} />
            </button>
          ))}
        {list.hasNextPage && <button type="button" className="a-btn soft" disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</button>}
      </div>
      {sheet === 'new' && <NewAppointmentModal lang={lang} onClose={() => setSheet(null)} />}
      {sheet === 'filters' && (
        <Sheet title={tr(lang, 'filters')} onClose={() => setSheet(null)}>
          <Pick label={tr(lang, 'status')} value={status} onPick={(v) => put('status', v)} options={STATUSES.map(([v, k]) => [v, tr(lang, k)])} />
          <Pick label={tr(lang, 'typeL')} value={type} onPick={(v) => put('type', v)} options={TYPES.map(([v, k]) => [v, tr(lang, k)])} />
          <Pick label={tr(lang, 'service')} value={item} onPick={(v) => put('item', v)} options={[['', tr(lang, 'allServices')], ...services.map((s): [string, string] => [s.id, itemName(s, lang)])]} />
          <button type="button" className="a-btn lg" onClick={() => setSheet(null)}>{tr(lang, 'doneB')}</button>
          {filtered && <button type="button" className="a-btn link" onClick={() => setParams((p) => { for (const k of ['status', 'type', 'item']) p.delete(k); return p }, { replace: true })}>{tr(lang, 'clearFilters')}</button>}
        </Sheet>
      )}
    </div>
  )
}

function Pick({ label, value, options, onPick }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void }) {
  return (
    <div className="a-card" style={{ padding: 0 }}>
      <div className="a-label">{label}</div>
      <div className="flex flex-wrap gap-2">{options.map(([v, l]) => <button key={v} type="button" className={`a-chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} onClick={() => onPick(v)}>{l}</button>)}</div>
    </div>
  )
}

export function Appointment() {
  const { id } = useParams()
  const { language: lang } = useAuth()
  const { data: a, isLoading, error, refetch } = useQuery<OwnerAppt>({ queryKey: ['appointments', 'one', id], queryFn: () => api.get(`/admin/appointments/${id}`).then((r) => r.data) })
  const missing = (error as { response?: { status?: number } } | null)?.response?.status === 404
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/appointments" title={tr(lang, 'calLegendAppointment')} />
      {a ? <Detail a={a} lang={lang} /> : isLoading ? <Loading lang={lang} /> : missing ? <p className="a-mu text-center py-10">{tr(lang, 'appointmentNotFound')}</p> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
    </div>
  )
}

function Detail({ a, lang }: { a: OwnerAppt; lang: string }) {
  const queryClient = useQueryClient()
  const { data: settings } = useSettings()
  const [params] = useSearchParams()
  const status = statusOf(a)
  const asked = status === 'CANCELLATION_PENDING'
  const [sheet, setSheet] = useState<'move' | 'cancel' | null>(params.get('decide') && asked ? 'cancel' : null)
  const message = useMessage(a.customer, lang)
  function done() { setSheet(null); void queryClient.invalidateQueries({ queryKey: ['appointments'] }) }
  const open = a.status === 'CONFIRMED'
  return (
    <div className="a-body">
      <div className="a-card">
        <div className="flex items-center gap-3">
          <Avatar name={a.customer.name} s={50} />
          <span className="flex-1 min-w-0"><span className="block text-[18px] font-medium wrap-anywhere">{fullName(a.customer)}</span><span className="a-mu wrap-anywhere">{itemName(a.item, lang)}</span></span>
          <StatusBadge lang={lang} status={status} />
        </div>
        <When date={a.date} time={a.startTime} lang={lang} className="text-[22px] font-bold mt-3.5" />
        <div className="a-mu mt-1"><bdi dir="ltr">{a.startTime} – {a.endTime}</bdi> · {meta({ durationMinutes: a.item.durationMinutes, price: a.price }, lang)}</div>
        {open && !asked && a.attendanceStatus && <div className="mt-2.5 flex items-center gap-2 text-sm"><Icon n={a.attendanceStatus === 'CONFIRMED' ? 'check' : 'wait'} s={17} className="a-ac" />{tr(lang, a.attendanceStatus === 'CONFIRMED' ? 'attendanceConfirmed' : 'attendanceAsked')}</div>}
        {a.recurringSeriesId && <div className="mt-2.5 flex items-center gap-2 text-sm"><Icon n="repeat" s={17} className="a-ac" />{tr(lang, 'partOfSeries')}</div>}
      </div>
      <div className="flex gap-2.5">
        {open && !asked && <Tile icon="cal" label={tr(lang, 'rescheduleAppointment')} onClick={() => setSheet('move')} />}
        <Tile icon="chat" label={tr(lang, 'message')} onClick={() => void message.open()} />
        <a href={`tel:${a.customer.phone}`} className="a-card flex-1 flex flex-col items-center gap-2 text-center" style={{ padding: '14px 6px' }}><Icon n="phone" className="a-ac" /><span className="text-sm font-medium">{tr(lang, 'call')}</span><bdi dir="ltr" className="a-mu text-[13px]">{a.customer.phone}</bdi></a>
      </div>
      {a.notes && <div className="a-card"><span className="a-mu block mb-1">{tr(lang, 'notesLabel')}</span><span className="wrap-anywhere">{a.notes}</span></div>}
      {a.photoUrl && <div className="a-card"><div className="font-semibold mb-3">{tr(lang, 'referencePhoto')}</div><img src={mediaUrl(a.photoUrl)} alt={tr(lang, 'referencePhoto')} className="w-full max-h-[70vh] rounded-[20px] object-contain" /></div>}
      {open && <button type="button" className={`a-btn lg ${asked ? '' : 'danger'}`} onClick={() => setSheet('cancel')}>{tr(lang, asked ? 'decide' : 'cancelAppointment')}</button>}
      {message.sheet}
      {sheet === 'move' && <RescheduleModal lang={lang} appointmentId={a.id} itemId={a.item.id} onClose={() => setSheet(null)} onDone={done} />}
      {sheet === 'cancel' && <CancelOptionsModal lang={lang} appointmentId={a.id} waitlistEnabled={settings?.waitlistEnabled ?? false} pendingCancellation={asked} onClose={() => setSheet(null)} onDone={done} />}
    </div>
  )
}

function Tile({ icon, label, onClick }: { icon: 'cal' | 'chat'; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="a-card flex-1 flex flex-col items-center gap-2 text-center" style={{ padding: '14px 6px' }}><Icon n={icon} className="a-ac" /><span className="text-sm font-medium">{label}</span></button>
}
