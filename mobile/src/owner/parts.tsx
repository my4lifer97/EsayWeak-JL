import { useState } from 'react'
import { api } from '../lib/api'
import { call } from '../lib/native'
import { B, ltr, Sheet, T, toast, useGo } from '../kit/ui'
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

// Who a weekly booking is for when it is started from a chat: taken once by the page that opens.
let handed: CustomerSelection | null = null
export const handOver = (who: CustomerSelection) => { handed = who }
export function takeOver() { const who = handed; handed = null; return who }
