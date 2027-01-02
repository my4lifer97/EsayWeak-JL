import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { parseISO } from 'date-fns'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { formatDay } from '../../lib/dateLocale'
import { itemName, t, type TKey } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import AttendanceBadge from './AttendanceBadge'
import CancelOptionsModal from './CancelOptionsModal'
import { MessageButton } from './CustomerActions'
import { fullName, refreshBookings, useOwnerSettings, type Appointment } from './ownerData'
import RescheduleModal from './RescheduleModal'
import { toast } from './toast'

const STATUS_LABEL: Record<string, TKey> = { CONFIRMED: 'statusConfirmed', COMPLETED: 'statusCompleted', CANCELLED: 'statusCancelled' }

// One appointment and everything the owner can do with it. Opened from the calendar, Today, the
// appointments list, a customer's card and a notification (which knows only its id).
export default function AppointmentDetailsModal({ id, initial, lang, decide = false, onClose }: {
  id: string; initial?: Appointment; lang: string
  // Straight to the answer to a customer who asked to cancel.
  decide?: boolean
  onClose: () => void
}) {
  const client = useQueryClient()
  const { data: settings } = useOwnerSettings()
  const { data: a, isError } = useQuery({
    queryKey: ['appointments', 'one', id],
    queryFn: () => api.get<Appointment>(`/admin/appointments/${id}`).then((r) => r.data),
    initialData: initial,
  })
  const [step, setStep] = useState<'cancel' | 'move' | null>(decide ? 'cancel' : null)
  const [busy, setBusy] = useState(false)

  function done() {
    setStep(null)
    onClose()
    void refreshBookings(client)
  }
  async function mark(noShow: boolean) {
    setBusy(true)
    try {
      await api.put(`/admin/appointments/${id}/no-show`, { noShow })
      client.setQueryData<Appointment>(['appointments', 'one', id], (x) => x && { ...x, noShow })
      await refreshBookings(client)
    } catch (err) { toast(apiError(err) ?? t(lang, 'somethingWentWrong'), true) } finally { setBusy(false) }
  }

  const button = 'w-full border border-line text-ink hover:bg-cream disabled:opacity-50 text-sm font-medium py-2 rounded-lg transition-colors text-center block'
  return (
    <div onClick={onClose} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" className="bg-surface rounded-2xl p-6 w-full max-w-sm border border-line max-h-[90vh] overflow-y-auto">
        <div className="relative mb-4">
          <div className="text-center px-11">
            <h2 className="text-ink font-semibold text-lg wrap-anywhere">{a ? fullName(a.customer) : t(lang, isError ? 'apptGone' : 'loading')}</h2>
            {a?.pendingCancellationApproval && (
              <div className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">⚠️ {t(lang, 'cancellationRequestedBadge')}</div>
            )}
            {a?.recurringSeriesId && (
              <div className="text-xs text-cal-rec dark:text-[#f08bb9] mt-0.5">🔁 {t(lang, 'partOfSeries')}</div>
            )}
          </div>
          <button onClick={onClose}
            className="absolute top-1/2 -translate-y-1/2 end-0 w-11 h-11 flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-cream text-2xl leading-none transition-colors"
            aria-label={t(lang, 'close')}>✕</button>
        </div>
        {a && (
          <>
            <div className="space-y-2 text-sm mb-6">
              <Row label={t(lang, 'service')} value={itemName(a.item, lang)} />
              <Row label={t(lang, 'date')} value={formatDay(parseISO(a.date.slice(0, 10)), lang, 'shortYear')} />
              <Row label={t(lang, 'time')} value={`${a.startTime} – ${a.endTime}`} ltr />
              <div className="flex justify-between gap-4">
                <span className="text-muted">{t(lang, 'phone')}</span>
                <a href={`tel:${a.customer.phone}`} className="text-coral-dark hover:text-coral"><bdi dir="ltr">{a.customer.phone}</bdi></a>
              </div>
              {a.notes && <Row label={t(lang, 'notesLabel')} value={a.notes} />}
              {a.ownerNotes && <Row label={t(lang, 'privT')} value={a.ownerNotes} />}
              <Row label={t(lang, 'status')} value={t(lang, a.noShow ? 'noShow' : STATUS_LABEL[a.status] ?? 'statusConfirmed')}
                valueClass={a.noShow ? 'text-red-600 dark:text-red-400' : a.status === 'CONFIRMED' ? 'text-coral-dark' : a.status === 'COMPLETED' ? 'text-green-700 dark:text-green-400' : 'text-muted'} />
              {!a.pendingCancellationApproval && a.attendanceStatus && a.status === 'CONFIRMED' && (
                <div className="flex justify-end"><AttendanceBadge lang={lang} attendanceStatus={a.attendanceStatus} status={a.status} /></div>
              )}
            </div>
            {a.photoUrl && (
              <div className="mb-6">
                <div className="text-muted text-sm mb-2">{t(lang, 'referencePhoto')}</div>
                <a href={mediaUrl(a.photoUrl)} target="_blank" rel="noreferrer">
                  <img src={mediaUrl(a.photoUrl)} alt={t(lang, 'referencePhoto')}
                    className="w-full max-h-64 object-cover rounded-xl border border-line hover:border-coral transition-colors" />
                </a>
              </div>
            )}
            <div className="space-y-2">
              {a.status === 'CONFIRMED' && !a.pendingCancellationApproval && (
                <button onClick={() => setStep('move')} className={button}>{t(lang, 'rescheduleAppointment')}</button>
              )}
              <MessageButton customer={a.customer} lang={lang} className={button} />
              <Link to={`/admin/customers?id=${a.customer.id}`} onClick={onClose} className={button}>👤 {t(lang, 'custT')}</Link>
              {a.status === 'COMPLETED' && a.noShow !== undefined && (
                <div>
                  <button disabled={busy} onClick={() => void mark(!a.noShow)} className={button}>{t(lang, a.noShow ? 'noShowUndo' : 'noShowDo')}</button>
                  <p className="text-muted text-xs text-center mt-1.5">{t(lang, 'noShowS')}</p>
                </div>
              )}
              {a.status === 'CONFIRMED' && (
                <button onClick={() => setStep('cancel')}
                  className={`w-full text-sm font-medium py-2 rounded-lg transition-colors ${
                    a.pendingCancellationApproval ? 'bg-cal-ask hover:bg-cal-ask/80 text-[#172027]' : 'bg-coral hover:bg-coral-dark text-on-coral'
                  }`}>
                  {a.pendingCancellationApproval ? t(lang, 'resolveCancellationRequest') : t(lang, 'cancel')}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Inside this layer, so a click on their own backdrop must not close this one too. */}
      <div onClick={(e) => e.stopPropagation()}>
        {a && step === 'cancel' && a.status === 'CONFIRMED' && (
          <CancelOptionsModal lang={lang} appointmentId={id} waitlistEnabled={settings?.waitlistEnabled ?? false}
            onClose={() => (decide ? onClose() : setStep(null))} onDone={done} />
        )}
        {a && step === 'move' && (
          <RescheduleModal lang={lang} appointmentId={id} itemId={a.item.id} onClose={() => setStep(null)} onDone={done} />
        )}
      </div>
    </div>
  )
}

function Row({ label, value, ltr, valueClass = 'text-ink' }: { label: string; value: string; ltr?: boolean; valueClass?: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted shrink-0">{label}</span>
      <span className={`${valueClass} text-end wrap-anywhere`}><bdi dir={ltr ? 'ltr' : undefined}>{value}</bdi></span>
    </div>
  )
}
