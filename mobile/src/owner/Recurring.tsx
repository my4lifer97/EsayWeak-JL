import { useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { formatDay } from '../lib/dateLocale'
import { itemName, t, type TKey } from '../lib/i18n'
import { Area, B, Badge, bdi, Body, Err, Head, Icon, LoadFailed, Loading, ltr, Nothing, Screen, Sheet, T, Tick, useConfirmDialog, V } from '../kit/ui'
import { Select, TimeField } from '../kit/pickers'
import { tr } from '../strings'
import { Slots, type Slot } from './BookingSheets'
import CustomerPicker, { type CustomerSelection, type Person } from './CustomerPicker'
import { fullName, useServices, useSettings } from './data'
import { takeOver } from './parts'

type Series = {
  id: string; customer: Person; item: { id: string; nameEn: string; nameAr: string; nameHe: string }; dayOfWeek: number; startTime: string; notes: string | null; isActive: boolean
  startDate: string; endDate: string | null; nextOccurrenceDate: string | null; recentSkips: { date: string; reason: string }[]
}
const DAYS: TKey[] = ['daySun', 'dayMon', 'dayTue', 'dayWed', 'dayThu', 'dayFri', 'daySat']
const weekly = (day: number, time: string, lang: string) => `${t(lang, 'everyWeekAt')} ${t(lang, DAYS[day])} ${t(lang, 'atTime')} ${ltr(time)}`
// The next date on that weekday: where the series starts, and what its free times are asked for.
function nextOn(day: number) { const now = new Date(); return format(addDays(now, (day - now.getDay() + 7) % 7), 'yyyy-MM-dd') }

export default function Recurring() {
  const { language: lang } = useAuth()
  const client = useQueryClient()
  const [ask, dialog] = useConfirmDialog(lang)
  const { data: settings } = useSettings()
  // Opened from a chat: the form starts open on that customer.
  const [from] = useState(takeOver)
  const [adding, setAdding] = useState(!!from), [busy, setBusy] = useState<string | null>(null), [error, setError] = useState('')
  const { data: series = [], isLoading, isLoadingError, refetch } = useQuery<Series[]>({ queryKey: ['recurring-series'], queryFn: () => api.get('/admin/recurring').then((r) => r.data) })
  const again = () => { for (const key of ['recurring-series', 'dashboard', 'appointments']) void client.invalidateQueries({ queryKey: [key] }) }
  async function remove(id: string) {
    let tell = true
    // Only offered when the business has a WhatsApp number to send from.
    const checkbox = settings?.whatsAppNumber ? { label: t(lang, 'notifyCustomerWhatsApp'), onChange: (on: boolean) => { tell = on } } : undefined
    if (!(await ask(t(lang, 'deleteSeriesConfirm'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo'), checkbox }))) return
    setBusy(id); setError('')
    try { await api.delete(`/admin/recurring/${id}?notifyCustomer=${tell}`); again() } catch (err) { setError(apiError(err) ?? t(lang, 'failedDeleteSeries')) } finally { setBusy(null) }
  }
  const add = <B c="a-btn" onPress={() => setAdding(true)}><Icon n="plus" s={18} />{tr(lang, 'recAdd')}</B>
  return (
    <Screen head={<Head lang={lang} back="/admin/business" title={tr(lang, 'calLegendRecurring')} />}>
      <Body>
        <Err>{error}</Err>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : series.length === 0 ? <Nothing icon="repeat" title={t(lang, 'noSeriesYet')} sub={tr(lang, 'recNoneS')} action={add} /> : (
            <>
              {add}
              {series.map((s) => (
                <V key={s.id} c="a-card gap-1">
                  <V c="flex items-center gap-2"><T c="flex-1 text-[16px] font-semibold">{fullName(s.customer)}</T><Badge look={s.isActive ? 'ok' : ''}>{t(lang, s.isActive ? 'activeSeries' : 'pausedSeries')}</Badge></V>
                  <T c="a-mu">{itemName(s.item, lang)} · {ltr(s.customer.phone)}</T>
                  <T c="font-medium">{weekly(s.dayOfWeek, s.startTime, lang)}</T>
                  {s.nextOccurrenceDate && <T c="a-mu">{t(lang, 'nextOccurrence')}: {formatDay(parseISO(s.nextOccurrenceDate), lang, 'short')}</T>}
                  {s.notes && <T auto c="a-mu">{s.notes}</T>}
                  {s.recentSkips.length > 0 && <T c="text-ask text-[14px]">{t(lang, 'missedOccurrence')}: {formatDay(parseISO(s.recentSkips[0].date.slice(0, 10)), lang, 'short')}, {t(lang, 'slotUnavailableReason')}{s.recentSkips.length > 1 && ` ${ltr(`(+${s.recentSkips.length - 1})`)}`}</T>}
                  <V c="flex mt-2"><B c="a-btn soft a-red" label={`${t(lang, 'delete')}: ${bdi(fullName(s.customer))}`} disabled={busy === s.id} onPress={() => void remove(s.id)}>{t(lang, 'delete')}</B></V>
                </V>
              ))}
            </>
          )}
      </Body>
      {adding && <NewSeries lang={lang} from={from} onClose={() => setAdding(false)} onDone={() => { again(); setAdding(false) }} />}
      {dialog}
    </Screen>
  )
}

function NewSeries({ lang, from, onClose, onDone }: { lang: string; from: CustomerSelection | null; onClose: () => void; onDone: () => void }) {
  const { data: settings } = useSettings()
  const { data: all = [] } = useServices()
  const [serviceId, setServiceId] = useState(''), [who, setWho] = useState<CustomerSelection | null>(from), [day, setDay] = useState<number | null>(null), [slot, setSlot] = useState<Slot | null>(null)
  const [custom, setCustom] = useState(false), [time, setTime] = useState(''), [force, setForce] = useState(false)
  const [notes, setNotes] = useState(''), [tell, setTell] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const date = day === null ? '' : nextOn(day)
  const { data: slots = [], isFetching } = useQuery<Slot[]>({
    queryKey: ['admin-availability', date, serviceId, 'recurring'], enabled: !!date && !!serviceId && !custom,
    queryFn: () => api.get(`/admin/appointments/availability?date=${date}&itemId=${serviceId}&recurring=true`).then((r) => r.data.slots),
  })
  const startTime = custom ? time : slot?.start ?? ''
  const can = !!serviceId && !!who && day !== null && !!startTime && (!custom || force)
  async function submit() {
    if (!can || !who || 'waitlistEntryId' in who) return
    setBusy(true); setError('')
    try {
      await api.post('/admin/recurring', {
        ...('customerId' in who ? { customerId: who.customerId } : who),
        itemId: serviceId, dayOfWeek: day, startTime, notes: notes || undefined, startDate: date, force: custom && force, notifyCustomer: !!settings?.whatsAppNumber && tell,
      })
      onDone()
    } catch (err) { setError(apiError(err) ?? t(lang, 'failedCreateSeries')) } finally { setBusy(false) }
  }
  return (
    <Sheet title={tr(lang, 'recAdd')} onClose={onClose} foot={<V c="gap-2"><Err>{error}</Err><B c="a-btn lg" disabled={!can || busy} onPress={() => void submit()}>{t(lang, busy ? 'saving' : 'createAppointment')}</B></V>}>
      <Select label={t(lang, 'service')} value={serviceId} options={all.filter((s) => s.isBookable).map((s) => ({ value: s.id, label: itemName(s, lang) }))} onChange={(v) => { setServiceId(v); setSlot(null) }} />
      <View><T c="a-label">{t(lang, 'customerName')}</T><CustomerPicker lang={lang} value={who} onChange={setWho} /></View>
      <View><T c="a-label">{t(lang, 'dayOfWeekLabel')}</T><V c="a-tags">{DAYS.map((k, i) => <B key={k} c="a-tag" on={day === i} onPress={() => { setDay(i); setSlot(null) }}>{t(lang, k)}</B>)}</V></View>
      {day !== null && !!serviceId && !custom && <View><T c="a-label">{t(lang, 'time')}</T><Slots lang={lang} slots={slots} loading={isFetching} slot={slot} onPick={setSlot} /></View>}
      {day !== null && <B c="a-btn link self-start" onPress={() => { setCustom(!custom); setForce(false); setSlot(null) }}>{t(lang, custom ? 'back' : 'enterCustomTime')}</B>}
      {custom && <><TimeField label={t(lang, 'time')} value={time} onChange={setTime} /><Tick label={t(lang, 'forceBookLabel')} on={force} onChange={setForce} /><T c="a-mu text-[14px]">{t(lang, 'forceBookHint')} {t(lang, 'forceBookRecurringHint')}</T></>}
      {day !== null && !!startTime && <T c="font-medium">{weekly(day, startTime, lang)}</T>}
      <Area label={t(lang, 'notes')} rows={2} value={notes} onChange={setNotes} />
      {settings?.whatsAppNumber && <Tick label={t(lang, 'notifyCustomerWhatsApp')} on={tell} onChange={setTell} />}
    </Sheet>
  )
}
