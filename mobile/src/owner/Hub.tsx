import { useCallback, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { addDays, format } from 'date-fns'
import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import { itemName } from '../lib/i18n'
import { Area, Avatar, B, Body, Form, Head, Icon, Loading, Nothing, Row, Screen, Sheet, T, toast, useColors, useConfirmDialog, useGo, usePut, useQ, V, type At, type IconName } from '../kit/ui'
import { shareLink } from '../kit/pickers'
import { Cover } from '../customer/art'
import { Tabs, useToPosts, type TabItem } from '../customer/Business'
import { typeLabel, useBusiness, useTypes } from '../customer/data'
import { Reach, ServiceRow, Stat } from '../customer/Storefront'
import { useFilePick } from '../shared/files'
import { tr, type AnyKey } from '../strings'
import { dots, rememberSide } from '../util'
import { useCustomers, useRange, useSchedule, useServices, useSettings, type Settings } from './data'
import { InstaField, WhatsField } from './PageLinks'
import { websiteUrl } from './parts'
import PlaceFields from './PlaceFields'
import { Posts, useOwnPosts } from './Posts'
import { useLogo, useSaveSettings } from './saving'

const TAB = 'ownerPageTab'
const TABS: TabItem[] = [['posts', 'grid', 'tabPosts'], ['services', 'tag', 'services'], ['tools', 'gear', 'tabTools']]
type Edit = 'about' | 'whats' | 'insta' | 'place'

// The owner's page as customers see it, with everything on it changed by tapping it. The daily
// tools are on its third tab.
export default function Hub() {
  const { user, language: lang } = useAuth(), { showIn } = useCustomerAuth()
  const go = useGo(), q = useQ(), put = usePut(), C = useColors()
  const { data: s } = useSettings()
  const { data: b } = useBusiness(user?.slug ?? '', !!user?.slug)
  const { data: types } = useTypes()
  const { data: posts } = useOwnPosts()
  const { save: saveLogo, busy: logoBusy } = useLogo(lang)
  const [pickLogo, logoMenu] = useFilePick(lang, (f) => void saveLogo(f))
  const cover = useLogo(lang, 'cover'), coverLabel = tr(lang, s?.coverPhoto ? 'changeCover' : 'addCover')
  const [pickCover, coverMenu] = useFilePick(lang, (f) => void cover.save(f), {
    label: coverLabel, more: s?.coverPhoto ? [{ icon: 'trash', danger: true, title: tr(lang, 'removeCover'), onClick: () => void cover.remove() }] : [],
  })
  const [edit, setEdit] = useState<Edit | null>(null), [adding, setAdding] = useState<At | null>(null)
  const name = s?.name ?? user?.name ?? ''
  const wanted = q.tab ?? localStorage.getItem(TAB)
  const tab = TABS.find(([k]) => k === wanted)?.[0] ?? 'posts'
  const show = (k: string) => { localStorage.setItem(TAB, k); put({ tab: k }) }
  const { box, body, down, low } = useToPosts(show)
  const post = (at: At) => { show('posts'); setAdding(at) }, asked = useCallback(() => setAdding(null), [])
  const placed = !!s && (!!s.city || !!s.addressLine || !!s.mapUrl || s.latitude != null)
  const reach = (icon: IconName, label: string, on: boolean, what: Edit) => (
    <View>
      <Reach icon={icon} label={label} none={!on} onPress={() => setEdit(what)} />
      {!on && <V pointerEvents="none" c="items-center justify-center" ink={C.onAccent} s={{ position: 'absolute', top: 30, end: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: C.accent }}><Icon n="plus" s={14} /></V>}
    </View>
  )
  return (
    <Screen tabbed scroll={box} sticky={[1]} head={<Head lang={lang} title={name} right={<>
      <B c="a-ic round" label={tr(lang, 'seePage')} onPress={() => { showIn(lang); go(`/${user?.slug ?? ''}`) }}><Icon n="eye" /></B>
      <B c="a-ic round" label={tr(lang, 'settings')} onPress={() => go('/admin/settings')}><Icon n="gear" /></B></>} />}>
      <V c="gap-4 px-5">
        {/* No button until the server knows cover photos. */}
        {s?.coverPhoto === undefined ? <Cover type={b?.businessTypeKey} /> : (
          <B label={coverLabel} disabled={cover.busy} s={{ opacity: cover.busy ? 0.5 : 1 }} onPress={pickCover}>
            <Cover type={b?.businessTypeKey} url={s.coverPhoto} />
            <V c="items-center justify-center" ink={C.onAccent} s={{ position: 'absolute', top: 10, end: 10, width: 36, height: 36, borderRadius: 18, backgroundColor: C.accent, borderWidth: 2, borderColor: C.surface }}><Icon n="cam" s={18} /></V>
          </B>
        )}
        <V c="flex items-end gap-4" s={{ marginTop: -58 }}>
          <B label={tr(lang, 'changeLogo')} disabled={logoBusy} s={{ opacity: logoBusy ? 0.5 : 1 }} onPress={pickLogo}>
            <V c="a-ring" s={{ alignSelf: 'flex-end' }}><Avatar name={name} url={s?.logo} s={84} /></V>
            <V c="items-center justify-center" ink={C.onAccent} s={{ position: 'absolute', bottom: 0, end: 0, width: 30, height: 30, borderRadius: 15, backgroundColor: C.accent, borderWidth: 2, borderColor: C.surface }}><Icon n="cam" s={16} /></V>
          </B>
          <V c="flex-1 flex justify-around" s={{ paddingTop: 54, gap: 2 }}>
            <Stat value={posts?.length ?? '–'} label={tr(lang, 'tabPosts')} onPress={down} />
            <Stat value={b?.followerCount ?? '–'} label={tr(lang, b?.followerCount === 1 ? 'follower1' : 'followersW')} onPress={() => go('/admin/followers')} />
            <Stat value={<><Icon n="star" s={16} c="a-star" /><T>{b?.ratingCount ? b.ratingAverage.toFixed(1) : tr(lang, 'newW')}</T></>} label={tr(lang, 'ratingW')} onPress={() => go('/admin/reviews')} />
          </V>
        </V>
        <View>
          <T c="font-semibold">{dots(typeLabel(types, b?.businessTypeKey, lang), s?.city)}</T>
          {s && (
            <B c="flex items-center gap-2 min-h-[44px]" onPress={() => setEdit('about')}>
              <T auto={!!s.description} c={`flex-1 text-[15px] leading-snug ${s.description ? '' : 'a-ac font-semibold'}`}>{s.description || tr(lang, 'addAbout')}</T><Icon n="edit" s={17} c="a-ac" />
            </B>
          )}
        </View>
        <V c="gap-2.5">
          <B c="a-btn lg" onPress={post}><Icon n="plus" s={20} />{tr(lang, 'newPost')}</B>
          <V c="flex gap-2.5">
            <B c="a-btn soft flex-1" onPress={() => go('/admin/settings/info')}><Icon n="edit" s={18} />{tr(lang, 'editPage')}</B>
            <B c="a-btn soft flex-1" onPress={() => shareLink(lang, websiteUrl(user?.slug), name)}><Icon n="share" s={18} />{tr(lang, 'sharePage')}</B>
          </V>
        </V>
        {s && <V c="flex justify-center gap-6">{reach('whats', 'WhatsApp', !!s.publicWhatsApp, 'whats')}{reach('insta', 'Instagram', !!s.instagram, 'insta')}{reach('pin', tr(lang, 'locationT'), placed, 'place')}</V>}
        {s && tab !== 'tools' && <Guide s={s} placed={placed} posted={posts && posts.length > 0} lang={lang} onEdit={setEdit} onPost={post} onLogo={pickLogo} />}
        {logoMenu}{coverMenu}
      </V>
      <View style={{ paddingTop: 12 }}><Tabs items={TABS} now={tab} lang={lang} onPick={show} /></View>
      <View style={low} onLayout={(e) => { body.current = e.nativeEvent.layout.y }}><Body pt={16}>
        {tab === 'posts' && <Posts slug={user?.slug ?? ''} name={name} logo={s?.logo} lang={lang} adding={adding} onAsked={asked} onShared={down} />}
        {tab === 'services' && <ServicesTab lang={lang} type={b?.businessTypeKey} />}
        {tab === 'tools' && <Tools lang={lang} />}
      </Body></View>
      {s && edit && <EditSheet key={edit} what={edit} s={s} lang={lang} onClose={() => setEdit(null)} />}
    </Screen>
  )
}

// One thing of the page, changed on the spot.
function EditSheet({ what, s, lang, onClose }: { what: Edit; s: Settings; lang: string; onClose: () => void }) {
  const save = useSaveSettings()
  const [v, setV] = useState<Partial<Settings>>({}), [busy, setBusy] = useState(false), [looking, setLooking] = useState(false)
  const now = { ...s, ...v }
  const [ask, dialog] = useConfirmDialog(lang)
  const dirty = (Object.keys(v) as (keyof Settings)[]).some((k) => (v[k] ?? '') !== (s[k] ?? ''))
  const still = busy || looking || !dirty
  const title: Record<Edit, string> = { about: tr(lang, 'aboutT'), whats: 'WhatsApp', insta: 'Instagram', place: tr(lang, 'locationT') }
  async function send(changes: Partial<Settings>) {
    setBusy(true)
    if (await save(changes)) { toast(tr(lang, 'savedT')); onClose() } else setBusy(false)
  }
  async function submit() { if (!still) await send(v) }
  // Closing with something typed or deleted used to drop it without a word.
  async function close() {
    if (busy) return
    if (dirty && !(await ask(tr(lang, 'unsavedChangesLeave'), { yesLabel: tr(lang, 'unsavedChangesLeaveYes'), noLabel: tr(lang, 'unsavedChangesStay') }))) return
    onClose()
  }
  return (
    <>
    <Sheet title={title[what]} onClose={() => void close()} foot={<B c="a-btn lg" disabled={still} onPress={() => void submit()}>{tr(lang, busy ? 'saving' : 'saveChanges')}</B>}>
      <Form lang={lang} onSubmit={() => void submit()}>
        {what === 'about' && <Area label={tr(lang, 'description')} autoFocus value={now.description ?? ''} placeholder={tr(lang, 'descriptionPlaceholder')} onChange={(description) => setV({ description })} />}
        {what === 'whats' && <WhatsField lang={lang} autoFocus value={now.publicWhatsApp} onChange={(publicWhatsApp) => setV({ publicWhatsApp })} />}
        {what === 'insta' && <InstaField lang={lang} autoFocus value={now.instagram} onChange={(instagram) => setV({ instagram })} />}
        {what === 'place' && <PlaceFields v={now} lang={lang} onBusy={setLooking} set={(c) => setV((x) => ({ ...x, ...c }))} />}
        {/* Taken off at once, with no need to empty the field and save. */}
        {what === 'whats' && !!s.publicWhatsApp && <B c="a-btn link a-red self-start" disabled={busy} onPress={() => void send({ publicWhatsApp: null })}>{tr(lang, 'waRemove')}</B>}
        {what === 'insta' && !!s.instagram && <B c="a-btn link a-red self-start" disabled={busy} onPress={() => void send({ instagram: null })}>{tr(lang, 'instaRemove')}</B>}
      </Form>
    </Sheet>
    {dialog}
    </>
  )
}

// What a page needs before customers can book from it, one step at a time. Gone once all is there.
function Guide({ s, placed, posted, lang, onEdit, onPost, onLogo }: { s: Settings; placed: boolean; posted?: boolean; lang: string; onEdit: (e: Edit) => void; onPost: (at: At) => void; onLogo: (at: At) => void }) {
  const go = useGo(), C = useColors()
  const { data: services } = useServices()
  const { data: schedule } = useSchedule()
  if (!services || !schedule || posted === undefined) return null
  const steps: [boolean, AnyKey, (at: At) => void][] = [
    [services.some((x) => x.isBookable), 'st1', () => go('/admin/services')],
    [schedule.workingHours.some((h) => h.isActive), 'st2', () => go('/admin/schedule')],
    [!!s.logo, 'gLogo', onLogo],
    [!!s.description, 'addAbout', () => onEdit('about')],
    [placed, 'gPlace', () => onEdit('place')],
    [posted, 'gPost', onPost],
  ]
  const done = steps.filter(([ok]) => ok).length, next = steps.find(([ok]) => !ok)
  if (!next) return null
  return (
    <V c="a-card gap-2">
      <V c="flex justify-between"><T c="a-mu">{tr(lang, 'finishPage')}</T><T c="a-mu">{done} {tr(lang, 'ofW')} {steps.length}</T></V>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: C.up, overflow: 'hidden' }}><View style={{ height: 6, borderRadius: 3, backgroundColor: C.accent, width: `${(done / steps.length) * 100}%` }} /></View>
      <B c="flex items-center gap-3 min-h-[44px]" onPress={next[2]}><T c="flex-1 font-semibold">{tr(lang, next[1])}</T><Icon n="next" s={18} flip c="a-ac" /></B>
    </V>
  )
}

function ServicesTab({ lang, type }: { lang: string; type?: string | null }) {
  const go = useGo()
  const { data: services, isLoading } = useServices()
  if (isLoading) return <Loading lang={lang} />
  return (
    <>
      {services?.length === 0 && <Nothing icon="tag" title={tr(lang, 'noServicesYet')} />}
      {services?.map((x, i) => <ServiceRow key={x.id} item={x} type={type} n={i} lang={lang} label={`${tr(lang, 'edit')}: ${itemName(x, lang)}`} onPress={() => go(`/admin/services?edit=${x.id}`)} />)}
      <B c="a-btn soft" onPress={() => go('/admin/services?new=1')}><Icon n="plus" s={18} />{tr(lang, 'svcAdd')}</B>
    </>
  )
}

function Tools({ lang }: { lang: string }) {
  const go = useGo(), C = useColors()
  const now = new Date(), start = addDays(now, -now.getDay())
  const { data: customers } = useCustomers()
  const { data: week } = useRange(format(start, 'yyyy-MM-dd'), format(addDays(start, 6), 'yyyy-MM-dd'))
  const tools: { icon: IconName; tile?: string; title: AnyKey; sub: AnyKey; end?: ReactNode; to: string }[] = [
    { icon: 'list', title: 'appointments', sub: 'subAppt', end: week && `${week.length} ${tr(lang, 'nWeek')}`, to: '/admin/appointments' },
    { icon: 'user', tile: C.green, title: 'custs', sub: 'subCust', end: customers?.length || undefined, to: '/admin/customers' },
    { icon: 'clock', tile: C.blue, title: 'hoursT', sub: 'subSched', to: '/admin/schedule' },
    { icon: 'repeat', tile: C.pink, title: 'calLegendRecurring', sub: 'subRec', to: '/admin/recurring' },
    { icon: 'star', tile: C.gold, title: 'reviews', sub: 'subRev', to: '/admin/reviews' },
    { icon: 'gear', title: 'settings', sub: 'subSet', to: '/admin/settings' },
    { icon: 'help', tile: C.blue, title: 'navSupport', sub: 'subSup', to: '/admin/support' },
  ]
  return (
    <V c="a-rows">
      {tools.filter((x) => x.to !== '/admin/customers' || customers).map((x) => <Row key={x.to} icon={x.icon} tile={x.tile} title={tr(lang, x.title)} sub={tr(lang, x.sub)} end={x.end} onPress={() => go(x.to)} />)}
      <Row icon="swap" title={tr(lang, 'toCust')} sub={tr(lang, 'subSwap')} onPress={() => { rememberSide('customer'); go('/account/home') }} />
    </V>
  )
}
