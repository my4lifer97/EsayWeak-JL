import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { t } from '../../lib/i18n'
import { useBlock } from './ownerData'
import { toast } from './toast'
import { Modal, PRIMARY } from './ui'

// Opens the chat with a customer. Someone who only booked by phone or was added by the owner has no
// account to write to, so a call is offered instead.
export function MessageButton({ customer, lang, className }: { customer: { id: string; phone: string }; lang: string; className: string }) {
  const navigate = useNavigate()
  const [none, setNone] = useState(false)
  async function open() {
    try {
      const { data } = await api.get<{ accountId: string | null }>(`/admin/app-chats/for-customer/${customer.id}`)
      if (data.accountId) navigate(`/admin/chats?with=${data.accountId}`)
      else setNone(true)
    } catch { toast(t(lang, 'loadFail'), true) }
  }
  return (
    <>
      <button type="button" onClick={() => void open()} className={className}>💬 {t(lang, 'message')}</button>
      {none && (
        <Modal title={t(lang, 'message')} lang={lang} onClose={() => setNone(false)}>
          <p className="text-muted text-sm mb-4">{t(lang, 'noAppAcct')}</p>
          <a href={`tel:${customer.phone}`} className={`${PRIMARY} block text-center`}>{t(lang, 'call')} <bdi dir="ltr">{customer.phone}</bdi></a>
        </Modal>
      )}
    </>
  )
}

export function BlockButton({ accountId, blocked, lang }: { accountId: string; blocked?: boolean; lang: string }) {
  const setBlocked = useBlock(lang)
  const [busy, setBusy] = useState(false)
  async function click() { setBusy(true); await setBlocked(accountId, !blocked); setBusy(false) }
  return (
    <button type="button" disabled={busy} onClick={() => void click()}
      className={`shrink-0 text-sm font-medium disabled:opacity-50 ${blocked ? 'text-coral-dark hover:text-coral' : 'text-red-600 hover:text-red-500'}`}>
      {t(lang, blocked ? 'unblock' : 'block')}
    </button>
  )
}
