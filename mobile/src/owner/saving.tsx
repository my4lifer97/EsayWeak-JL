import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { toast, useAppLang } from '../kit/ui'
import { FORM, toForm, type Picked } from '../shared/files'
import { tr } from '../strings'
import { useSettings, type Settings } from './data'

const EDITABLE = ['name', 'phone', 'description', 'language', 'maxBookingsPerDay', 'maxBookingsPerWeek', 'waitlistEnabled', 'requireApprovalOnCustomerCancel',
  'cancelApprovalNotifyViaWhatsApp', 'cancelApprovalWhatsAppNumber', 'cancelApprovalNotifyViaEmail', 'cancelApprovalEmail', 'city', 'addressLine', 'mapUrl', 'isListed',
  'chatbotInquiryEnabled', 'inquiryNotifyViaWhatsApp', 'inquiryWhatsAppNumber', 'inquiryNotifyViaEmail', 'inquiryEmail',
  'instagram', 'publicWhatsApp', 'latitude', 'longitude', 'postComments', 'cancelHoursBefore'] as const

// Saves only what was changed, so nothing else in the settings can refuse it or be overwritten.
export function useSaveSettings() {
  const queryClient = useQueryClient()
  const { updateUserName, language: lang } = useAuth()
  const { data: current } = useSettings()
  async function save(changes: Partial<Settings>) {
    if (!current) return false
    const next = { ...current, ...changes }
    try {
      await api.patch('/admin/settings', Object.fromEntries(EDITABLE.filter((k) => k in changes && next[k] !== undefined).map((k) => [k, next[k] === '' && k !== 'phone' && k !== 'description' && k !== 'name' ? null : next[k] ?? (k === 'phone' || k === 'description' ? '' : null)])))
      queryClient.setQueryData(['settings'], next)
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      void queryClient.invalidateQueries({ queryKey: ['business'] })
      if (changes.name) updateUserName(changes.name)
      return true
    } catch (err) {
      toast(apiError(err) ?? tr(lang, 'failedToSave'))
      return false
    }
  }
  return save
}

// The owner's language is also the business's own one, as on the website. The screen changes at the
// tap: waiting for the server, or for the settings to load first, looked like a dead button.
export function useOwnerLanguage() {
  const queryClient = useQueryClient()
  const { language: lang } = useAuth()
  const { setLang } = useAppLang('owner')
  const last = useRef<Promise<unknown>>(Promise.resolve())
  const tap = useRef(0), waiting = useRef(0), saved = useRef(lang)
  return async (l: string) => {
    if (l === lang) return
    const mine = ++tap.current
    if (!waiting.current++) saved.current = lang
    setLang(l)
    // One at a time, so the last tap is also the last one saved.
    const request = last.current.then(() => api.patch('/admin/settings', { language: l }))
    last.current = request.catch(() => {})
    try {
      await request
      saved.current = l
      queryClient.setQueryData<Settings>(['settings'], (s) => s && { ...s, language: l as Settings['language'] })
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      if (mine === tap.current) toast(tr(l, 'savedT'))
    } catch (err) {
      if (mine !== tap.current) return
      setLang(saved.current)
      toast(apiError(err) ?? tr(saved.current, 'failedToSave'))
    } finally { waiting.current-- }
  }
}

// A new logo or cover photo is saved at once, not with the rest of the form.
export function useLogo(lang: string, what: 'logo' | 'cover' = 'logo') {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  async function save(file: Picked) {
    setBusy(true)
    try {
      await api.post(`/admin/settings/${what}`, await toForm({ file: { ...file, name: `${what}.jpg` } }), FORM)
      void queryClient.invalidateQueries({ queryKey: ['business'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
      toast(tr(lang, 'photoAdded'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'photoUploadError')) } finally { setBusy(false) }
  }
  // Only the cover can be taken off: the page then shows the trade's sign again.
  async function remove() {
    setBusy(true)
    try {
      await api.delete('/admin/settings/cover')
      void queryClient.invalidateQueries({ queryKey: ['business'] })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
      toast(tr(lang, 'coverRemoved'))
    } catch (err) { toast(apiError(err) ?? tr(lang, 'failedToSave')) } finally { setBusy(false) }
  }
  return { save, remove, busy }
}
