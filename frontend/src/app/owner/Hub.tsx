import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { addDays, format } from 'date-fns'
import { useAuth } from '../../lib/auth'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import Icon, { type IconName } from '../icons'
import { tr, type AnyKey } from '../strings'
import { Avatar, Row } from '../ui'
import { shareLink } from '../Pickers'
import { rememberSide, SITE_URL } from '../util'
import { useRange, useSchedule, useServices, useSettings } from './data'

// The public page's address, for sharing. The app itself runs on https://localhost.
export const websiteUrl = (slug: string | undefined) => `${SITE_URL}/${slug ?? ''}`

export default function Hub() {
  const { user, language: lang } = useAuth()
  const navigate = useNavigate()
  const { data: s } = useSettings()
  const { data: services = [], isSuccess: servicesIn } = useServices()
  const { data: schedule } = useSchedule()
  const { data: reviews = [] } = useQuery<{ rating: number }[]>({ queryKey: ['admin-reviews'], queryFn: () => api.get('/admin/reviews').then((r) => r.data) })
  const now = new Date(), start = addDays(now, -now.getDay())
  const { data: week } = useRange(format(start, 'yyyy-MM-dd'), format(addDays(start, 6), 'yyyy-MM-dd'))
  const name = s?.name ?? user?.name ?? ''
  const share = () => shareLink(websiteUrl(user?.slug), name)

  const hasServices = services.some((x) => x.isBookable), hasHours = !!schedule?.workingHours.some((h) => h.isActive)
  const setup = servicesIn && schedule && (!hasServices || !hasHours)
  const tools: { icon: IconName; tile?: string; title: AnyKey; sub: AnyKey; end?: ReactNode; to: string }[] = [
    { icon: 'list', title: 'appointments', sub: 'subAppt', end: week && `${week.length} ${tr(lang, 'nWeek')}`, to: '/admin/appointments' },
    { icon: 'clock', tile: 'var(--t-blue)', title: 'schedule', sub: 'subSched', to: '/admin/schedule' },
    { icon: 'tag', tile: 'var(--t-green)', title: 'services', sub: 'subSvc', end: servicesIn && services.length, to: '/admin/services' },
    ...(s?.instagram === undefined ? [] : [{ icon: 'cam', tile: 'var(--t-pink)', title: 'myPage', sub: 'subPage', to: '/admin/posts' } as const]),
    { icon: 'repeat', tile: 'var(--t-pink)', title: 'calLegendRecurring', sub: 'subRec', to: '/admin/recurring' },
    { icon: 'star', tile: 'var(--t-gold)', title: 'reviews', sub: 'subRev', end: reviews.length > 0 && (reviews.reduce((n, r) => n + r.rating, 0) / reviews.length).toFixed(1), to: '/admin/reviews' },
    { icon: 'gear', title: 'settings', sub: 'subSet', to: '/admin/settings' },
  ]
  return (
    <div className="a-screen tabbed">
      <div className="a-top">
        <div className="flex flex-col items-center text-center pt-3">
          <span className="a-ring"><Avatar name={name} url={s?.logo} s={92} /></span>
          <h1 className="m-0 mt-3 text-[25px] leading-tight font-bold wrap-anywhere">{name}</h1>
          {s?.city && <span className="a-mu mt-1">{s.city}</span>}
        </div>
      </div>
      <div className="a-body">
        <div className="a-rows">
          {tools.map((x) => <Row key={x.to} icon={x.icon} tile={x.tile} title={tr(lang, x.title)} sub={tr(lang, x.sub)} end={x.end ? <span className="a-mu flex-none">{x.end}</span> : undefined} onClick={() => navigate(x.to)} />)}
        </div>
        {setup && (
          <div className="a-card">
            <div className="flex justify-between mb-2"><b className="font-semibold">{tr(lang, 'finishSetup')}</b><span className="a-mu">{Number(hasServices) + Number(hasHours)} {tr(lang, 'ofW')} 2</span></div>
            {([[hasServices, 'st1', '/admin/services'], [hasHours, 'st2', '/admin/schedule']] as const).map(([ok, k, to]) => (
              <button key={k} type="button" className="a-row" style={{ padding: '6px 0', background: 'none', boxShadow: 'none' }} onClick={() => navigate(to)}>
                <span className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: ok ? 'var(--okbg)' : 'var(--up)', color: 'var(--ok)' }}>{ok && <Icon n="check" s={16} />}</span><span className="flex-1">{tr(lang, k)}</span><Icon n="next" s={18} flip className="opacity-60" />
              </button>
            ))}
          </div>
        )}
        <div className="a-card">
          <div className="a-mu">{tr(lang, 'bookingUrl')}</div>
          <bdi dir="ltr" className="block text-[17px] font-medium mt-1 mb-3 wrap-anywhere">{websiteUrl(user?.slug)}</bdi>
          <button type="button" className="a-btn w-full" onClick={share}><Icon n="share" s={18} />{tr(lang, 'shareLink')}</button>
        </div>
        <div className="a-rows">
          <Row icon="help" tile="var(--t-blue)" title={tr(lang, 'navSupport')} sub={tr(lang, 'subSup')} onClick={() => navigate('/admin/support')} />
          <Row icon="swap" title={tr(lang, 'toCust')} sub={tr(lang, 'subSwap')} onClick={() => { rememberSide('customer'); navigate('/account/home') }} />
        </div>
      </div>
    </div>
  )
}
