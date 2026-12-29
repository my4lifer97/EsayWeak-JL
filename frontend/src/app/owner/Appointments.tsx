import { Fragment, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import CancelOptionsModal from '../../components/admin/CancelOptionsModal'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import RescheduleModal from '../../components/admin/RescheduleModal'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { itemName } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { Ticket } from '../customer/parts'
import { meta } from '../customer/Business'
import Icon from '../icons'
import { tr } from '../strings'
import { Head, LoadFailed, Loading, Pop, Row, StatusBadge } from '../ui'
import { dayName } from '../util'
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
  const [adding, setAdding] = useState(false)
  const [filters, setFilters] = useState<Element | null>(null)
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
    // Only the first page: every loaded page is read again each time.
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) > 1 ? false : 10_000),
  })
  // The backend's "upcoming" starts at midnight; what is already over today isn't upcoming, nor is a
  // cancelled one, unless it was asked for in the filters.
  const rows = (list.data?.pages.flatMap((p) => p.items) ?? []).filter((a) => filter !== 'upcoming' || status || statusOf(a) === 'CONFIRMED' || statusOf(a) === 'CANCELLATION_PENDING')
  const filtered = !!(status || type || item)
  return (
    <div className="a-screen">
      <Head lang={lang} back="/admin/business" title={tr(lang, 'appointments')} right={<button type="button" className="a-ic accent" aria-label={tr(lang, 'newAppointment')} onClick={() => setAdding(true)}><Icon n="plus" /></button>} />
      <div className="a-body">
        <div className="flex items-center gap-2">
          <label className="a-search"><Icon n="search" s={20} /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr(lang, 'searchPlaceholder')} aria-label={tr(lang, 'searchPlaceholder')} /></label>
          <button type="button" className={`a-ic ${filtered ? 'accent' : '-me-3'}`} aria-label={tr(lang, 'filters')} aria-haspopup="dialog" onClick={(e) => setFilters(e.currentTarget)}><Icon n="filter" /></button>
        </div>
        <div className="a-chips">
          {(['upcoming', 'today', 'past', 'all'] as const).map((f) => <button key={f} type="button" className={`a-chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => put('show', f)}>{tr(lang, f)}</button>)}
        </div>
        {list.isLoading || (list.isPlaceholderData && rows.length === 0) ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
          : rows.length === 0 && !list.hasNextPage ? <p className="a-mu text-center py-10">{tr(lang, 'noAppointments')}</p> : rows.map((a, i) => (
            <Fragment key={a.id}>
              {/* One heading for each day, then its hours. */}
              {rows[i - 1]?.date.slice(0, 10) !== a.date.slice(0, 10) && <h2 className="a-h2">{dayName(a.date, lang)}</h2>}
              <button type="button" className="a-card flex items-center gap-3" onClick={() => navigate(`/admin/appointments/${a.id}`)}>
                <bdi dir="ltr" className="flex-none min-w-[64px] px-2 py-3 rounded-[14px] text-center text-[17px] leading-tight font-semibold" style={{ background: 'var(--up)', color: 'var(--ac)' }}>{a.startTime}</bdi>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5 text-[17px] font-medium wrap-anywhere">{fullName(a.customer)}{a.recurringSeriesId && <Icon n="repeat" s={15} className="a-ac" />}</span>
                  <span className="block a-mu wrap-anywhere">{itemName(a.item, lang)}</span>
                  <span className="a-state block mt-1.5"><StatusBadge lang={lang} status={statusOf(a)} /></span>
                </span>
                <Icon n="next" s={18} flip className="flex-none opacity-60" />
              </button>
            </Fragment>
          ))}
        {list.hasNextPage && <button type="button" className="a-btn soft" disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</button>}
      </div>
      {adding && <NewAppointmentModal lang={lang} onClose={() => setAdding(false)} />}
      {filters && (
        <Pop wide at={filters} label={tr(lang, 'filters')} onClose={() => setFilters(null)}>
          <Pick label={tr(lang, 'status')} value={status} onPick={(v) => put('status', v)} options={STATUSES.map(([v, k]) => [v, tr(lang, k)])} />
          <Pick label={tr(lang, 'typeL')} value={type} onPick={(v) => put('type', v)} options={TYPES.map(([v, k]) => [v, tr(lang, k)])} />
          <Pick label={tr(lang, 'service')} value={item} onPick={(v) => put('item', v)} options={[['', tr(lang, 'allServices')], ...services.map((s): [string, string] => [s.id, itemName(s, lang)])]} />
          {filtered && <button type="button" className="a-btn link" onClick={() => setParams((p) => { for (const k of ['status', 'type', 'item']) p.delete(k); return p }, { replace: true })}>{tr(lang, 'clearFilters')}</button>}
        </Pop>
      )}
    </div>
  )
}

function Pick({ label, value, options, onPick }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void }) {
  return (
    <div>
      <div className="a-label">{label}</div>
      <div className="a-tags">{options.map(([v, l]) => <button key={v} type="button" className={`a-chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} onClick={() => onPick(v)}>{l}</button>)}</div>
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
      <Ticket date={a.date} time={a.startTime} title={fullName(a.customer)} status={status} off={a.status !== 'CONFIRMED'} lang={lang}
        sub={<>{itemName(a.item, lang)}<span className="block"><bdi dir="ltr">{a.startTime} – {a.endTime}</bdi> · {meta({ durationMinutes: a.item.durationMinutes, price: a.price }, lang)}</span></>} />
      {open && !asked && a.attendanceStatus && <div className="flex items-center gap-2 text-sm"><Icon n={a.attendanceStatus === 'CONFIRMED' ? 'check' : 'wait'} s={17} className="a-ac" />{tr(lang, a.attendanceStatus === 'CONFIRMED' ? 'attendanceConfirmed' : 'attendanceAsked')}</div>}
      {a.recurringSeriesId && <div className="flex items-center gap-2 text-sm"><Icon n="repeat" s={17} className="a-ac" />{tr(lang, 'partOfSeries')}</div>}
      <div className="a-rows">
        {open && !asked && <Row icon="cal" title={tr(lang, 'rescheduleAppointment')} onClick={() => setSheet('move')} />}
        <Row icon="chat" title={tr(lang, 'message')} onClick={() => void message.open()} />
        <a href={`tel:${a.customer.phone}`} className="a-row"><Icon n="phone" className="a-ac" /><span className="flex-1">{tr(lang, 'call')}</span><bdi dir="ltr" className="a-mu">{a.customer.phone}</bdi></a>
      </div>
      {a.notes && <div className="a-card"><span className="a-mu block mb-1">{tr(lang, 'notesLabel')}</span><span className="wrap-anywhere">{a.notes}</span></div>}
      {a.photoUrl && <div className="a-card"><div className="font-semibold mb-3">{tr(lang, 'referencePhoto')}</div><img src={mediaUrl(a.photoUrl)} alt={tr(lang, 'referencePhoto')} className="w-full max-h-[70vh] rounded-[var(--r)] object-contain" /></div>}
      {open && <button type="button" className={`a-btn lg ${asked ? '' : 'danger'}`} onClick={() => setSheet('cancel')}>{tr(lang, asked ? 'decide' : 'cancelAppointment')}</button>}
      {message.sheet}
      {sheet === 'move' && <RescheduleModal lang={lang} appointmentId={a.id} itemId={a.item.id} onClose={() => setSheet(null)} onDone={done} />}
      {sheet === 'cancel' && <CancelOptionsModal lang={lang} appointmentId={a.id} waitlistEnabled={settings?.waitlistEnabled ?? false} pendingCancellation={asked} onClose={() => setSheet(null)} onDone={done} />}
    </div>
  )
}
