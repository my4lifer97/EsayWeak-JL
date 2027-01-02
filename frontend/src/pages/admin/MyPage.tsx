import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { toAsciiDigits } from '../../lib/digits'
import { t, type TKey } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { PHOTO_TYPES, smallPhoto } from '../../lib/photo'
import OwnerPosts from '../../components/admin/OwnerPosts'
import { share, siteUrl, useOwnerSchedule, useOwnerServices, useOwnerSettings, useOwnPosts, useSaveSettings, type OwnerSettings } from '../../components/admin/ownerData'
import PlaceFields, { type Place } from '../../components/admin/PlaceFields'
import { toast } from '../../components/admin/toast'
import { Avatar, CARD, INPUT, LINK, Modal, PRIMARY, SECONDARY } from '../../components/admin/ui'
import { useUnsavedChangesGuard } from '../../components/admin/useUnsavedChangesGuard'
import { useConfirmDialog } from '../../components/ConfirmDialog'

type Edit = 'about' | 'whats' | 'insta' | 'place'

// The business page as customers see it in the app, changed one thing at a time.
export default function MyPage() {
  const { user, language: lang } = useAuth()
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const { data: s } = useOwnerSettings()
  const { data: info } = useQuery({
    queryKey: ['business', user?.slug], enabled: !!user?.slug,
    queryFn: () => api.get<{ followerCount?: number; ratingAverage: number; ratingCount: number }>(`/${user!.slug}/info`).then((r) => r.data),
  })
  const { data: posts } = useOwnPosts()
  const [edit, setEdit] = useState<Edit | null>(null)
  const [busy, setBusy] = useState<'logo' | 'cover' | null>(null)
  const logoInput = useRef<HTMLInputElement>(null), coverInput = useRef<HTMLInputElement>(null)
  const [ask, dialog] = useConfirmDialog(lang)
  const name = s?.name ?? user?.name ?? ''

  async function picture(what: 'logo' | 'cover', work: () => Promise<unknown>, said: TKey) {
    setBusy(what)
    try {
      await work()
      await Promise.all(['settings', 'business'].map((key) => client.invalidateQueries({ queryKey: [key] })))
      toast(t(lang, said))
    } catch (err) { toast(apiError(err) ?? t(lang, 'photoUploadError'), true) } finally { setBusy(null) }
  }
  const upload = (what: 'logo' | 'cover', file?: File) => file && void picture(what, async () => {
    const form = new FormData()
    form.append('file', await smallPhoto(file, what === 'logo' ? 800 : 1600))
    await api.post(`/admin/settings/${what}`, form)
  }, 'photoAdded')

  if (!s) return <div className="text-muted">{t(lang, 'loading')}</div>
  const placed = !!s.city || !!s.addressLine || !!s.mapUrl || s.latitude != null
  const rows: [Edit, string, string | null | undefined, string][] = [
    ['about', t(lang, 'aboutT'), s.description, t(lang, 'addAbout')],
    ['place', t(lang, 'locationT'), [s.addressLine, s.city].filter(Boolean).join(', ') || (placed ? t(lang, 'spotSet') : null), t(lang, 'gPlace')],
    ['whats', 'WhatsApp', s.publicWhatsApp, t(lang, 'addIt')],
    ['insta', 'Instagram', s.instagram && `@${s.instagram}`, t(lang, 'addIt')],
  ]
  const count = (value: string | number, label: string, to?: string) => {
    const inside = <><span className="block text-ink text-lg font-semibold">{value}</span><span className="block text-muted text-xs">{label}</span></>
    return to ? <Link to={to} className="text-center rounded-lg px-3 py-1 hover:bg-cream">{inside}</Link> : <div className="text-center px-3 py-1">{inside}</div>
  }
  return (
    <div className="max-w-3xl">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <h1 className="text-2xl font-bold text-ink">{t(lang, 'myPage')}</h1>
        <div className="flex gap-2">
          <a href={`/${user?.slug ?? ''}`} target="_blank" rel="noreferrer" className={SECONDARY}>{t(lang, 'seePage')}</a>
          <button onClick={() => void share(siteUrl(user?.slug), name, lang)} className={PRIMARY}>{t(lang, 'sharePage')}</button>
        </div>
      </div>
      <div className="space-y-6">
        <section className="bg-surface border border-line rounded-2xl overflow-hidden">
          <div className="relative h-40 sm:h-52 bg-coral-tint">
            {s.coverPhoto && <img src={mediaUrl(s.coverPhoto)} alt="" className="w-full h-full object-cover" />}
            {/* Above the row below, which reaches up over the photo and would take the clicks. */}
            <div className="absolute z-10 bottom-3 end-3 flex gap-2">
              <button disabled={!!busy} onClick={() => coverInput.current?.click()} className="bg-surface border border-line text-ink hover:bg-cream disabled:opacity-50 text-sm font-medium px-3 py-1.5 rounded-lg">
                {t(lang, busy === 'cover' ? 'uploading' : s.coverPhoto ? 'changeCover' : 'addCover')}
              </button>
              {s.coverPhoto && !busy && (
                <button aria-label={t(lang, 'removeCover')} title={t(lang, 'removeCover')} className="bg-surface border border-line text-red-600 hover:bg-cream text-sm font-medium px-3 py-1.5 rounded-lg"
                  onClick={async () => { if (await ask(`${t(lang, 'removeCover')}?`, { yesLabel: t(lang, 'removeW'), danger: true })) void picture('cover', () => api.delete('/admin/settings/cover'), 'coverRemoved') }}>✕</button>
              )}
            </div>
            <input ref={coverInput} type="file" accept={PHOTO_TYPES} className="hidden" onChange={(e) => { upload('cover', e.target.files?.[0]); e.target.value = '' }} />
          </div>
          <div className="px-6 pb-6">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2 -mt-10 relative">
              <button disabled={!!busy} onClick={() => logoInput.current?.click()} aria-label={t(lang, 'changeLogo')} title={t(lang, 'changeLogo')}
                className={`relative rounded-full ring-4 ring-surface bg-surface ${busy === 'logo' ? 'opacity-50' : ''}`}>
                <Avatar name={name} url={s.logo} className="w-24 h-24 text-3xl" />
                <span aria-hidden className="absolute bottom-0 end-0 w-8 h-8 rounded-full bg-coral text-on-coral flex items-center justify-center text-sm">📷</span>
              </button>
              <input ref={logoInput} type="file" accept={PHOTO_TYPES} className="hidden" onChange={(e) => { upload('logo', e.target.files?.[0]); e.target.value = '' }} />
              <div className="flex gap-2 ms-auto">
                {count(posts?.length ?? '–', t(lang, 'tabPosts'))}
                {count(info?.followerCount ?? '–', t(lang, info?.followerCount === 1 ? 'follower1' : 'followersW'), '/admin/customers?tab=followers')}
                {count(info?.ratingCount ? `★ ${info.ratingAverage.toFixed(1)}` : t(lang, 'newW'), t(lang, 'ratingW'), '/admin/reviews')}
              </div>
            </div>
            <div className="text-ink text-xl font-bold mt-3 wrap-anywhere"><bdi>{name}</bdi></div>
            <dl className="mt-3 divide-y divide-line">
              {rows.map(([key, label, value, add]) => (
                <div key={key} className="py-3 flex items-start gap-4">
                  <dt className="text-muted text-sm w-24 shrink-0">{label}</dt>
                  <dd className="min-w-0 flex-1 text-ink text-sm whitespace-pre-line wrap-anywhere">{value ? <bdi>{value}</bdi> : <span className="text-muted">–</span>}</dd>
                  <button onClick={() => setEdit(key)} aria-label={`${value ? t(lang, 'edit') : add}: ${label}`} className={`${LINK} shrink-0`}>{value ? t(lang, 'edit') : add}</button>
                </div>
              ))}
            </dl>
          </div>
        </section>
        <Guide s={s} placed={placed} posted={posts && posts.length > 0} lang={lang} onEdit={setEdit} onLogo={() => logoInput.current?.click()} />
        <OwnerPosts lang={lang} opened={params.get('comments')} onOpen={(id) => setParams(id ? { comments: id } : {}, { replace: true })} />
      </div>
      {edit && <EditWindow key={edit} what={edit} s={s} lang={lang} onClose={() => setEdit(null)} />}
      {dialog}
    </div>
  )
}

// What a page needs before customers can book from it. Gone once all is there.
function Guide({ s, placed, posted, lang, onEdit, onLogo }: { s: OwnerSettings; placed: boolean; posted?: boolean; lang: string; onEdit: (e: Edit) => void; onLogo: () => void }) {
  const navigate = useNavigate()
  const { data: services } = useOwnerServices()
  const { data: schedule } = useOwnerSchedule()
  if (!services || !schedule || posted === undefined) return null
  const steps: [boolean, TKey, (() => void) | null][] = [
    [services.some((x) => x.isBookable), 'st1', () => navigate('/admin/services')],
    [schedule.workingHours.some((h) => h.isActive), 'st2', () => navigate('/admin/schedule')],
    [!!s.logo, 'gLogo', onLogo],
    [!!s.description, 'addAbout', () => onEdit('about')],
    [placed, 'gPlace', () => onEdit('place')],
    [posted, 'gPost', null],
  ]
  const done = steps.filter(([ok]) => ok).length
  if (done === steps.length) return null
  return (
    <section className={CARD}>
      <div className="flex justify-between gap-3 mb-3">
        <h2 className="text-ink font-semibold">{t(lang, 'finishPage')}</h2>
        <span className="text-muted text-sm">{done} {t(lang, 'ofW')} {steps.length}</span>
      </div>
      <ul className="space-y-2">
        {steps.filter(([ok]) => !ok).map(([, key, go]) => (
          <li key={key}>
            {go ? <button onClick={go} className="w-full text-start bg-cream hover:bg-coral-tint/40 rounded-lg px-4 py-2.5 text-sm text-ink font-medium">○ {t(lang, key)}</button>
              : <div className="bg-cream rounded-lg px-4 py-2.5 text-sm text-ink font-medium">○ {t(lang, key)}</div>}
          </li>
        ))}
      </ul>
    </section>
  )
}

function whatsOf(text: string) {
  const all = toAsciiDigits(text).replace(/\D/g, '').replace(/^00/, '')
  const full = all.startsWith('0') ? `972${all.slice(1)}` : all
  return full.length >= 11 ? full : null
}
// "@name", "name" or a link to the profile, as the server reads it.
const instaOf = (text: string) => /^(?:(?:https?:\/\/)?(?:www\.)?instagram\.com\/|@)?([a-z0-9._]{1,30})\/?(?:\?.*)?$/i.exec(text.trim())?.[1] ?? null

function EditWindow({ what, s, lang, onClose }: { what: Edit; s: OwnerSettings; lang: string; onClose: () => void }) {
  const save = useSaveSettings(lang)
  const [about, setAbout] = useState(s.description ?? '')
  const [whats, setWhats] = useState(s.publicWhatsApp ?? '')
  const [insta, setInsta] = useState(s.instagram ?? '')
  const was: Place = { city: s.city ?? '', addressLine: s.addressLine ?? '', mapUrl: s.mapUrl ?? '', latitude: s.latitude ?? null, longitude: s.longitude ?? null }
  const [place, setPlace] = useState(was)
  const [busy, setBusy] = useState(false), [looking, setLooking] = useState(false)
  const dirty = what === 'about' ? about !== (s.description ?? '') : what === 'whats' ? whats !== (s.publicWhatsApp ?? '') : what === 'insta' ? insta !== (s.instagram ?? '') : JSON.stringify(place) !== JSON.stringify(was)
  const [ask, dialog] = useConfirmDialog(lang)
  const leaving = useUnsavedChangesGuard(dirty && !busy, lang)
  async function send(changes: Partial<OwnerSettings>) {
    setBusy(true)
    if (await save(changes)) onClose()
    else setBusy(false)
  }
  const now = (): Partial<OwnerSettings> => what === 'about' ? { description: about.trim() } : what === 'whats' ? { publicWhatsApp: whats.trim() || null } : what === 'insta' ? { instagram: insta.trim() || null }
    : { ...place, city: place.city.trim() || null, addressLine: place.addressLine.trim() || null, mapUrl: place.mapUrl || null }
  async function close() {
    if (busy) return
    if (dirty && !(await ask(t(lang, 'unsavedChangesLeave'), { yesLabel: t(lang, 'unsavedChangesLeaveYes'), noLabel: t(lang, 'unsavedChangesStay') }))) return
    onClose()
  }
  const number = whatsOf(whats), user = instaOf(insta)
  const title = { about: t(lang, 'aboutT'), whats: 'WhatsApp', insta: 'Instagram', place: t(lang, 'locationT') }[what]
  const label = 'block text-sm font-medium text-ink mb-1.5'
  return (
    <>
      <Modal title={title} lang={lang} wide onClose={() => void close()}>
        <form onSubmit={(e) => { e.preventDefault(); if (dirty && !busy && !looking) void send(now()) }}>
          {what === 'about' && (
            <>
              <label htmlFor="page-about" className={label}>{t(lang, 'description')}</label>
              <textarea id="page-about" autoFocus dir="auto" rows={5} maxLength={1000} value={about} placeholder={t(lang, 'descriptionPlaceholder')} onChange={(e) => setAbout(e.target.value)} className={`${INPUT} resize-none`} />
            </>
          )}
          {what === 'whats' && (
            <>
              <label htmlFor="page-whats" className={label}>{t(lang, 'waPublic')}</label>
              <input id="page-whats" autoFocus type="tel" dir="ltr" value={whats} placeholder="0501234567" onChange={(e) => setWhats(e.target.value)} className={INPUT} />
              <p className="text-muted text-xs mt-1">{t(lang, 'waPublicH')}</p>
              {number && <a href={`https://wa.me/${number}`} target="_blank" rel="noreferrer" className={`${LINK} inline-block mt-2`}>{t(lang, 'tryIt')} <bdi dir="ltr">+{number}</bdi></a>}
            </>
          )}
          {what === 'insta' && (
            <>
              <label htmlFor="page-insta" className={label}>{t(lang, 'instaName')}</label>
              <input id="page-insta" autoFocus dir="ltr" autoCapitalize="none" spellCheck={false} value={insta} placeholder="my.business" onChange={(e) => setInsta(e.target.value)} className={INPUT} />
              <p className="text-muted text-xs mt-1">{t(lang, 'instaH')}</p>
              {user && <a href={`https://www.instagram.com/${encodeURIComponent(user)}/`} target="_blank" rel="noreferrer" className={`${LINK} inline-block mt-2`}>{t(lang, 'tryIt')} <bdi dir="ltr">@{user}</bdi></a>}
            </>
          )}
          {what === 'place' && <PlaceFields v={place} lang={lang} onBusy={setLooking} set={(c) => setPlace((x) => ({ ...x, ...c }))} />}
          <div className="flex items-center gap-3 mt-5">
            <button disabled={!dirty || busy || looking} className={`${PRIMARY} flex-1 py-2.5`}>{t(lang, busy ? 'saving' : 'saveChanges')}</button>
            {what === 'whats' && s.publicWhatsApp && <button type="button" disabled={busy} onClick={() => void send({ publicWhatsApp: null })} className="text-sm text-red-600 hover:text-red-700">{t(lang, 'waRemove')}</button>}
            {what === 'insta' && s.instagram && <button type="button" disabled={busy} onClick={() => void send({ instagram: null })} className="text-sm text-red-600 hover:text-red-700">{t(lang, 'instaRemove')}</button>}
          </div>
        </form>
      </Modal>
      {dialog}{leaving}
    </>
  )
}
