import { Fragment, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { useAuth } from '../../lib/auth'
import { formatDay } from '../../lib/dateLocale'
import { itemName, t } from '../../lib/i18n'
import { localToday } from '../../lib/localDate'
import AppointmentDetailsModal from '../../components/admin/AppointmentDetailsModal'
import { MessageButton } from '../../components/admin/CustomerActions'
import NewAppointmentModal from '../../components/admin/NewAppointmentModal'
import { dayName, fullName, share, siteUrl, useComing, useOwnerSchedule, useOwnerServices, type Appointment } from '../../components/admin/ownerData'
import { Avatar, CARD, Loaded, PRIMARY, ROW, SECONDARY } from '../../components/admin/ui'

// The phone app's Today: who is waiting for an answer, who comes today and where the clock stands,
// and what comes next when nothing is left today.
export default function TodayPage() {
  const { user, language: lang } = useAuth()
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<{ a: Appointment; decide?: boolean } | null>(null)
  const query = useComing()
  const data = query.data ?? []
  const asks = data.filter((a) => a.pendingCancellationApproval && a.status === 'CONFIRMED')
  const day = localToday()
  const today = data.filter((a) => a.date.slice(0, 10) === day)
  const later = today.some((a) => a.status === 'CONFIRMED') ? [] : data.filter((a) => a.date.slice(0, 10) > day).slice(0, 3)
  const clock = useClock()
  const passed = today.filter((a) => a.startTime <= clock).length

  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t(lang, 'today')}</h1>
          <p className="text-muted text-sm mt-0.5">
            {formatDay(new Date(), lang, 'long')}
            {query.isSuccess && <> · {today.length === 1 ? t(lang, 'oneToday') : `${today.length} ${t(lang, 'apptsToday')}`}</>}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void share(siteUrl(user?.slug), user?.name ?? '', lang)} className={SECONDARY}>{t(lang, 'sharePage')}</button>
          <button onClick={() => setAdding(true)} className={PRIMARY}>{t(lang, 'newAppointment')}</button>
        </div>
      </div>

      <div className="space-y-6">
        <Start lang={lang} />
        <Loaded lang={lang} query={query}>
          {asks.length === 0 ? <p className="text-muted text-sm">✓ {t(lang, 'noAsk')}</p> : (
            <div className="space-y-3">
              {asks.map((a) => (
                <div key={a.id} className="bg-surface border border-amber-400/60 rounded-xl px-5 py-4 flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="text-sm font-medium text-amber-700 dark:text-amber-400">⚠️ {t(lang, 'asksCancel')}</div>
                    <div className="text-ink font-medium wrap-anywhere">{fullName(a.customer)}</div>
                    <div className="text-muted text-sm">{dayName(a.date, lang)} <bdi dir="ltr">{a.startTime}</bdi> · {itemName(a.item, lang)}</div>
                  </div>
                  <MessageButton customer={a.customer} lang={lang} className={SECONDARY} />
                  <button onClick={() => setOpen({ a, decide: true })} className={PRIMARY}>{t(lang, 'decide')}</button>
                </div>
              ))}
            </div>
          )}

          <section className={CARD}>
            {today.length === 0 ? <p className="text-muted text-sm">{t(lang, 'freeDay')}</p> : (
              <div className="space-y-2">
                {today.map((a, i) => (
                  <Fragment key={a.id}>
                    {i === passed && <Now lang={lang} clock={clock} />}
                    <TodayRow a={a} lang={lang} onOpen={() => setOpen({ a })} />
                  </Fragment>
                ))}
                {passed === today.length && <Now lang={lang} clock={clock} />}
              </div>
            )}
          </section>

          {later.length > 0 && (
            <section>
              <h2 className="text-ink font-semibold text-lg mb-3">{t(lang, 'upcoming')}</h2>
              <div className="space-y-2">
                {later.map((a) => (
                  <button key={a.id} onClick={() => setOpen({ a })} className={`${ROW} hover:bg-cream transition-colors`}>
                    <Avatar name={fullName(a.customer)} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-ink font-medium truncate">{fullName(a.customer)}</span>
                      <span className="block text-muted text-sm truncate">{itemName(a.item, lang)}</span>
                    </span>
                    <span className="text-sm text-ink text-end">{dayName(a.date, lang)} <bdi dir="ltr">{a.startTime}</bdi></span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </Loaded>
      </div>

      {adding && <NewAppointmentModal lang={lang} defaultDate={day} onClose={() => setAdding(false)} />}
      {open && <AppointmentDetailsModal key={open.a.id} id={open.a.id} initial={open.a} decide={open.decide} lang={lang} onClose={() => setOpen(null)} />}
    </div>
  )
}

function useClock() {
  const [clock, setClock] = useState(() => format(new Date(), 'HH:mm'))
  useEffect(() => {
    const timer = setInterval(() => setClock(format(new Date(), 'HH:mm')), 20_000)
    return () => clearInterval(timer)
  }, [])
  return clock
}

// Without services and hours nobody can book, so a new owner is led there first.
function Start({ lang }: { lang: string }) {
  const navigate = useNavigate()
  const { data: services } = useOwnerServices()
  const { data: schedule } = useOwnerSchedule()
  if (!services || !schedule) return null
  const steps = [
    [services.some((s) => s.isBookable), 'st1', '/admin/services'],
    [schedule.workingHours.some((h) => h.isActive), 'st2', '/admin/schedule'],
  ] as const
  if (steps.every(([done]) => done)) return null
  return (
    <section>
      <h2 className="text-ink font-semibold text-lg mb-3">{t(lang, 'startHere')}</h2>
      <div className="space-y-2">
        {steps.map(([done, key, to]) => (
          <button key={to} onClick={() => navigate(to)} className={`${ROW} hover:bg-cream transition-colors`}>
            <span aria-hidden className={done ? 'text-green-700 dark:text-green-400' : 'text-coral-dark'}>{done ? '✓' : '○'}</span>
            <span className="text-ink text-sm font-medium">{t(lang, key)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function TodayRow({ a, lang, onOpen }: { a: Appointment; lang: string; onOpen: () => void }) {
  const over = a.status === 'COMPLETED'
  const note = a.noShow ? t(lang, 'noShow') : over ? t(lang, 'statusCompleted') : a.pendingCancellationApproval ? t(lang, 'asksCancel')
    : a.attendanceStatus ? t(lang, a.attendanceStatus === 'CONFIRMED' ? 'attendanceConfirmed' : 'attendanceAsked') : ''
  const color = a.noShow ? 'text-red-600 dark:text-red-400' : over ? 'text-green-700 dark:text-green-400'
    : a.pendingCancellationApproval ? 'text-amber-700 dark:text-amber-400' : a.attendanceStatus === 'CONFIRMED' ? 'text-green-700 dark:text-green-400' : 'text-muted'
  return (
    <button onClick={onOpen} className={`w-full text-start flex items-center gap-4 bg-cream hover:bg-coral-tint/40 rounded-lg px-4 py-2.5 transition-colors ${over ? 'opacity-70' : ''}`}>
      <bdi dir="ltr" className={`text-sm font-semibold ${over ? 'text-muted' : 'text-coral-dark'}`}>{a.startTime}</bdi>
      <span className="min-w-0 flex-1">
        <span className="block text-ink text-sm font-medium truncate">{a.recurringSeriesId && <span title={t(lang, 'partOfSeries')}>🔁 </span>}{fullName(a.customer)}</span>
        <span className="block text-muted text-xs truncate">{itemName(a.item, lang)}</span>
      </span>
      {note && <span className={`shrink-0 text-xs font-medium ${color}`}>{note}</span>}
    </button>
  )
}

// Where the clock stands among today's appointments.
function Now({ lang, clock }: { lang: string; clock: string }) {
  return (
    <div className="flex items-center gap-2 text-xs px-1">
      <span aria-hidden className="w-2.5 h-2.5 rounded-full bg-coral" />
      <span className="font-semibold text-coral-dark">{t(lang, 'now')}</span>
      <bdi dir="ltr" className="text-muted">{clock}</bdi>
      <span aria-hidden className="flex-1 h-px bg-line" />
    </div>
  )
}
