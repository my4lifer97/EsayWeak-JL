import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiError } from '../lib/apiError'
import { api } from '../lib/api'
import { itemName, t } from '../lib/i18n'
import { Area, B, bdi, Err, Grid, Icon, ltr, Quiet, Sheet, T, Tick, V } from '../kit/ui'
import { DateField, Select, TimeField } from '../kit/pickers'
import { tr } from '../strings'
import CustomerPicker, { type CustomerSelection, type Person } from './CustomerPicker'
import { fullName, useServices, useSettings, type OwnerAppt } from './data'

export type Slot = { start: string; end: string }

// "HH:mm" plus minutes, as "HH:mm" (past midnight stays above "23:59", so comparisons still work).
function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number), total = h * 60 + m + minutes
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function Slots({ lang, slots, loading, slot, onPick }: { lang: string; slots: Slot[]; loading: boolean; slot: Slot | null; onPick: (s: Slot) => void }) {
  if (loading && !slots.length) return <Quiet c="py-3">{t(lang, 'loadingTimes')}</Quiet>
  if (slots.length === 0) return <Quiet c="py-3">{t(lang, 'noTimes')}</Quiet>
  return <Grid n={4}>{slots.map((s) => <B key={s.start} c="a-slot" on={slot?.start === s.start} onPress={() => onPick(s)}>{ltr(s.start)}</B>)}</Grid>
}

export function NewAppointment({ lang, defaultDate, defaultTime, initialCustomer, onClose }: {
  // defaultTime: tapped on the calendar. initialCustomer: booking from a chat.
  lang: string; defaultDate?: string; defaultTime?: string; initialCustomer?: CustomerSelection; onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [serviceId, setServiceId] = useState('')
  const [customer, setCustomer] = useState<CustomerSelection | null>(initialCustomer ?? null)
  const [date, setDate] = useState(defaultDate ?? ''), [slot, setSlot] = useState<Slot | null>(null)
  const [custom, setCustom] = useState(false), [customTime, setCustomTime] = useState(defaultTime ?? ''), [force, setForce] = useState(false)
  const [notes, setNotes] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const { data: all = [], isSuccess } = useServices()
  const services = all.filter((s) => s.isBookable)
  const { data: slots = [], isFetching } = useQuery<Slot[]>({
    // Not the recurring form's key: that one asks for the 30-minute grid only.
    queryKey: ['admin-availability', date, serviceId, 'one-off'], enabled: !!date && !!serviceId && !custom,
    queryFn: () => api.get(`/admin/appointments/availability?date=${date}&itemId=${serviceId}`).then((r) => r.data.slots),
  })
  // The tapped time is chosen for whichever service is picked, as long as the date is the same. A calendar
  // cell is half an hour, so the first free time inside it counts. If none is free, say so instead.
  const wanted = defaultTime && date === defaultDate && !custom ? defaultTime : null
  const wantedSlot = wanted ? slots.find((s) => s.start >= wanted && s.start < addMinutes(wanted, 30)) : undefined
  useEffect(() => { if (wantedSlot && !isFetching) setSlot((now) => now ?? wantedSlot) }, [wantedSlot, isFetching])

  const startTime = custom ? customTime : slot?.start ?? ''
  const can = !!serviceId && !!customer && !!date && !!startTime && (!custom || force)
  async function submit() {
    if (!can || !customer || 'waitlistEntryId' in customer) return
    setBusy(true); setError('')
    try {
      const who = 'customerId' in customer ? { customerId: customer.customerId } : customer
      await api.post('/admin/appointments', { ...who, itemId: serviceId, date, startTime, notes: notes || undefined, force: custom && force })
      for (const key of ['dashboard', 'appointments', 'owner-customers']) void queryClient.invalidateQueries({ queryKey: [key] })
      onClose()
    } catch (err) { setError(apiError(err) ?? t(lang, 'failedCreateAppointment')) } finally { setBusy(false) }
  }
  return (
    <Sheet title={t(lang, 'newAppointment')} onClose={onClose} foot={<V c="gap-2"><Err>{error}</Err><B c="a-btn lg" disabled={!can || busy} onPress={() => void submit()}>{t(lang, busy ? 'saving' : 'createAppointment')}</B></V>}>
      <Select label={t(lang, 'service')} value={serviceId} options={services.map((s) => ({ value: s.id, label: itemName(s, lang) }))} onChange={(v) => { setServiceId(v); setSlot(null) }} />
      {isSuccess && services.length === 0 && <T c="a-mu">{t(lang, 'noServicesYet')} {t(lang, 'addFirstService')}</T>}
      <View><T c="a-label">{t(lang, 'customerName')}</T><CustomerPicker lang={lang} value={customer} onChange={setCustomer} /></View>
      <DateField label={t(lang, 'date')} value={date} onChange={(v) => { setDate(v); setSlot(null) }} />
      {!!date && !!serviceId && !custom && (
        <View>
          <T c="a-label">{t(lang, 'time')}</T>
          {wanted && !wantedSlot && !isFetching && slots.length > 0 && <T c="text-ask text-sm mb-2">{t(lang, 'pickedTimeUnavailable').replace('{time}', ltr(wanted))}</T>}
          <Slots lang={lang} slots={slots} loading={isFetching} slot={slot} onPick={setSlot} />
        </View>
      )}
      {wanted && !serviceId && <T c="a-mu">{t(lang, 'time')}: {ltr(wanted)}</T>}
      <B c="a-btn link self-start" onPress={() => { setCustom(!custom); setForce(false); setSlot(null) }}>{t(lang, custom ? 'back' : 'enterCustomTime')}</B>
      {custom && <><TimeField label={t(lang, 'time')} value={customTime} onChange={setCustomTime} /><Tick label={t(lang, 'forceBookLabel')} on={force} onChange={setForce} /><T c="a-mu text-[13px]">{t(lang, 'forceBookHint')}</T></>}
      <Area label={t(lang, 'notes')} rows={2} value={notes} onChange={setNotes} />
    </Sheet>
  )
}

export function Reschedule({ lang, appointmentId, itemId, onClose, onDone }: { lang: string; appointmentId: string; itemId: string; onClose: () => void; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [date, setDate] = useState(''), [slot, setSlot] = useState<Slot | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [tell, setTell] = useState(true)
  // Customers are messaged on WhatsApp only when a number is linked.
  const { data: settings } = useSettings()
  const { data: slots = [], isFetching } = useQuery<Slot[]>({
    queryKey: ['admin-availability', date, itemId, appointmentId], enabled: !!date,
    // Excluding the appointment being moved, so it can shift by less than its own length.
    queryFn: () => api.get(`/admin/appointments/availability?date=${date}&itemId=${itemId}&excludeAppointmentId=${appointmentId}`).then((r) => r.data.slots),
  })
  async function submit() {
    if (!slot) return
    setBusy(true); setError('')
    try {
      await api.patch(`/admin/appointments/${appointmentId}/reschedule`, { date, startTime: slot.start, notifyCustomer: tell })
      for (const key of ['dashboard', 'appointments']) void queryClient.invalidateQueries({ queryKey: [key] })
      onDone()
    } catch (err) { setError(apiError(err) ?? t(lang, 'failedReschedule')) } finally { setBusy(false) }
  }
  return (
    <Sheet title={t(lang, 'rescheduleAppointment')} onClose={onClose} foot={<V c="gap-2"><Err>{error}</Err><B c="a-btn lg" disabled={!slot || busy} onPress={() => void submit()}>{t(lang, busy ? 'saving' : 'rescheduleAppointment')}</B></V>}>
      <DateField label={t(lang, 'date')} value={date} onChange={(v) => { setDate(v); setSlot(null) }} />
      {!!date && <View><T c="a-label">{t(lang, 'time')}</T><Slots lang={lang} slots={slots} loading={isFetching} slot={slot} onPick={setSlot} /></View>}
      {settings?.whatsAppNumber && <Tick label={t(lang, 'notifyCustomerWhatsApp')} on={tell} onChange={setTell} />}
    </Sheet>
  )
}

export function CancelOptions({ lang, appointmentId, waitlistEnabled, onClose, onDone }: {
  lang: string; appointmentId: string; waitlistEnabled: boolean; onClose: () => void; onDone: () => void
}) {
  const [more, setMore] = useState(false)
  const [replacing, setReplacing] = useState(false), [who, setWho] = useState<CustomerSelection | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [tell, setTell] = useState(true)
  const { data: waiting = [] } = useQuery<Person[]>({ queryKey: ['appointment-waitlist', appointmentId], queryFn: () => api.get(`/admin/appointments/${appointmentId}/waitlist`).then((r) => r.data) })
  const { data: settings } = useSettings()
  const queryClient = useQueryClient()
  const url = `/admin/appointments/${appointmentId}`
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('')
    try { await action(); onDone() } catch (err) { setError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  const cancel = (notifyWaitlist: boolean) => void run(() => api.patch(url, { status: 'CANCELLED', notifyWaitlist, notifyCustomer: tell }))
  // Closed first and cancelled after, so the time is never open to others in between.
  // The customer gets no message about it, whatever the tick says: the owner asked for that.
  async function freeze() {
    const { data: a } = await api.get<OwnerAppt>(url)
    let block: string | undefined
    try {
      block = (await api.post<{ id: string }>('/admin/schedule/blocked', { date: a.date.slice(0, 10), startTime: a.startTime, endTime: a.endTime, reason: tr(lang, 'frozen') })).data.id
    } catch (err) {
      // 409: this time is closed already, for example by a first try that was cut off.
      if ((err as { response?: { status?: number } }).response?.status !== 409) throw err
    }
    try {
      await api.patch(url, { status: 'CANCELLED', notifyWaitlist: false, notifyCustomer: false })
    } catch (err) {
      // Refused, so still booked: open the time again. Without an answer it may well be cancelled, and stays closed.
      if (block && (err as { response?: unknown }).response) await api.delete(`/admin/schedule/blocked/${block}`).catch(() => {})
      throw err
    } finally { void queryClient.invalidateQueries({ queryKey: ['schedule'] }) }
  }
  function replace() {
    if (!who) return
    const target = 'waitlistEntryId' in who ? { waitlistEntryId: who.waitlistEntryId } : 'customerId' in who ? { customerId: who.customerId } : who
    void run(() => api.patch(`${url}/customer`, { ...target, notifyCustomer: tell }))
  }
  const choice = (title: string, hint: string, onPress: () => void) => (
    <B disabled={busy} c="px-4 py-3 rounded-[18px] bg-up" s={{ opacity: busy ? 0.5 : 1 }} onPress={onPress}><T c="font-semibold">{title}</T><T c="text-sm mt-0.5 text-muted">{hint}</T></B>
  )
  const offer = choice(t(lang, 'offerToWaitlist'), t(lang, 'offerToWaitlistHint'), () => cancel(true))
  return (
    <Sheet title={t(lang, 'cancelOptionsTitle')} onClose={onClose}>
      <Err>{error}</Err>
      {settings?.whatsAppNumber && <Tick label={t(lang, 'notifyCustomerWhatsApp')} on={tell} onChange={setTell} />}
      {!replacing ? (
        <>
          {/* The two used most, and the waitlist's while somebody is on it. The rest opens with a tap. */}
          {choice(t(lang, 'cancelSilently'), tr(lang, 'cancelOnlyH'), () => cancel(false))}
          {choice(tr(lang, 'freezeB'), tr(lang, 'freezeH'), () => void run(freeze))}
          {waitlistEnabled && waiting.length > 0 && offer}
          <B c="a-fold self-start" aria-expanded={more} onPress={() => setMore(!more)}><Icon n="next" s={16} style={{ transform: [{ rotate: more ? '-90deg' : '90deg' }] }} /><T>{tr(lang, 'moreWays')}</T></B>
          {more && waitlistEnabled && waiting.length === 0 && offer}
          {more && choice(t(lang, 'replaceCustomer'), t(lang, 'replaceCustomerHint'), () => setReplacing(true))}
          {(more || waiting.length > 0) && <V c="gap-1.5 pt-2">
            <T c="text-sm font-semibold text-muted">{t(lang, 'currentWaitlistTitle')}{waiting.length > 0 ? ` ${ltr(`(${waiting.length})`)}` : ''}</T>
            {waiting.length === 0 ? <T c="a-mu">{t(lang, 'noOneOnWaitlist')}</T> : waiting.map((w) => <T key={w.id}>{bdi(fullName(w))} · {ltr(w.phone)}</T>)}
          </V>}
        </>
      ) : (
        <>
          <CustomerPicker lang={lang} value={who} onChange={setWho} waitlistEntries={waiting} />
          <V c="flex gap-2 pt-2">
            <B c="a-btn soft flex-1" onPress={() => { setReplacing(false); setError('') }}>{t(lang, 'back')}</B>
            <B c="a-btn flex-1" disabled={!who || busy} onPress={replace}>{t(lang, 'confirmReplaceCustomer')}</B>
          </V>
        </>
      )}
    </Sheet>
  )
}
