import { useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { addDays, format } from 'date-fns'
import { useAuth } from '../../lib/auth'
import { itemName } from '../../lib/i18n'
import { Nothing } from '../customer/parts'
import { typeLabel, useBusiness, useTypes } from '../customer/data'
import { Cover, ServiceRow } from '../customer/Storefront'
import Icon, { type IconName } from '../icons'
import { tr, type AnyKey } from '../strings'
import { Area, Avatar, Field, Loading, Row, Sheet, toast } from '../ui'
import { shareLink } from '../Pickers'
import { dots, rememberSide, SITE_URL } from '../util'
import { useCustomers, useRange, useSchedule, useServices, useSettings, type Settings } from './data'
import { useOwnPosts, Posts } from './Posts'
import { LogoInput, Spot, useLogo, useSaveSettings } from './Settings'

// The public page's address, for sharing. The app itself runs on https://localhost.
export const websiteUrl = (slug: string | undefined) => `${SITE_URL}/${slug ?? ''}`

const TAB = 'ownerPageTab'
const TABS = [['posts', 'grid', 'tabPosts'], ['services', 'tag', 'services'], ['tools', 'gear', 'tabTools']] as const
type Edit = 'about' | 'whats' | 'insta' | 'place'

// The owner's page as customers see it, with everything on it changed by tapping it. The daily
// tools are on its third tab.
export default function Hub() {
  const { user, language: lang } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { data: s } = useSettings()
  const { data: b } = useBusiness(user?.slug ?? '', !!user?.slug)
  const { data: types } = useTypes()
  const { data: posts } = useOwnPosts()
  const { save: saveLogo, busy: logoBusy } = useLogo(lang)
  const [edit, setEdit] = useState<Edit | null>(null)
  const [adding, setAdding] = useState(0)
  const name = s?.name ?? user?.name ?? ''
  const wanted = params.get('tab') ?? localStorage.getItem(TAB)
  const tab = TABS.find(([k]) => k === wanted)?.[0] ?? 'posts'
  const show = (k: string) => { localStorage.setItem(TAB, k); setParams({ tab: k }, { replace: true }) }
  const post = () => { show('posts'); setAdding((n) => n + 1) }
  const placed = !!s && (!!s.city || !!s.addressLine || !!s.mapUrl || s.latitude != null)
  const reach = (icon: IconName, label: string, on: boolean, what: Edit) => (
    <button type="button" className={`a-reach ${on ? '' : 'none'}`} aria-label={`${label}: ${tr(lang, on ? 'edit' : 'addIt')}`} onClick={() => setEdit(what)}>
      <span><Icon n={icon} />{!on && <i><Icon n="plus" s={14} /></i>}</span>{label}
    </button>
  )

  return (
    <div className="a-screen tabbed">
      <header className="a-head">
        <h1>{name}</h1>
        <button type="button" className="a-ic round" aria-label={tr(lang, 'seePage')} onClick={() => navigate(`/${user?.slug ?? ''}`)}><Icon n="eye" /></button>
        <button type="button" className="a-ic round" aria-label={tr(lang, 'settings')} onClick={() => navigate('/admin/settings')}><Icon n="gear" /></button>
      </header>
      <div className="flex flex-col gap-4 px-5">
        <Cover type={b?.businessTypeKey} />
        <div className="flex items-end gap-4 a-over">
          <label className="a-logo" aria-label={tr(lang, 'changeLogo')} style={{ opacity: logoBusy ? 0.5 : 1 }}>
            <span className="a-ring"><Avatar name={name} url={s?.logo} s={84} /></span><i><Icon n="cam" s={16} /></i>
            <LogoInput busy={logoBusy} onPick={(f) => void saveLogo(f)} />
          </label>
          <div className="a-stats">
            <button type="button" onClick={() => show('posts')}><b>{posts?.length ?? '–'}</b>{tr(lang, 'tabPosts')}</button>
            <span><b>{b?.followerCount ?? '–'}</b>{tr(lang, b?.followerCount === 1 ? 'follower1' : 'followersW')}</span>
            <button type="button" onClick={() => navigate('/admin/reviews')}><b><Icon n="star" s={16} className="a-star" />{b?.ratingCount ? b.ratingAverage.toFixed(1) : tr(lang, 'newW')}</b>{tr(lang, 'ratingW')}</button>
          </div>
        </div>
        <div>
          <p className="m-0 font-semibold">{dots(typeLabel(types, b?.businessTypeKey, lang), s?.city)}</p>
          {s && (
            <button type="button" className="a-about" onClick={() => setEdit('about')}>
              <span className={`min-w-0 whitespace-pre-wrap wrap-anywhere ${s.description ? '' : 'a-ac font-semibold'}`} dir={s.description ? 'auto' : undefined}>{s.description || tr(lang, 'addAbout')}</span>
              <Icon n="edit" s={17} /><span className="sr-only">{tr(lang, 'edit')}</span>
            </button>
          )}
        </div>
        <div className="a-acts">
          <button type="button" className="a-btn wide" onClick={post}><Icon n="plus" s={20} />{tr(lang, 'newPost')}</button>
          <button type="button" className="a-btn soft" onClick={() => navigate('/admin/settings/info')}><Icon n="edit" s={18} />{tr(lang, 'editPage')}</button>
          <button type="button" className="a-btn soft" onClick={(e) => shareLink(e.currentTarget, websiteUrl(user?.slug), name)}><Icon n="share" s={18} />{tr(lang, 'sharePage')}</button>
        </div>
        {s && (
          <div className="flex justify-center gap-6">
            {reach('whats', 'WhatsApp', !!s.publicWhatsApp, 'whats')}{reach('insta', 'Instagram', !!s.instagram, 'insta')}{reach('pin', tr(lang, 'locationT'), placed, 'place')}
          </div>
        )}
        {s && tab !== 'tools' && <Guide s={s} placed={placed} posted={posts && posts.length > 0} lang={lang} onEdit={setEdit} onPost={post} onLogo={(f) => void saveLogo(f)} />}
      </div>
      <div className="a-tabs" role="tablist" aria-label={name}>
        {TABS.map(([k, icon, label]) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="tab-body" onClick={() => show(k)}><Icon n={icon} s={21} />{tr(lang, label)}</button>
        ))}
      </div>
      <div className="a-body" role="tabpanel" id="tab-body" aria-labelledby={`tab-${tab}`} style={{ paddingTop: 16 }}>
        {tab === 'posts' && <Posts name={name} logo={s?.logo} lang={lang} adding={adding} />}
        {tab === 'services' && <ServicesTab lang={lang} type={b?.businessTypeKey} />}
        {tab === 'tools' && <Tools lang={lang} />}
      </div>
      {s && edit && <EditSheet key={edit} what={edit} s={s} lang={lang} onClose={() => setEdit(null)} />}
    </div>
  )
}

// One thing of the page, changed on the spot.
function EditSheet({ what, s, lang, onClose }: { what: Edit; s: Settings; lang: string; onClose: () => void }) {
  const save = useSaveSettings()
  const [v, setV] = useState<Partial<Settings>>({})
  const [busy, setBusy] = useState(false)
  const now = { ...s, ...v }
  const title: Record<Edit, string> = { about: tr(lang, 'aboutT'), whats: 'WhatsApp', insta: 'Instagram', place: tr(lang, 'locationT') }
  async function submit() {
    setBusy(true)
    if (await save(v)) { toast(tr(lang, 'savedT')); onClose() } else setBusy(false)
  }
  return (
    <Sheet title={title[what]} onClose={() => { if (!busy) onClose() }}>
      <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {what === 'about' && <Area label={tr(lang, 'description')} autoFocus value={now.description ?? ''} placeholder={tr(lang, 'descriptionPlaceholder')} onChange={(e) => setV({ description: e.target.value })} />}
        {what === 'whats' && <Field label={tr(lang, 'waPublic')} hint={tr(lang, 'waPublicH')} type="tel" dir="ltr" autoFocus value={now.publicWhatsApp ?? ''} onChange={(e) => setV({ publicWhatsApp: e.target.value })} />}
        {what === 'insta' && <Field label={tr(lang, 'instaName')} dir="ltr" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="my.business" value={now.instagram ?? ''} onChange={(e) => setV({ instagram: e.target.value })} />}
        {what === 'place' && (
          <>
            <Field label={tr(lang, 'city')} value={now.city ?? ''} placeholder={tr(lang, 'cityPlaceholder')} onChange={(e) => setV({ ...v, city: e.target.value })} />
            <Field label={tr(lang, 'addressLine')} value={now.addressLine ?? ''} onChange={(e) => setV({ ...v, addressLine: e.target.value })} />
            <Spot set={now.latitude != null} lang={lang} onSet={(at) => setV({ ...v, latitude: at?.lat ?? null, longitude: at?.lng ?? null })} />
          </>
        )}
        <button type="submit" className="a-btn lg" disabled={busy || Object.keys(v).length === 0}>{tr(lang, busy ? 'saving' : 'saveChanges')}</button>
      </form>
    </Sheet>
  )
}

// What a page needs before customers can book from it, one step at a time. Gone once all is there.
function Guide({ s, placed, posted, lang, onEdit, onPost, onLogo }: {
  s: Settings; placed: boolean; posted?: boolean; lang: string; onEdit: (e: Edit) => void; onPost: () => void; onLogo: (f: File) => void
}) {
  const navigate = useNavigate()
  const { data: services } = useServices()
  const { data: schedule } = useSchedule()
  if (!services || !schedule || posted === undefined) return null
  const steps: [boolean, AnyKey, (() => void) | null][] = [
    [services.some((x) => x.isBookable), 'st1', () => navigate('/admin/services')],
    [schedule.workingHours.some((h) => h.isActive), 'st2', () => navigate('/admin/schedule')],
    [!!s.logo, 'gLogo', null],
    [!!s.description, 'addAbout', () => onEdit('about')],
    [placed, 'gPlace', () => onEdit('place')],
    [posted, 'gPost', onPost],
  ]
  const done = steps.filter(([ok]) => ok).length, next = steps.find(([ok]) => !ok)
  if (!next) return null
  const line = <><span className="flex-1 font-semibold">{tr(lang, next[1])}</span><Icon n="next" s={18} flip className="a-ac" /></>
  return (
    <div className="a-card flex flex-col gap-2">
      <div className="flex justify-between a-mu"><span>{tr(lang, 'finishPage')}</span><span>{done} {tr(lang, 'ofW')} {steps.length}</span></div>
      <div className="a-meter" aria-hidden="true"><i style={{ width: `${(done / steps.length) * 100}%` }} /></div>
      {next[2] ? <button type="button" className="flex items-center gap-3 min-h-[44px] text-start" onClick={next[2]}>{line}</button>
        : <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">{line}<LogoInput busy={false} onPick={onLogo} /></label>}
    </div>
  )
}

function ServicesTab({ lang, type }: { lang: string; type?: string | null }) {
  const navigate = useNavigate()
  const { data: services, isLoading } = useServices()
  if (isLoading) return <Loading lang={lang} />
  return (
    <>
      {services?.length === 0 && <Nothing icon="tag" title={tr(lang, 'noServicesYet')} />}
      {services?.map((x, i) => <ServiceRow key={x.id} item={x} type={type} n={i} lang={lang} label={`${tr(lang, 'edit')}: ${itemName(x, lang)}`} onClick={() => navigate(`/admin/services?edit=${x.id}`)} />)}
      <button type="button" className="a-btn soft" onClick={() => navigate('/admin/services?new=1')}><Icon n="plus" s={18} />{tr(lang, 'svcAdd')}</button>
    </>
  )
}

function Tools({ lang }: { lang: string }) {
  const navigate = useNavigate()
  const now = new Date(), start = addDays(now, -now.getDay())
  const { data: customers } = useCustomers()
  const { data: week } = useRange(format(start, 'yyyy-MM-dd'), format(addDays(start, 6), 'yyyy-MM-dd'))
  const tools: { icon: IconName; tile?: string; title: AnyKey; sub: AnyKey; end?: ReactNode; to: string }[] = [
    { icon: 'list', title: 'appointments', sub: 'subAppt', end: week && `${week.length} ${tr(lang, 'nWeek')}`, to: '/admin/appointments' },
    { icon: 'user', tile: 'var(--t-green)', title: 'custs', sub: 'subCust', end: customers?.length, to: '/admin/customers' },
    { icon: 'clock', tile: 'var(--t-blue)', title: 'hoursT', sub: 'subSched', to: '/admin/schedule' },
    { icon: 'repeat', tile: 'var(--t-pink)', title: 'calLegendRecurring', sub: 'subRec', to: '/admin/recurring' },
    { icon: 'star', tile: 'var(--t-gold)', title: 'reviews', sub: 'subRev', to: '/admin/reviews' },
    { icon: 'gear', title: 'settings', sub: 'subSet', to: '/admin/settings' },
    { icon: 'help', tile: 'var(--t-blue)', title: 'navSupport', sub: 'subSup', to: '/admin/support' },
  ]
  return (
    <div className="a-rows">
      {tools.filter((x) => x.to !== '/admin/customers' || customers).map((x) => <Row key={x.to} icon={x.icon} tile={x.tile} title={tr(lang, x.title)} sub={tr(lang, x.sub)} end={x.end ? <span className="a-mu flex-none">{x.end}</span> : undefined} onClick={() => navigate(x.to)} />)}
      <Row icon="swap" title={tr(lang, 'toCust')} sub={tr(lang, 'subSwap')} onClick={() => { rememberSide('customer'); navigate('/account/home') }} />
    </div>
  )
}
