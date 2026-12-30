import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useCustomerAuth } from '../lib/customerAuth'
import { localToday } from '../lib/localDate'
import { itemName, t } from '../lib/i18n'
import { legalText, LEGAL_UPDATED, type LegalDoc } from '../lib/legalContent'
import { B, bdi, Body, Err, Grid, H2, Head, LangPill, LoadFailed, Loading, ltr, Nothing, Quiet, Screen, Sheet, T, toast, useConfirmDialog, useGo, usePut, useQ, V } from '../kit/ui'
import { DateField } from '../kit/pickers'
import { Ticket } from './parts'

// Pages a link in a message or in the app leads to; none of them needs a sign-in.

type Detail = {
  id: string; date: string; startTime: string; endTime: string; status: string; notes: string | null
  item: { id: string; nameEn: string; nameAr: string; nameHe: string; isBookable: boolean }; customer: { name: string; phone: string }; business: { name: string; language: string }
}
// One appointment by its private link, in the business's language.
export function AppointmentLink() {
  const { slug = '', id = '', token = '' } = useQ()
  const mine = useCustomerAuth().language, go = useGo()
  const { data: a, isLoading, error: failed, refetch } = useQuery<Detail>({ queryKey: ['appointment', id], queryFn: () => api.get(`/${slug}/appointments/${id}?token=${encodeURIComponent(token)}`).then((r) => r.data) })
  const lang = a?.business.language ?? mine
  const [ask, dialog] = useConfirmDialog(lang)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [moving, setMoving] = useState(false)
  async function cancel() {
    if (!(await ask(t(lang, 'cancelConfirm'), { yesLabel: t(lang, 'confirmCancelYes'), noLabel: t(lang, 'confirmCancelNo'), danger: true }))) return
    setBusy(true); setError('')
    // Read again rather than assume "cancelled": with the owner's approval on, it's only asked for.
    try { await api.delete(`/${slug}/appointments/${id}?token=${encodeURIComponent(token)}`, { headers: { 'X-Lang': lang } }); await refetch() } catch (err) { setError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  const head = <Head lang={lang} back={`/${slug}`} title={a?.business.name ?? t(lang, 'yourAppointment')} />
  if (!a) {
    const gone = !!(failed as { response?: unknown } | null)?.response
    return <Screen head={head}>{isLoading ? <Loading pad lang={lang} /> : gone ? <Nothing icon="cal" title={t(lang, 'appointmentNotFound')} action={<B c="a-btn" onPress={() => go(`/${slug}`)}>{t(lang, 'viewBusinessPage')}</B>} /> : <LoadFailed lang={lang} onRetry={() => void refetch()} />}</Screen>
  }
  const open = a.status === 'CONFIRMED'
  return (
    <Screen head={head}>
      <Body>
        <Ticket date={a.date} time={a.startTime} title={itemName(a.item, lang)} sub={`${ltr(`${a.startTime} – ${a.endTime}`)}\n${bdi(a.customer.name)}`} status={a.status} off={!open} lang={lang} />
        {a.notes && <V c="a-card"><T c="a-mu mb-1">{t(lang, 'notesLabel')}</T><T auto>{a.notes}</T></V>}
        {a.status === 'CANCELLED' && <T c="a-mu text-center">{t(lang, 'appointmentCancelledMsg')}</T>}
        {open && a.item.isBookable && <B c="a-btn lg soft" disabled={busy} onPress={() => setMoving(true)}>{t(lang, 'editAppointment')}</B>}
        {open && <B c="a-btn lg danger" disabled={busy} onPress={() => void cancel()}>{t(lang, 'cancelAppointment')}</B>}
        <Err>{error}</Err>
      </Body>
      {moving && <Move a={a} slug={slug} token={token} lang={lang} onClose={() => setMoving(false)} onDone={() => { setMoving(false); toast(t(lang, 'appointmentRescheduledMsg')); void refetch() }} />}
      {dialog}
    </Screen>
  )
}
function Move({ a, slug, token, lang, onClose, onDone }: { a: Detail; slug: string; token: string; lang: string; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const { data, isFetching, isError, refetch } = useQuery<{ slots: { start: string; end: string }[]; isBlocked?: boolean; blockedReason?: string | null }>({
    queryKey: ['reschedule-slots', a.id, date], enabled: !!date,
    // Without this appointment, so it doesn't block its own neighbouring times.
    queryFn: () => api.get(`/${slug}/availability?date=${date}&itemId=${a.item.id}&excludeAppointmentId=${a.id}&token=${encodeURIComponent(token)}`).then((r) => r.data),
  })
  async function move(startTime: string) {
    setBusy(true); setError('')
    try { await api.patch(`/${slug}/appointments/${a.id}?token=${encodeURIComponent(token)}`, { date, startTime }, { headers: { 'X-Lang': lang } }); onDone() } catch (err) { setError(apiError(err) ?? t(lang, 'noTimes')); setBusy(false) }
  }
  return (
    <Sheet title={t(lang, 'editAppointment')} onClose={() => { if (!busy) onClose() }}>
      <DateField label={t(lang, 'selectNewTime')} min={localToday()} value={date} onChange={(v) => { setDate(v); setError('') }} />
      {!!date && (isFetching ? <Quiet c="py-3">{t(lang, 'loadingTimes')}</Quiet> : isError ? <><Quiet c="py-3">{t(lang, 'timesLoadFailed')}</Quiet><B c="a-btn soft" onPress={() => void refetch()}>{t(lang, 'retry')}</B></>
        : !data?.slots.length ? <Quiet c="py-3">{t(lang, data?.isBlocked ? 'closedByOwner' : 'noTimes')}{data?.isBlocked && data.blockedReason ? `\n${bdi(data.blockedReason)}` : ''}</Quiet>
        : <Grid n={4}>{data.slots.map((s) => <B key={s.start} c="a-slot" disabled={busy} onPress={() => void move(s.start)}>{ltr(s.start)}</B>)}</Grid>)}
      <Err>{error}</Err>
    </Sheet>
  )
}

// The booking link from WhatsApp: signs the customer in and goes on to the booking, service chosen.
export function WhatsAppLink() {
  const { slug = '', token } = useQ(), go = useGo()
  const { loginWithWhatsAppToken, language: lang, setLang } = useCustomerAuth()
  const [error, setError] = useState<null | 'whatsappLinkExpired' | 'whatsappLinkServiceGone'>(null)
  useEffect(() => {
    if (!token) return
    loginWithWhatsAppToken(token)
      .then(({ businessSlug, itemId }) => go(`/${businessSlug}/book?itemId=${itemId}`, true))
      .catch((err: unknown) => {
        // An expired link still knows the language the customer wrote in; otherwise the phone's own.
        const r = (err as { response?: { status?: number; data?: { language?: string } } }).response
        const phone = localStorage.getItem('customerLang') ? undefined : ({ he: 'HE', iw: 'HE', ar: 'AR', en: 'EN' } as Record<string, string>)[Intl.DateTimeFormat().resolvedOptions().locale.slice(0, 2)]
        const to = r?.data?.language ?? phone
        if (to) setLang(to)
        setError(r?.status === 404 ? 'whatsappLinkServiceGone' : 'whatsappLinkExpired')
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])
  const wrong = error ?? (token ? null : 'whatsappLinkExpired')
  return (
    <Screen head={<Head lang={lang} back={`/${slug}`} />}>
      {wrong ? <Nothing icon="chat" title={t(lang, wrong)} action={<V c="gap-2.5"><B c="a-btn" onPress={() => go(`/${slug}`, true)}>{t(lang, 'viewBusinessPage')}</B><B c="a-btn soft" onPress={() => go(`/login?next=${encodeURIComponent(`/${slug}/book`)}`, true)}>{t(lang, 'navLogin')}</B></V>} /> : <Loading pad lang={lang} />}
    </Screen>
  )
}

// Terms, privacy and accessibility. `?lang=` comes from the page that led here; the picker replaces it.
export const legal = (doc: LegalDoc) => function Legal() {
  const { language, setLang } = useCustomerAuth(), q = useQ(), put = usePut()
  const asked = q.lang?.toUpperCase(), lang = asked && ['HE', 'AR', 'EN'].includes(asked) ? asked : language
  const text = legalText(lang, doc)
  return (
    <Screen head={<Head lang={lang} back="/" title={text.title} right={<LangPill value={lang} onChange={(l) => { setLang(l); put({ lang: undefined }) }} />} />}>
      <Body>
        <T c="a-mu">{t(lang, 'legalUpdated')} {ltr(LEGAL_UPDATED)}</T>
        <T c="leading-normal">{text.intro}</T>
        {text.sections.map((s) => <V key={s.h} c="gap-2"><H2>{s.h}</H2>{s.p.map((p, i) => <T key={i} c="text-muted text-[15px] leading-normal">{p}</T>)}</V>)}
      </Body>
    </Screen>
  )
}
