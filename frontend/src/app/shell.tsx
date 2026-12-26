import { useEffect, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import Icon, { type IconName } from './icons'
import Pickers from './Pickers'
import { useKeepPush } from './push'
import { tr, type AnyKey } from './strings'
import { Head } from './ui'
import { isRtl, rememberSide, type Side } from './util'

// Everything inside keeps the app's width, reading direction and messages.
export function Frame({ side, children }: { side: Side | 'admin'; children?: ReactNode }) {
  const owner = useAuth().language
  const customer = useCustomerAuth().language
  const lang = side === 'admin' ? 'EN' : side === 'owner' ? owner : customer
  const online = useOnline()
  return (
    <div className="a-app" dir={isRtl(lang) ? 'rtl' : 'ltr'} lang={lang.toLowerCase()}>
      {!online && <p role="status" className="a-offline">{tr(lang, 'offline')}</p>}
      {/* The line above already keeps clear of the status bar, so what follows need not. */}
      <div style={online ? undefined : { '--sat': '0px' } as CSSProperties}>{children ?? <Outlet />}</div>
      <Pickers lang={lang} />
    </div>
  )
}

function watchOnline(changed: () => void) {
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  return () => { window.removeEventListener('online', changed); window.removeEventListener('offline', changed) }
}
const useOnline = () => useSyncExternalStore(watchOnline, () => navigator.onLine)

const TABS: Record<Side, [string, IconName, AnyKey][]> = {
  customer: [['/account/home', 'home', 'tHome'], ['/account/bookings', 'cal', 'tBook'], ['/browse', 'shop', 'bizs'], ['/account/chats', 'chat', 'navChats'], ['/account/me', 'user', 'me']],
  owner: [['/admin/dashboard', 'list', 'today'], ['/admin/calendar', 'cal', 'tCal'], ['/admin/chats', 'chat', 'navChats'], ['/admin/business', 'shop', 'tBiz']],
}

export function Tabs({ side }: { side: Side }) {
  const owner = useAuth().language
  const customer = useCustomerAuth().language
  const lang = side === 'owner' ? owner : customer
  useKeepPush(side, lang)
  const http: AxiosInstance = side === 'owner' ? api : customerApi
  const { data: unread = 0 } = useQuery({
    queryKey: ['app-chats', side, 'unread'],
    queryFn: () => http.get<{ count: number }>(side === 'owner' ? '/admin/app-chats/unread-count' : '/customer/chats/unread-count').then((r) => r.data.count),
    refetchInterval: 15_000,
  })
  return (
    <>
      <Outlet />
      <nav className="a-nav">
        {TABS[side].map(([to, icon, label]) => (
          <NavLink key={to} to={to} replace className={({ isActive }) => (isActive ? 'on' : '')}>
            <span><Icon n={icon} />{icon === 'chat' && unread > 0 && <span className="a-count dot" aria-label={`${unread} ${tr(lang, 'unread')}`}>{unread > 99 ? '99+' : unread}</span>}</span>
            <span>{tr(lang, label)}</span>
          </NavLink>
        ))}
      </nav>
    </>
  )
}

// Signed-in screens. Opening one also makes this the side the app starts on next time.
export function CustomerOnly() {
  const { isAuthenticated } = useCustomerAuth()
  const { pathname, search } = useLocation()
  useEffect(() => { if (isAuthenticated) rememberSide('customer') }, [isAuthenticated])
  return isAuthenticated ? <Outlet /> : <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />
}

export function OwnerOnly() {
  const { isAuthenticated, user } = useAuth()
  const { pathname } = useLocation()
  useEffect(() => { if (isAuthenticated) rememberSide('owner') }, [isAuthenticated])
  if (!isAuthenticated) return <Navigate to="/admin/login" replace />
  if (user?.mustChangePassword && pathname !== '/admin/set-password') return <Navigate to="/admin/set-password" replace />
  return <Outlet />
}

// A page shared with the website, under the app's back button.
export function Shared({ side, back }: { side: Side | 'admin'; back: string }) {
  const owner = useAuth().language
  const customer = useCustomerAuth().language
  const lang = side === 'admin' ? 'EN' : side === 'owner' ? owner : customer
  return <div className="a-screen"><Head lang={lang} back={back} /><div className="a-legacy"><Outlet /></div></div>
}

// Every new screen starts at its top; Back keeps the browser's own scroll position.
export function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return null
}
