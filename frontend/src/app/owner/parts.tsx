import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { tr } from '../strings'
import { Sheet, toast } from '../ui'

// Opens the chat with an appointment's customer. Someone who only ever booked by phone or on
// WhatsApp has no app account to write to, so offer a call instead.
export function useMessage(customer: { id: string; phone: string }, lang: string) {
  const navigate = useNavigate()
  const [none, setNone] = useState(false)
  async function open() {
    try {
      const { data } = await api.get<{ accountId: string | null }>(`/admin/app-chats/for-customer/${customer.id}`)
      if (data.accountId) navigate(`/admin/app-chats/${data.accountId}`)
      else setNone(true)
    } catch { toast(tr(lang, 'loadFail')) }
  }
  const sheet = none && (
    <Sheet title={tr(lang, 'message')} onClose={() => setNone(false)}>
      <p className="a-mu m-0">{tr(lang, 'noAppAcct')}</p>
      <a className="a-btn lg" href={`tel:${customer.phone}`}>{tr(lang, 'call')} <bdi dir="ltr">{customer.phone}</bdi></a>
      <button type="button" className="a-btn lg soft" onClick={() => setNone(false)}>{tr(lang, 'close')}</button>
    </Sheet>
  )
  return { open, sheet }
}

export function MessageBtn({ customer, lang, className }: { customer: { id: string; phone: string }; lang: string; className: string }) {
  const { open, sheet } = useMessage(customer, lang)
  return <><button type="button" className={className} onClick={() => void open()}>{tr(lang, 'message')}</button>{sheet}</>
}

// Closes the business to a customer (Services/Blocks on the server), or opens it again. No question first: one tap undoes it.
export function useBlock(lang: string) {
  const queryClient = useQueryClient()
  return async (accountId: string, blocked: boolean) => {
    try {
      await api.post(`/admin/app-chats/${accountId}/block`, { blocked })
      toast(tr(lang, blocked ? 'blockedNow' : 'unblockedNow'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'loadFail')) }
    await Promise.all(['app-chat', 'app-chats', 'owner-customers'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
  }
}
