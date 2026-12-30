import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { t } from '../lib/i18n'
import { B, bdi, Field, Input, ltr, Quiet, Seg, T, V } from '../kit/ui'
import { fullName } from './data'

export type Person = { id: string; name: string; familyName: string; phone: string }
export type CustomerSelection =
  | { customerId: string; label: string }
  | { customerName: string; customerFamilyName: string; customerPhone: string }
  | { waitlistEntryId: string; label: string }
type Mode = 'existing' | 'new' | 'waitlist'
const label = (c: Person) => `${bdi(fullName(c))} · ${ltr(c.phone)}`

// Who an appointment is for: someone who was here before, someone new, or the next in the waiting line.
export default function CustomerPicker({ lang, value, onChange, waitlistEntries }: { lang: string; value: CustomerSelection | null; onChange: (selection: CustomerSelection | null) => void; waitlistEntries?: Person[] }) {
  // A value given up front (booking from a chat) starts the picker on it.
  const [mode, setMode] = useState<Mode>(() => (value && 'customerName' in value ? 'new' : 'existing'))
  const [query, setQuery] = useState(() => (value && 'customerId' in value ? value.label : ''))
  const [fresh, setFresh] = useState(() => (value && 'customerName' in value ? value : { customerName: '', customerFamilyName: '', customerPhone: '' }))
  const { data: results = [], isFetching } = useQuery<Person[]>({
    queryKey: ['customer-search', query], enabled: mode === 'existing' && query.trim().length >= 2,
    queryFn: () => api.get(`/admin/customers/search?query=${encodeURIComponent(query)}`).then((r) => r.data),
  })
  function put(more: Partial<typeof fresh>) { const to = { ...fresh, ...more }; setFresh(to); onChange(to) }
  function change(next: string) { setMode(next as Mode); onChange(null); setQuery(''); setFresh({ customerName: '', customerFamilyName: '', customerPhone: '' }) }
  const chosen = !!value && 'customerId' in value
  const line = (c: Person, on: boolean, run: () => void) => <B key={c.id} c="a-menu" on={on} onPress={run}><T c="flex-1">{label(c)}</T></B>
  return (
    <V c="gap-2.5">
      <Seg value={mode} onChange={change} items={[['existing', t(lang, 'existingCustomer')], ['new', t(lang, 'newCustomerOption')], ...(waitlistEntries?.length ? [['waitlist', t(lang, 'fromWaitlistOption')] as [string, string]] : [])]} />
      {mode === 'waitlist' ? <V>{waitlistEntries?.map((w) => line(w, !!value && 'waitlistEntryId' in value && value.waitlistEntryId === w.id, () => onChange({ waitlistEntryId: w.id, label: label(w) })))}</V>
        : mode === 'existing' ? (
          <V>
            <Input kind="search" value={query} onChange={(v) => { setQuery(v); onChange(null) }} label={t(lang, 'customerSearchPlaceholder')} placeholder={t(lang, 'customerSearchPlaceholder')} />
            {query.trim().length >= 2 && !chosen && (isFetching ? <Quiet c="py-3">{t(lang, 'loading')}</Quiet> : results.length === 0 ? <Quiet c="py-3">{t(lang, 'noCustomersFound')}</Quiet>
              : results.slice(0, 8).map((c) => line(c, false, () => { setQuery(label(c)); onChange({ customerId: c.id, label: label(c) }) })))}
          </V>
        ) : (
          <V c="gap-2.5">
            <Field label={t(lang, 'customerName')} value={fresh.customerName} onChange={(customerName) => put({ customerName })} />
            <Field label={t(lang, 'familyName')} value={fresh.customerFamilyName} onChange={(customerFamilyName) => put({ customerFamilyName })} />
            <Field label={t(lang, 'phoneNumber')} kind="tel" ltr value={fresh.customerPhone} onChange={(customerPhone) => put({ customerPhone })} />
          </V>
        )}
    </V>
  )
}
