import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { call } from '../lib/native'
import { B, Icon, ltr, Sheet, T, toast, useGo } from '../kit/ui'
import type { CustomerSelection } from './CustomerPicker'
import { tr } from '../strings'
import { SITE_URL } from '../util'

export const websiteUrl = (slug = '') => `${SITE_URL}/${slug}`

// Opens the chat with an appointment's customer. Someone who only ever booked by phone or on
// WhatsApp has no app account to write to, so offer a call instead.
export function useMessage(customer: { id: string; phone: string }, lang: string) {
  const go = useGo(), [none, setNone] = useState(false)
  async function open() {
    try {
      const { data } = await api.get<{ accountId: string | null }>(`/admin/app-chats/for-customer/${customer.id}`)
      if (data.accountId) go(`/admin/app-chats/${data.accountId}`)
      else setNone(true)
    } catch { toast(tr(lang, 'loadFail')) }
  }
  const sheet = none && (
    <Sheet title={tr(lang, 'message')} onClose={() => setNone(false)}>
      <T c="a-mu">{tr(lang, 'noAppAcct')}</T>
      <B c="a-btn lg" onPress={() => call(customer.phone)}>{`${tr(lang, 'call')} ${ltr(customer.phone)}`}</B>
      <B c="a-btn lg soft" onPress={() => setNone(false)}>{tr(lang, 'close')}</B>
    </Sheet>
  )
  return { open, sheet }
}
export function MessageBtn({ customer, lang, c }: { customer: { id: string; phone: string }; lang: string; c: string }) {
  const { open, sheet } = useMessage(customer, lang)
  return <><B c={c} onPress={() => void open()}>{tr(lang, 'message')}</B>{sheet}</>
}

// Closes the business to a customer (Services/Blocks on the server), or opens it again. No question first: one tap undoes it.
export function useBlock(lang: string) {
  const queryClient = useQueryClient()
  return async (accountId: string, blocked: boolean) => {
    try {
      await api.post(`/admin/app-chats/${accountId}/block`, { blocked })
      toast(tr(lang, blocked ? 'blockedNow' : 'unblockedNow'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'loadFail')) }
    await Promise.all(['app-chat', 'app-chats', 'owner-customers', 'followers'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
  }
}
export function BlockBtn({ accountId, blocked, lang, c = '' }: { accountId: string; blocked?: boolean; lang: string; c?: string }) {
  const setBlocked = useBlock(lang), [busy, setBusy] = useState(false)
  async function tap() { setBusy(true); await setBlocked(accountId, !blocked); setBusy(false) }
  return <B c={`a-btn ${blocked ? 'soft' : 'danger'} ${c}`} disabled={busy} onPress={() => void tap()}><Icon n={blocked ? 'check' : 'block'} s={18} />{tr(lang, blocked ? 'unblock' : 'block')}</B>
}

// Who a weekly booking is for when it is started from a chat: taken once by the page that opens.
let handed: CustomerSelection | null = null
export const handOver = (who: CustomerSelection) => { handed = who }
export function takeOver() { const who = handed; handed = null; return who }
