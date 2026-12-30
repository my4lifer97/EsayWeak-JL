import { useState } from 'react'
import { LinearGradient } from 'expo-linear-gradient'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { itemName } from '../lib/i18n'
import { Avatar, B, BackBtn, Body, Count, Head, LangMenu, LangPill, LoadFailed, Loading, ltr, Nothing, Row, Screen, Search, Seg, Sheet, T, ThemeBtn, toast, useAppLang, useBack, useColors, useEnv, useGo, useQ, useStartOver, V, Menu, Pop, type At, Icon } from '../kit/ui'
import Chat, { ChatList, EndTalk, useChatPage } from '../shared/Chat'
import { useDraft } from '../lib/drafts'
import { tr } from '../strings'
import { rememberSide } from '../util'
import { Hours, Place } from './Business'
import { isOpen, useBookings, useBusiness, useChats, useFollowed } from './data'
import { BusinessLines, when } from './parts'
import { meta } from './Storefront'

export function Chats() {
  const { language: lang } = useCustomerAuth()
  const go = useGo()
  const { data = [], isLoading, isError, refetch } = useChats()
  const [q, setQ] = useState(''), [fresh, setFresh] = useState(false)
  const unread = data.filter((c) => c.unread > 0).length
  const rows = data.filter((c) => (!fresh || c.unread > 0) && c.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <Screen tabbed head={<Head lang={lang} big title={tr(lang, 'navChats')} />}>
      <Body>
        {isLoading ? <Loading lang={lang} /> : isError && data.length === 0 ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="chat" title={tr(lang, 'noChats')} sub={tr(lang, 'introC')} action={<B c="a-btn" onPress={() => go('/browse?tab=other')}>{tr(lang, 'findPlace')}</B>} />
          : (
            <>
              <Search value={q} onChange={setQ} label={tr(lang, 'searchBusinessesPlaceholder')} lang={lang} />
              <Seg value={fresh ? 'new' : 'all'} onChange={(k) => setFresh(k === 'new')} items={[['all', tr(lang, 'all')], ['new', <V key="n" c="flex items-center gap-2"><T>{tr(lang, 'unreadF')}</T>{unread > 0 && <Count n={unread} />}</V>]]} />
              <T c="a-mu">{tr(lang, 'introC')}</T>
              {rows.length === 0 ? <Nothing icon="chat" title={tr(lang, 'noneThere')} /> : <ChatList side="customer" rows={rows} lang={lang} onOpen={(c) => go(`/account/chats/${c.id}`)} />}
            </>
          )}
      </Body>
    </Screen>
  )
}

export function Me() {
  const { user, logout } = useCustomerAuth()
  const { lang, setLang } = useAppLang('customer')
  const go = useGo(), over = useStartOver(), C = useColors(), { sat } = useEnv()
  const { data: followed } = useFollowed()
  const back = useBack('/account/home')
  const [at, setAt] = useState<At | null>(null)
  const signOut = () => { rememberSide(null); over('/', logout) }
  return (
    <Screen>
      <LinearGradient colors={[C.g1, C.bg0]} style={{ paddingTop: 14 + sat, paddingHorizontal: 20, paddingBottom: 26, marginBottom: 16, borderBottomLeftRadius: 34, borderBottomRightRadius: 34 }}>
        <V c="flex items-center justify-between"><BackBtn lang={lang} onPress={back} /><V c="flex items-center gap-3"><LangPill value={lang} onChange={setLang} /><ThemeBtn lang={lang} /></V></V>
        <V c="items-center"><V c="a-ring"><Avatar name={user?.name ?? ''} s={92} /></V><T role="heading" c="mt-3 text-[23px] font-bold text-center">{`${user?.name ?? ''} ${user?.familyName ?? ''}`}</T><T c="a-mu text-center">{ltr(user?.phone ?? '')}</T></V>
      </LinearGradient>
      <Body>
        <V c="a-rows">
          <Row icon="cal" title={tr(lang, 'myBookingsTitle')} sub={tr(lang, 'subBook')} onPress={() => go('/account/bookings')} />
          <Row icon="heart" tile={C.pink} title={tr(lang, 'followedBusinesses')} sub={tr(lang, 'subFollow')} end={followed?.length || ''} onPress={() => go('/account/following')} />
        </V>
        <V c="a-rows">
          <Row icon="globe" tile={C.green} title={tr(lang, 'language')} sub={tr(lang, 'subLang')} onPress={setAt} />
          <Row icon="shop" title={tr(lang, 'ownQ')} sub={tr(lang, 'ownSub')} onPress={() => go('/admin/dashboard')} />
          <Row icon="doc" tile={C.blue} title={tr(lang, 'legalTerms')} sub={tr(lang, 'subTerms')} onPress={() => go(`/terms?lang=${lang}`)} />
          <Row icon="lock" tile={C.pink} title={tr(lang, 'legalPrivacy')} sub={tr(lang, 'subPriv')} onPress={() => go(`/privacy?lang=${lang}`)} />
          <Row icon="help" tile={C.gold} title={tr(lang, 'legalAccessibility')} sub={tr(lang, 'subAcc')} onPress={() => go(`/accessibility?lang=${lang}`)} />
          <Row icon="out" tile={C.red} title={tr(lang, 'signOut')} sub={tr(lang, 'subOut')} onPress={signOut} />
          {/* The person asked for no "Delete my account" here (2026-12-30). /account/delete still works; Apple wants a way to it in the app before the App Store. */}
        </V>
      </Body>
      {at && <LangMenu at={at} value={lang} onChange={setLang} onClose={() => setAt(null)} />}
    </Screen>
  )
}

export function Following() {
  const { language: lang } = useCustomerAuth()
  const go = useGo()
  const { data = [], isLoading, isLoadingError, refetch } = useFollowed()
  return (
    <Screen head={<Head lang={lang} back="/account/me" title={tr(lang, 'followedBusinesses')} />}>
      <Body>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : data.length === 0 ? <Nothing icon="heart" title={tr(lang, 'noFollowedYet')} action={<B c="a-btn" onPress={() => go('/browse?tab=other')}>{tr(lang, 'findPlace')}</B>} />
          : <BusinessLines lang={lang} rows={data.map((b) => ({ b: { ...b, isFollowed: true } }))} />}
      </Body>
    </Screen>
  )
}

export function Thread() {
  const slug = useQ().slug ?? ''
  const { user, language: lang } = useCustomerAuth()
  const go = useGo(), { sat } = useEnv()
  const { data: b } = useBusiness(slug)
  const { data: all = [] } = useBookings('all')
  const mine = all.filter((a) => a.businessSlug === slug && isOpen(a)).sort((x, y) => (x.date + x.startTime).localeCompare(y.date + y.startTime))
  const next = mine[0]
  const [ending, setEnding] = useState(false)
  const [menu, setMenu] = useState<{ kind: 'mine' | 'prices' | 'place'; at: At } | null>(null)
  const [draft, setDraft] = useDraft(`${user?.id} ${slug}`)
  const base = `/customer/chats/${slug}`
  const talk = useChatPage(customerApi, 'customer', base).data?.talk
  const close = () => setMenu(null)
  return (
    <V c="flex-1" s={{ paddingTop: sat }}>
      <Head lang={lang} back="/account/chats" title={
        <B c="flex items-center gap-3" onPress={() => go(`/${slug}`)}><Avatar name={b?.name ?? ' '} url={b?.logo} s={44} /><V c="flex-1"><T c="truncate text-[17px] font-semibold">{b?.name}</T><T c="a-mu">{tr(lang, 'owner')}</T></V></B>} />
      <Chat http={customerApi} base={base} files="/customer/chats/attachments" side="customer" name={b?.name ?? ''} lang={lang}
        tools={[
          ...(b?.acceptsBookings !== false ? [{ icon: 'plus', label: 'mBook', onPress: () => go(`/${slug}/book`) } as const] : []),
          { icon: 'cal', label: 'mMine', onPress: (at) => setMenu({ kind: 'mine', at }) },
          { icon: 'list', label: 'mPrices', onPress: (at) => setMenu({ kind: 'prices', at }) },
          { icon: 'pin', label: 'mPlace', onPress: (at) => setMenu({ kind: 'place', at }) },
          ...(talk === 'open' ? [{ icon: 'x', label: 'endTalk', onPress: () => setEnding(true) } as const] : []),
        ]}
        draft={draft} onDraft={setDraft}
        top={next && <Attached date={next.date} time={next.startTime} sub={itemName(next.item, lang)} lang={lang} onPress={() => go(`/account/bookings/${next.id}`)} />} />
      {ending && <EndTalk http={customerApi} base={base} side="customer" lang={lang} onClose={() => setEnding(false)} />}
      {menu?.kind === 'mine' && <Menu at={menu.at} label={tr(lang, 'mMine')} onClose={close} items={mine.length === 0 ? [{ title: tr(lang, 'noneHere') }]
        : mine.map((a) => ({ key: a.id, icon: 'cal', title: when(a.date, a.startTime, lang), sub: itemName(a.item, lang), onClick: () => go(`/account/bookings/${a.id}`) }))} />}
      {menu?.kind === 'prices' && <Menu at={menu.at} label={tr(lang, 'mPrices')} onClose={close} items={(b?.items ?? []).map((s) => ({
        key: s.id, title: itemName(s, lang), sub: meta(s, lang), onClick: s.isBookable && b?.acceptsBookings !== false ? () => go(`/${slug}/book?itemId=${s.id}`) : undefined }))} />}
      {menu?.kind === 'place' && b && <Pop wide at={menu.at} label={tr(lang, 'mPlace')} onClose={close}><Hours b={b} lang={lang} /><Place b={b} lang={lang} /></Pop>}
    </V>
  )
}

export function Attached({ date, time, sub, lang, onPress }: { date: string; time: string; sub: string; lang: string; onPress: () => void }) {
  return (
    <B c="a-ask flex items-center gap-3 mb-1.5" onPress={onPress}>
      <V c="flex-1"><T c="font-semibold">{when(date, time, lang)}</T><T c="a-mu">{sub}</T></V><Icon n="next" s={18} flip c="opacity-60" />
    </B>
  )
}

export function DeleteAccount() {
  const { language: lang, isAuthenticated, logout } = useCustomerAuth()
  const go = useGo(), over = useStartOver()
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false)
  async function remove() {
    setBusy(true)
    try {
      await customerApi.delete('/customer/account')
      rememberSide(null)
      toast(tr(lang, 'deleteAccountDone'))
      over('/', logout)
    } catch (err) { toast(apiError(err) ?? tr(lang, 'deleteAccountFailed')) } finally { setBusy(false) }
  }
  return (
    <Screen head={<Head lang={lang} back="/account/me" title={tr(lang, 'deleteAccountTitle')} />}>
      <Body>
        <V c="a-card gap-3"><T c="leading-normal">{tr(lang, 'deleteAccountWhatGoes')}</T><T c="a-mu">{tr(lang, 'deleteAccountWhatStays')}</T></V>
        {isAuthenticated ? <B c="a-btn danger lg" onPress={() => setAsk(true)}>{tr(lang, 'deleteAccountButton')}</B>
          : <B c="a-btn lg" onPress={() => go('/login?next=/account/delete')}>{tr(lang, 'deleteAccountSignIn')}</B>}
      </Body>
      {ask && (
        <Sheet title={tr(lang, 'deleteAccountConfirm')} onClose={() => setAsk(false)}>
          <B c="a-btn lg stop" disabled={busy} onPress={() => void remove()}>{tr(lang, 'deleteAccountYes')}</B>
          <B c="a-btn lg soft" onPress={() => setAsk(false)}>{tr(lang, 'confirmCancelNo')}</B>
        </Sheet>
      )}
    </Screen>
  )
}
