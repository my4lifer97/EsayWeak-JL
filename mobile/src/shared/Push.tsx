import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import { appUrl, declinePush, disablePush, enablePush, noteArrived, Notifications, pushAvailable, useKeepPush, useLook, usePushState } from '../lib/push'
import { B, Icon, Row, T, toast, Toggle, V } from '../kit/ui'
import { goTo } from '../kit/nav'
import { tr } from '../strings'
import type { Side } from '../util'

// Out of date once something happened.
const LIVE = ['appointments', 'my-bookings', 'app-chats', 'app-chat', 'notifications', 'owner-customers', 'book-day']

// Once, over all screens: looks for news on both sides, and opens the screen of a tapped notification.
export function PushWatch() {
  const owner = useAuth(), customer = useCustomerAuth()
  const path = usePathname(), router = useRouter(), client = useQueryClient()
  const refresh = useCallback(() => { for (const key of LIVE) void client.invalidateQueries({ queryKey: [key] }) }, [client])
  const ownerIn = owner.isAuthenticated && !owner.user?.mustChangePassword
  useKeepPush('owner', owner.language, ownerIn)
  useKeepPush('customer', customer.language, customer.isAuthenticated)
  useLook('owner', owner.language, ownerIn, path, refresh)
  useLook('customer', customer.language, customer.isAuthenticated, path, refresh)
  useEffect(() => {
    if (!pushAvailable()) return
    let opened = ''
    const open = (r: Notifications.NotificationResponse) => {
      // The one that started the app may be told twice.
      if (opened === r.notification.request.identifier) return
      opened = r.notification.request.identifier
      const url = appUrl(r.notification.request.content.data)
      if (url) { refresh(); goTo(router, url) }
    }
    const subs = [
      Notifications.addNotificationReceivedListener((n) => {
        const data = n.request.content.data, url = appUrl(data)
        if (data?.own) return
        if (url) noteArrived(url)
        refresh()
      }),
      Notifications.addNotificationResponseReceivedListener(open),
    ]
    // The tap that started the app.
    const first = Notifications.getLastNotificationResponse()
    if (first) { Notifications.clearLastNotificationResponse(); setTimeout(() => open(first), 600) }
    return () => subs.forEach((s) => s.remove())
  }, [router, refresh])
  return null
}

function useSwitch(side: Side, lang: string) {
  const [busy, setBusy] = useState(false)
  async function turn(on: boolean) {
    setBusy(true)
    if (!on) await disablePush(side)
    else {
      const result = await enablePush(side, lang)
      toast(tr(lang, result === 'on' ? 'pushOn' : result === 'open' ? 'pushOpen' : result === 'denied' ? 'pushDenied' : 'pushFailed'))
      // Said no to the phone's question: don't keep offering it.
      if (result === 'denied') declinePush(side)
    }
    setBusy(false)
  }
  return { busy, turn }
}

// The switch in Profile and in the owner's Notifications settings.
export function PushSwitch({ side, lang }: { side: Side; lang: string }) {
  const state = usePushState(side), { busy, turn } = useSwitch(side, lang)
  if (!pushAvailable()) return null
  return (
    <V c="a-rows">
      <Row icon="bell" title={tr(lang, 'pushT')} sub={tr(lang, side === 'owner' ? 'pushO' : 'pushC')}
        end={<Toggle label={tr(lang, 'pushT')} on={state === 'on'} disabled={busy} onChange={(on) => void turn(on)} />} />
    </V>
  )
}

// Offered once, where it is already useful: says what it is for before the phone asks.
export function PushOffer({ side, lang }: { side: Side; lang: string }) {
  const state = usePushState(side), { busy, turn } = useSwitch(side, lang)
  if (!pushAvailable() || state) return null
  return (
    <V c="a-card">
      <V c="flex items-start gap-3"><Icon n="bell" c="a-ac" /><V c="flex-1"><T c="font-medium">{tr(lang, 'pushT')}</T><T c="a-mu mt-0.5">{tr(lang, side === 'owner' ? 'pushO' : 'pushC')}</T></V></V>
      <V c="flex gap-2 mt-3">
        <B c="a-btn flex-1" disabled={busy} onPress={() => void turn(true)}>{tr(lang, 'pushYes')}</B>
        <B c="a-btn soft flex-1" disabled={busy} onPress={() => declinePush(side)}>{tr(lang, 'pushNo')}</B>
      </V>
    </V>
  )
}
