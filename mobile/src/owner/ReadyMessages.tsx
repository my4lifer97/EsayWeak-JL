import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { itemName, t, type TKey } from '../lib/i18n'
import { Area, B, Err, Field, Icon, Loading, Quiet, Seg, Sheet, T, useConfirmDialog, V } from '../kit/ui'
import { DateField, Select } from '../kit/pickers'
import { useServices } from './data'

type QuickReply = { id: string; title: string; text: string }
// What each "From the system" message needs picked first (ChatsController.GetSystemMessage).
const SYSTEM: { kind: string; key: TKey; service?: 'any' | 'bookable'; date?: boolean }[] = [
  { kind: 'services', key: 'readyServices' }, { kind: 'service', key: 'readyService', service: 'any' }, { kind: 'week', key: 'readyWeek' }, { kind: 'day', key: 'readyDay', date: true },
  { kind: 'freeTimes', key: 'readyFreeTimes', service: 'bookable', date: true }, { kind: 'address', key: 'readyAddress' }, { kind: 'page', key: 'readyPage' }, { kind: 'appointments', key: 'readyAppointments' },
]

// Texts built from the business's data in the customer's language, or the owner's own saved ones.
// Picking one puts it in the message box, where it can still be edited before sending.
export default function ReadyMessages({ lang, phone, onPick, onClose }: { lang: string; phone: string; onPick: (text: string) => void; onClose: () => void }) {
  const [tab, setTab] = useState('system')
  return (
    <Sheet title={t(lang, 'chatsReady')} onClose={onClose}>
      <Seg value={tab} onChange={setTab} items={[['system', t(lang, 'readySystemTab')], ['mine', t(lang, 'readyMineTab')]]} />
      {tab === 'system' ? <System lang={lang} phone={phone} onPick={onPick} /> : <Mine lang={lang} onPick={onPick} />}
    </Sheet>
  )
}

function System({ lang, phone, onPick }: { lang: string; phone: string; onPick: (text: string) => void }) {
  const [item, setItem] = useState<Record<string, string>>({}), [date, setDate] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<{ kind: string; text: string } | null>(null)
  const { data: services = [] } = useServices()
  async function use(kind: string) {
    setBusy(kind); setError(null)
    try { onPick((await api.get('/admin/chats/system-message', { params: { phone, kind, date: date[kind] || undefined, itemId: item[kind] || undefined } })).data.text) }
    catch (err) { setError({ kind, text: apiError(err) ?? t(lang, 'chatsSendError') }) } finally { setBusy(null) }
  }
  return (
    <>
      <T c="a-mu">{t(lang, 'readyHint')}</T>
      {SYSTEM.map((s) => {
        const options = services.filter((x) => (x as { isActive?: boolean }).isActive !== false && (s.service !== 'bookable' || (x.isBookable && x.durationMinutes)))
        const ready = (!s.service || !!item[s.kind]) && (!s.date || !!date[s.kind])
        return (
          <V key={s.kind} c="rounded-[18px] bg-up p-3 gap-2.5">
            <V c="flex items-center gap-3"><T c="flex-1 font-medium">{t(lang, s.key)}</T><B c="a-btn" s={{ minHeight: 44 }} label={`${t(lang, 'readyUse')}: ${t(lang, s.key)}`} disabled={!ready || busy !== null} onPress={() => void use(s.kind)}>{t(lang, 'readyUse')}</B></V>
            {s.service && <Select hideLabel label={t(lang, 'service')} prompt={t(lang, 'chatsPickService')} value={item[s.kind] ?? ''} options={options.map((x) => ({ value: x.id, label: itemName(x, lang) }))} onChange={(v) => setItem({ ...item, [s.kind]: v })} />}
            {s.date && <DateField hideLabel label={t(lang, 'date')} value={date[s.kind] ?? ''} onChange={(v) => setDate({ ...date, [s.kind]: v })} />}
            {error?.kind === s.kind && <Err>{error.text}</Err>}
          </V>
        )
      })}
    </>
  )
}

function Mine({ lang, onPick }: { lang: string; onPick: (text: string) => void }) {
  const queryClient = useQueryClient()
  const [ask, dialog] = useConfirmDialog(lang)
  const [editing, setEditing] = useState<QuickReply | 'new' | null>(null)
  const [title, setTitle] = useState(''), [text, setText] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('')
  const { data: replies = [], isLoading } = useQuery<QuickReply[]>({ queryKey: ['quick-replies'], queryFn: () => api.get('/admin/chats/quick-replies').then((r) => r.data) })
  const again = () => queryClient.invalidateQueries({ queryKey: ['quick-replies'] })
  function edit(r: QuickReply | 'new') { setEditing(r); setTitle(r === 'new' ? '' : r.title); setText(r === 'new' ? '' : r.text); setError('') }
  async function save() {
    setSaving(true); setError('')
    try {
      if (editing === 'new') await api.post('/admin/chats/quick-replies', { title, text })
      else if (editing) await api.put(`/admin/chats/quick-replies/${editing.id}`, { title, text })
      await again()
      setEditing(null)
    } catch (err) { setError(apiError(err) ?? t(lang, 'failedToSave')) } finally { setSaving(false) }
  }
  async function remove(r: QuickReply) {
    if (!(await ask(t(lang, 'readyDeleteConfirm'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'chatsCancel') }))) return
    setError('')
    try { await api.delete(`/admin/chats/quick-replies/${r.id}`) } catch (err) { setError(apiError(err) ?? t(lang, 'failedToDelete')) }
    void again()
  }
  if (editing) return (
    <>
      <Field label={t(lang, 'readyName')} value={title} maxLength={100} onChange={setTitle} />
      <Area label={t(lang, 'readyText')} rows={5} value={text} maxLength={4000} onChange={setText} />
      <Err>{error}</Err>
      <V c="flex gap-2"><B c="a-btn soft flex-1" onPress={() => setEditing(null)}>{t(lang, 'chatsCancel')}</B><B c="a-btn flex-1" disabled={saving || !title.trim() || !text.trim()} onPress={() => void save()}>{t(lang, saving ? 'saving' : 'readySave')}</B></V>
    </>
  )
  return (
    <>
      <Err>{error}</Err>
      <B c="a-btn soft" onPress={() => edit('new')}><Icon n="plus" s={18} />{t(lang, 'readyNew').replace(/^\+\s*/, '')}</B>
      {isLoading ? <Loading lang={lang} /> : replies.length === 0 ? <Quiet c="py-4">{t(lang, 'readyEmpty')}</Quiet> : replies.map((r) => (
        <V key={r.id} c="rounded-[18px] bg-up p-3 gap-1">
          <V c="flex items-center gap-1">
            <T auto c="flex-1 font-medium truncate">{r.title}</T>
            <B c="a-ic" label={`${t(lang, 'readyEdit')}: ${r.title}`} onPress={() => edit(r)}><Icon n="edit" s={18} /></B>
            <B c="a-ic a-red" label={`${t(lang, 'readyDelete')}: ${r.title}`} onPress={() => void remove(r)}><Icon n="trash" s={18} /></B>
            <B c="a-btn" s={{ minHeight: 44 }} onPress={() => onPick(r.text)}>{t(lang, 'readyUse')}</B>
          </V>
          <T auto c="a-mu" numberOfLines={2}>{r.text}</T>
        </V>
      ))}
      {dialog}
    </>
  )
}
