import { useEffect, useMemo, type ComponentType, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useNetworkState } from 'expo-network'
import { Redirect, useIsFocused, usePathname, useRouter, type Href } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, Ellipse, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useQuery } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { B, T } from './kit/box'
import { dirOf, EnvCtx, type Env } from './kit/env'
import Icon, { type IconName } from './kit/icons'
import { useColors, useTheme } from './kit/theme'
import { api } from './lib/api'
import { useAuth } from './lib/auth'
import { customerApi } from './lib/customerApi'
import { useCustomerAuth } from './lib/customerAuth'
import { tr, type AnyKey } from './strings'
import { isRtl, rememberSide, type Side } from './util'

// Soft light behind the cards.
function Glow() {
  const C = useColors()
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100" pointerEvents="none">
      <Defs>{(['g1', 'g2', 'g3'] as const).map((g) => <RadialGradient key={g} id={g} cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor={C[g]} stopOpacity={1} /><Stop offset="1" stopColor={C[g]} stopOpacity={0} /></RadialGradient>)}</Defs>
      <Rect width="100" height="100" fill={C.bg} />
      <Ellipse cx="88" cy="6" rx="60" ry="34" fill="url(#g1)" /><Ellipse cx="4" cy="52" rx="56" ry="34" fill="url(#g2)" /><Ellipse cx="84" cy="88" rx="60" ry="30" fill="url(#g3)" />
    </Svg>
  )
}

// Everything inside keeps this side's language, reading direction and background.
export function Frame({ side, children }: { side: Side; children: ReactNode }) {
  const owner = useAuth().language, customer = useCustomerAuth().language
  const lang = side === 'owner' ? owner : customer, rtl = isRtl(lang)
  const C = useColors(), { theme } = useTheme(), insets = useSafeAreaInsets(), focused = useIsFocused()
  const net = useNetworkState(), online = net.isConnected !== false
  const env = useMemo((): Env => ({ side, lang, rtl, sat: online ? insets.top : 0, sab: insets.bottom, focused, sheet: false }), [side, lang, rtl, online, insets.top, insets.bottom, focused])
  return (
    <EnvCtx.Provider value={env}>
      <View {...dirOf(rtl)} style={{ flex: 1, direction: rtl ? 'rtl' : 'ltr', backgroundColor: C.bg }}>
        <Glow />
        {focused && <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />}
        {!online && <View style={{ backgroundColor: C.accent, paddingTop: 9 + insets.top, paddingBottom: 9, paddingHorizontal: 12 }}><T role="status" c="text-sm font-medium text-center" ink={C.onAccent}>{tr(lang, 'offline')}</T></View>}
        <View style={{ flex: 1, width: '100%', maxWidth: 620, alignSelf: 'center' }}>{children}</View>
      </View>
    </EnvCtx.Provider>
  )
}

// Looking at the page as customers see it is over once an owner's screen or a customer's tab is on the screen.
function useBackToOwnLanguage(focused: boolean, showIn: (l: null) => void) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (focused) showIn(null) }, [focused])
}

// Signed-in screens. Opening one also makes this the side the app starts on next time.
function CustomerOnly({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useCustomerAuth(), path = usePathname(), focused = useIsFocused()
  useEffect(() => { if (isAuthenticated && focused) rememberSide('customer') }, [isAuthenticated, focused])
  if (isAuthenticated) return children
  return focused ? <Redirect href={`/login?next=${encodeURIComponent(path)}` as Href} /> : null
}
function OwnerOnly({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth(), { showIn } = useCustomerAuth(), path = usePathname(), focused = useIsFocused()
  useBackToOwnLanguage(focused, showIn)
  useEffect(() => { if (isAuthenticated && focused) rememberSide('owner') }, [isAuthenticated, focused])
  if (!isAuthenticated) return focused ? <Redirect href={'/admin/login' as Href} /> : null
  if (user?.mustChangePassword && path !== '/admin/set-password') return focused ? <Redirect href={'/admin/set-password' as Href} /> : null
  return children
}

// One route of the app: `page('owner', Hours)`. `open` is for screens anyone may see.
export function page(side: Side, Screen: ComponentType, { open, tabs }: { open?: boolean; tabs?: boolean } = {}) {
  const Guard = side === 'owner' ? OwnerOnly : CustomerOnly
  return function Page() {
    const inside = <Frame side={side}><Screen />{tabs && <TabBar side={side} />}</Frame>
    return open ? inside : <Guard>{inside}</Guard>
  }
}

const TABS: Record<Side, [string, IconName, AnyKey][]> = {
  customer: [['/account/home', 'home', 'tHome'], ['/account/bookings', 'cal', 'tBook'], ['/account/chats', 'chat', 'navChats'], ['/account/notifications', 'bell', 'alerts']],
  owner: [['/admin/dashboard', 'list', 'today'], ['/admin/calendar', 'cal', 'tCal'], ['/admin/chats', 'chat', 'navChats'], ['/admin/notifications', 'bell', 'alerts'], ['/admin/business', 'shop', 'tBiz']],
}

export function TabBar({ side }: { side: Side }) {
  const C = useColors(), insets = useSafeAreaInsets(), path = usePathname(), router = useRouter(), focused = useIsFocused()
  const owner = useAuth().language, { language: customer, showIn } = useCustomerAuth()
  useBackToOwnLanguage(focused, showIn)
  const lang = side === 'owner' ? owner : customer
  const http: AxiosInstance = side === 'owner' ? api : customerApi
  const { data } = useQuery({
    queryKey: ['app-chats', side, 'unread'],
    queryFn: () => http.get<{ count: number; notices?: number }>(side === 'owner' ? '/admin/app-chats/unread-count' : '/customer/chats/unread-count').then((r) => r.data),
    refetchInterval: 15_000,
  })
  const notices = data?.notices ?? 0
  const fresh: Partial<Record<IconName, number>> = { chat: (data?.count ?? 0) - notices, bell: notices }
  return (
    <>
      {/* Rows fade out before they pass under the bar. */}
      <LinearGradient pointerEvents="none" colors={[C.bg0, C.bg]} locations={[0, 0.65]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 92 + insets.bottom }} />
      <View role="tablist" style={{ position: 'absolute', left: 14, right: 14, bottom: Math.max(14, insets.bottom), flexDirection: 'row', gap: 2, padding: 7, borderRadius: 34, backgroundColor: C.surface92, boxShadow: '0px 8px 30px rgba(16,26,38,.22)' }}>
        {TABS[side].map(([to, icon, label]) => {
          const on = path === to, n = fresh[icon] ?? 0
          return (
            <B key={to} role="tab" aria-selected={on} label={n > 0 ? `${tr(lang, label)}, ${n} ${tr(lang, 'unread')}` : tr(lang, label)} onPress={() => { if (!on) router.dismissTo(to as Href) }}
              s={{ flexGrow: 1, flexShrink: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 54, paddingHorizontal: 5, borderRadius: 27, backgroundColor: on ? C.accent : 'transparent' }} ink={on ? C.onAccent : C.muted}>
              <View><Icon n={icon} />
                {n > 0 && <View style={{ position: 'absolute', top: -10, start: 14, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.onAccent : C.red }}><T c="text-[11px] font-semibold" ink={on ? C.accent : C.surface} maxFontSizeMultiplier={1}>{n > 99 ? '99+' : n}</T></View>}
              </View>
              <T c={`text-[12px] truncate ${on ? 'font-semibold' : ''}`} maxFontSizeMultiplier={1.1}>{tr(lang, label)}</T>
            </B>
          )
        })}
      </View>
    </>
  )
}
