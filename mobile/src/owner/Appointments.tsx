import { Fragment, useEffect, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { itemName } from '../lib/i18n'
import { call } from '../lib/native'
import { B, Body, Chips, H2, Head, Icon, LoadFailed, Loading, ltr, Photo, Pop, Quiet, Row, Screen, Search, StatusBadge, T, toast, useGo, usePut, useQ, V, type At } from '../kit/ui'
import { Ticket } from '../customer/parts'
import { meta } from '../customer/Storefront'
import { tr } from '../strings'
import { dayName } from '../util'
import { CancelOptions, NewAppointment, Reschedule } from './BookingSheets'
import { fullName, statusOf, useServices, useSettings, type OwnerAppt } from './data'
import { useMessage } from './parts'

const PAGE = 50
const STATUSES = [['', 'allStatuses'], ['CONFIRMED', 'statusConfirmed'], ['COMPLETED', 'statusCompleted'], ['CANCELLED', 'statusCancelled']] as const
const TYPES = [['', 'allTypes'], ['recurring', 'recurringOnly'], ['onetime', 'oneTimeOnly']] as const

export function Appointments() {
  const { language: lang } = useAuth()
  const go = useGo(), q = useQ(), put = usePut()
  const filter = q.show ?? 'upcoming', status = q.status ?? '', type = q.type ?? '', item = q.item ?? ''
  const [text, setText] = useState(q.q ?? ''), [search, setSearch] = useState(text)
  const [adding, setAdding] = useState(false), [filters, setFilters] = useState<At | null>(null)
  const set = (key: string, value: string) => put({ [key]: value || undefined })
  useEffect(() => { const timer = setTimeout(() => setSearch(text.trim()), 300); return () => clearTimeout(timer) }, [text])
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
    <Screen head={<Head lang={lang} back="/admin/business" title={tr(lang, 'appointments')} right={<B c="a-ic accent" label={tr(lang, 'newAppointment')} onPress={() => setAdding(true)}><Icon n="plus" /></B>} />}>
      <Body>
        <V c="flex items-center gap-2">
          <View style={{ flex: 1 }}><Search value={text} onChange={setText} label={tr(lang, 'searchPlaceholder')} lang={lang} /></View>
          <B c={`a-ic ${filtered ? 'accent' : ''}`} label={tr(lang, 'filters')} onPress={setFilters}><Icon n="filter" /></B>
        </V>
        <Chips>{(['upcoming', 'today', 'past', 'all'] as const).map((f) => <B key={f} c="a-chip" on={filter === f} onPress={() => set('show', f)}>{tr(lang, f)}</B>)}</Chips>
        {list.isLoading || (list.isPlaceholderData && rows.length === 0) ? <Loading lang={lang} /> : list.isLoadingError ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} />
          : rows.length === 0 && !list.hasNextPage ? <Quiet>{tr(lang, 'noAppointments')}</Quiet> : rows.map((a, i) => (
            <Fragment key={a.id}>
              {/* One heading for each day, then its hours. */}
              {rows[i - 1]?.date.slice(0, 10) !== a.date.slice(0, 10) && <H2>{dayName(a.date, lang)}</H2>}
              <B c="a-card flex items-center gap-3" onPress={() => go(`/admin/appointments/${a.id}`)}>
                <V c="bg-up a-ac px-2 py-3 rounded-[14px] items-center" s={{ minWidth: 64, flexShrink: 0 }}><T c="text-[17px] leading-tight font-semibold">{ltr(a.startTime)}</T></V>
                <V c="flex-1">
                  <V c="flex items-center gap-1.5"><T c="text-[17px] font-medium" s={{ flexShrink: 1 }}>{fullName(a.customer)}</T>{a.recurringSeriesId && <Icon n="repeat" s={15} c="a-ac" />}</V>
                  <T c="a-mu">{itemName(a.item, lang)}</T>
                  <V c="mt-1.5"><StatusBadge lang={lang} status={statusOf(a)} /></V>
                </V>
                <Icon n="next" s={18} flip c="opacity-60" />
              </B>
            </Fragment>
          ))}
        {list.hasNextPage && <B c="a-btn soft" disabled={list.isFetching} onPress={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</B>}
      </Body>
      {adding && <NewAppointment lang={lang} onClose={() => setAdding(false)} />}
      {filters && (
        <Pop wide at={filters} label={tr(lang, 'filters')} onClose={() => setFilters(null)}>
          <Pick label={tr(lang, 'status')} value={status} onPick={(v) => set('status', v)} options={STATUSES.map(([v, k]) => [v, tr(lang, k)])} />
          <Pick label={tr(lang, 'typeL')} value={type} onPick={(v) => set('type', v)} options={TYPES.map(([v, k]) => [v, tr(lang, k)])} />
          <Pick label={tr(lang, 'service')} value={item} onPick={(v) => set('item', v)} options={[['', tr(lang, 'allServices')], ...services.map((s): [string, string] => [s.id, itemName(s, lang)])]} />
          {filtered && <B c="a-btn link" onPress={() => put({ status: undefined, type: undefined, item: undefined })}>{tr(lang, 'clearFilters')}</B>}
        </Pop>
      )}
    </Screen>
  )
}

function Pick({ label, value, options, onPick }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void }) {
  return <View><T c="a-label">{label}</T><V c="a-tags">{options.map(([v, l]) => <B key={v} c="a-tag" on={value === v} onPress={() => onPick(v)}>{l}</B>)}</V></View>
}

export function Appointment() {
  const id = useQ().id
  const { language: lang } = useAuth()
  const { data: a, isLoading, error, refetch } = useQuery<OwnerAppt>({ queryKey: ['appointments', 'one', id], queryFn: () => api.get(`/admin/appointments/${id}`).then((r) => r.data) })
  const missing = (error as { response?: { status?: number } } | null)?.response?.status === 404
  return (
    <Screen head={<Head lang={lang} back="/admin/appointments" title={tr(lang, 'calLegendAppointment')} />}>
      {a ? <Detail a={a} lang={lang} /> : isLoading ? <Loading pad lang={lang} /> : missing ? <Quiet>{tr(lang, 'appointmentNotFound')}</Quiet> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}
    </Screen>
  )
}

function Detail({ a, lang }: { a: OwnerAppt; lang: string }) {
  const queryClient = useQueryClient(), { height } = useWindowDimensions()
  const { data: settings } = useSettings()
  const status = statusOf(a), asked = status === 'CANCELLATION_PENDING', open = a.status === 'CONFIRMED', decide = useQ().decide
  const [sheet, setSheet] = useState<'move' | 'cancel' | null>(decide && asked ? 'cancel' : null)
  const message = useMessage(a.customer, lang), go = useGo(), [busy, setBusy] = useState(false)
  async function mark(noShow: boolean) {
    setBusy(true)
    try {
      await api.put(`/admin/appointments/${a.id}/no-show`, { noShow })
      await Promise.all([['appointments'], ['owner-customers'], ['month']].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
      toast(tr(lang, 'savedT'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'failedToSave')) } finally { setBusy(false) }
  }
  function done() { setSheet(null); for (const key of ['appointments', 'notifications']) void queryClient.invalidateQueries({ queryKey: [key] }) }
  return (
    <Body>
      <Ticket date={a.date} time={a.startTime} title={fullName(a.customer)} status={status} off={!open} lang={lang}
        sub={`${itemName(a.item, lang)}\n${ltr(`${a.startTime} – ${a.endTime}`)} · ${meta({ durationMinutes: a.item.durationMinutes, price: a.price }, lang)}`} />
      {open && !asked && a.attendanceStatus && <V c="flex items-center gap-2"><Icon n={a.attendanceStatus === 'CONFIRMED' ? 'check' : 'wait'} s={17} c="a-ac" /><T c="text-sm flex-1">{tr(lang, a.attendanceStatus === 'CONFIRMED' ? 'attendanceConfirmed' : 'attendanceAsked')}</T></V>}
      {a.recurringSeriesId && <V c="flex items-center gap-2"><Icon n="repeat" s={17} c="a-ac" /><T c="text-sm flex-1">{tr(lang, 'partOfSeries')}</T></V>}
      <V c="a-rows">
        {open && !asked && <Row icon="cal" title={tr(lang, 'rescheduleAppointment')} onPress={() => setSheet('move')} />}
        <Row icon="chat" title={tr(lang, 'message')} onPress={() => void message.open()} />
        <Row icon="phone" title={tr(lang, 'call')} end={ltr(a.customer.phone)} onPress={() => call(a.customer.phone)} />
      </V>
      {a.notes && <V c="a-card"><T c="a-mu mb-1">{tr(lang, 'notesLabel')}</T><T auto>{a.notes}</T></V>}
      {!!a.ownerNotes && <B c="a-card" onPress={() => go(`/admin/customers/${a.customer.id}`)}><T c="a-mu mb-1">{tr(lang, 'privT')}</T><T auto>{a.ownerNotes}</T></B>}
      {a.photoUrl && <V c="a-card"><T c="font-semibold mb-3">{tr(lang, 'referencePhoto')}</T><Photo url={a.photoUrl} h={height * 0.5} contain label={tr(lang, 'referencePhoto')} /></V>}
      {open && <B c={`a-btn lg ${asked ? '' : 'danger'}`} onPress={() => setSheet('cancel')}>{tr(lang, asked ? 'decide' : 'cancelAppointment')}</B>}
      {a.status === 'COMPLETED' && a.noShow !== undefined && <V c="gap-2"><B c="a-btn lg soft" disabled={busy} onPress={() => void mark(!a.noShow)}>{tr(lang, a.noShow ? 'noShowUndo' : 'noShowDo')}</B><T c="a-mu text-center">{tr(lang, 'noShowS')}</T></V>}
      {message.sheet}
      {sheet === 'move' && <Reschedule lang={lang} appointmentId={a.id} itemId={a.item.id} onClose={() => setSheet(null)} onDone={done} />}
      {sheet === 'cancel' && <CancelOptions lang={lang} appointmentId={a.id} waitlistEnabled={settings?.waitlistEnabled ?? false} onClose={() => setSheet(null)} onDone={done} />}
    </Body>
  )
}
