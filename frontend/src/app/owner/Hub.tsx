import { useNavigate } from 'react-router-dom'
import { addDays, format } from 'date-fns'
import { useAuth } from '../../lib/auth'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import Icon, { type IconName } from '../icons'
import { tr } from '../strings'
import { Avatar, Cover, Links, Row, toast } from '../ui'
import { rememberSide } from '../util'
import { useBusiness } from '../customer/data'
import { useRange, useSchedule, useServices, useSettings } from './data'

// The public page's address, for sharing. The app itself runs on https://localhost.
export const SITE_URL = 'https://torlink.esayweek.co.il'
export const websiteUrl = (slug: string | undefined) => `${SITE_URL}/${slug ?? ''}`

export async function shareLink(url: string, title: string, lang: string) {
  if (navigator.share) {
    try { await navigator.share({ title, url }) } catch { /* closed the share menu */ }
    return
  }
  try { await navigator.clipboard.writeText(url); toast(tr(lang, 'copied')) } catch { toast(url) }
}

export default function Hub() {
  const { user, language: lang } = useAuth()
  const navigate = useNavigate()
  const { data: s } = useSettings()
  const { data: page } = useBusiness(user?.slug ?? '')
  const { data: services = [], isSuccess: servicesIn } = useServices()
  const { data: schedule } = useSchedule()
  const { data: reviews = [] } = useQuery<{ rating: number }[]>({ queryKey: ['admin-reviews'], queryFn: () => api.get('/admin/reviews').then((r) => r.data) })
  const now = new Date(), start = addDays(now, -now.getDay())
  const { data: week = [] } = useRange(format(start, 'yyyy-MM-dd'), format(addDays(start, 6), 'yyyy-MM-dd'))
  const name = s?.name ?? user?.name ?? ''
  const share = () => void shareLink(websiteUrl(user?.slug), name, lang)

  const hasServices = services.some((x) => x.isBookable), hasHours = !!schedule?.workingHours.some((h) => h.isActive)
  const setup = servicesIn && schedule && (!hasServices || !hasHours)
  const tiles: [IconName, string, string, string][] = [
    ['list', tr(lang, 'appointments'), `${week.length} ${tr(lang, 'nWeek')}`, '/admin/appointments'],
    ['clock', tr(lang, 'schedule'), '', '/admin/schedule'],
    ['cut', tr(lang, 'services'), String(services.length), '/admin/services'],
    ['repeat', tr(lang, 'calLegendRecurring'), '', '/admin/recurring'],
    ['star', tr(lang, 'reviews'), reviews.length ? (reviews.reduce((n, r) => n + r.rating, 0) / reviews.length).toFixed(1) : '', '/admin/reviews'],
    ['gear', tr(lang, 'settings'), '', '/admin/settings'],
  ]
  return (
    <div className="a-screen tabbed">
      <div className="relative">
        <Cover type={page?.businessTypeKey} name={name} h={170} />
        <button type="button" className="a-ic accent absolute end-4" style={{ top: 'calc(16px + var(--sat))' }} aria-label={tr(lang, 'shareLink')} onClick={share}><Icon n="share" /></button>
      </div>
      <div className="a-body relative" style={{ marginTop: -34 }}>
        <div className="a-card flex items-center gap-3.5">
          <Avatar name={name} url={s?.logo} s={56} />
          <div className="min-w-0"><h1 className="m-0 text-[21px] font-bold wrap-anywhere">{name}</h1><div className="a-mu mt-0.5">{s?.city}</div></div>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {tiles.map(([icon, label, sub, to]) => (
            <button key={to} type="button" className="a-card flex flex-col" style={{ padding: 11, minHeight: 104 }} onClick={() => navigate(to)}>
              <Icon n={icon} className="a-ac" />
              <span className="mt-auto text-[13px] font-medium leading-tight w-full">{label}</span>
              {sub && <span className="a-mu text-[13px]">{sub}</span>}
            </button>
          ))}
        </div>
        {setup && (
          <div className="a-card">
            <div className="flex justify-between mb-2"><b className="font-semibold">{tr(lang, 'finishSetup')}</b><span className="a-mu">{Number(hasServices) + Number(hasHours)} {tr(lang, 'ofW')} 2</span></div>
            {([[hasServices, 'st1', '/admin/services'], [hasHours, 'st2', '/admin/schedule']] as const).map(([ok, k, to]) => (
              <button key={k} type="button" className="a-row" style={{ padding: '6px 0' }} onClick={() => navigate(to)}>
                <span className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: ok ? 'var(--okbg)' : 'var(--up)', color: 'var(--ok)' }}>{ok && <Icon n="check" s={16} />}</span><span className="flex-1">{tr(lang, k)}</span><Icon n="next" s={18} flip className="opacity-60" />
              </button>
            ))}
          </div>
        )}
        <div className="a-hero rounded-3xl p-4">
          <Links />
          <div className="relative text-sm" style={{ color: '#c9dedc' }}>{tr(lang, 'bookingUrl')}</div>
          <bdi dir="ltr" className="relative block font-medium my-1 wrap-anywhere">{websiteUrl(user?.slug)}</bdi>
          <button type="button" className="relative a-btn w-full mt-2" onClick={share}>{tr(lang, 'shareLink')}</button>
        </div>
        <div className="a-rows">
          <Row icon="help" title={tr(lang, 'navSupport')} onClick={() => navigate('/admin/support')} />
          <Row icon="swap" title={tr(lang, 'toCust')} onClick={() => { rememberSide('customer'); navigate('/account/home') }} />
        </div>
      </div>
    </div>
  )
}
