import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { itemName, t } from '../lib/i18n'
import { B, Body, Err, Field, Form, Grid, Head, Icon, LoadFailed, Loading, Nothing, Photo, Screen, Sheet, Submit, SwitchLine, T, useConfirmDialog, usePut, useQ, V } from '../kit/ui'
import { Select } from '../kit/pickers'
import { useBusiness } from '../customer/data'
import { ServiceRow } from '../customer/Storefront'
import { FORM, toForm, useFilePick, type Picked } from '../shared/files'
import { tr } from '../strings'
import { ServicePicture, type Pic } from './Pictures'

type PhotoMode = 'None' | 'OwnerGallery' | 'CustomerUpload' | 'Both'
type Item = { id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null; photoMode: PhotoMode; isBookable: boolean; galleryPhotos: { id: string; url: string }[]; photo?: string | null }
const EMPTY = { nameEn: '', nameAr: '', nameHe: '', durationMinutes: 30, price: '', photoMode: 'None' as PhotoMode, isBookable: true }
type Values = typeof EMPTY
const valuesOf = (s: Item): Values => ({ nameEn: s.nameEn, nameAr: s.nameAr, nameHe: s.nameHe, durationMinutes: s.durationMinutes ?? 30, price: s.price === null ? '' : String(s.price), photoMode: s.photoMode, isBookable: s.isBookable })
const MODES = [['None', 'photoModeNone'], ['OwnerGallery', 'photoModeGallery'], ['CustomerUpload', 'photoModeUpload'], ['Both', 'photoModeBoth']] as const
const NAMES = [['HE', 'nameHe', 'langHebrew'], ['AR', 'nameAr', 'langArabic'], ['EN', 'nameEn', 'langEnglish']] as const

// Up to 8 hours (the server allows 24), plus the service's own length when it's something else.
const LENGTHS = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300, 360, 480]
const lengths = (now: number) => (LENGTHS.includes(now) || !now ? LENGTHS : [...LENGTHS, now].sort((a, b) => a - b))

// A tap on a service opens it, deleting is inside, and one name is enough.
export default function Services() {
  const { user, language: lang } = useAuth()
  const q = useQ(), put = usePut()
  const { data: services = [], isLoading, isLoadingError, refetch } = useQuery<Item[]>({ queryKey: ['services'], queryFn: () => api.get('/admin/items').then((r) => r.data) })
  const type = useBusiness(user?.slug ?? '', !!user?.slug).data?.businessTypeKey
  const [open, setOpen] = useState<Item | 'new' | null>(null)
  // Straight from the business page: ?edit=id, ?new=1.
  const wanted = services.find((s) => s.id === q.edit), isNew = !!q.new
  useEffect(() => { if (wanted || isNew) { setOpen(wanted ?? 'new'); put({ edit: undefined, new: undefined }) } }, [wanted, isNew, put])
  return (
    <Screen head={<Head lang={lang} back="/admin/business?tab=services" title={t(lang, 'services')} />}>
      <Body>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : services.length === 0 ? <Nothing icon="tag" title={t(lang, 'noServicesYet')} action={<B c="a-btn" onPress={() => setOpen('new')}><Icon n="plus" s={18} />{tr(lang, 'svcAdd')}</B>} />
          : <>
              {services.map((s, i) => <ServiceRow key={s.id} item={s} type={type} n={i} lang={lang} note={s.photoMode === 'None' ? undefined : t(lang, s.photoMode === 'OwnerGallery' ? 'photoModeGallery' : s.photoMode === 'CustomerUpload' ? 'photoModeUpload' : 'photoModeBoth')} label={`${t(lang, 'edit')}: ${itemName(s, lang)}`} onPress={() => setOpen(s)} />)}
              <B c="a-btn soft" onPress={() => setOpen('new')}><Icon n="plus" s={18} />{tr(lang, 'svcAdd')}</B>
            </>}
      </Body>
      {open && <Edit key={open === 'new' ? 'new' : open.id} type={type} lang={lang} start={open === 'new' ? null : open} services={services} onClose={() => setOpen(null)} />}
    </Screen>
  )
}

function Edit({ lang, type, start, services, onClose }: { lang: string; type?: string | null; start: Item | null; services: Item[]; onClose: () => void }) {
  const client = useQueryClient()
  const [ask, dialog] = useConfirmDialog(lang)
  const [item, setItem] = useState(start), [v, setV] = useState<Values>(start ? valuesOf(start) : EMPTY), [saved, setSaved] = useState(v)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [sending, setSending] = useState(false), [photoError, setPhotoError] = useState(''), [more, setMore] = useState(false)
  // The newest photos of the service while it is open.
  const now = item && (services.find((s) => s.id === item.id) ?? item)
  // The chosen picture is saved with the form. Undefined: not touched.
  const [pic, setPic] = useState<Pic | undefined>()
  const dirty = !!pic || JSON.stringify(v) !== JSON.stringify(saved)
  const set = (to: Partial<Values>) => setV((x) => ({ ...x, ...to }))
  const again = () => { void client.invalidateQueries({ queryKey: ['business'] }); return client.invalidateQueries({ queryKey: ['services'] }) }
  const mine = NAMES.find(([l]) => l === lang)?.[1] ?? 'nameEn'
  const gallery = v.photoMode === 'OwnerGallery' || v.photoMode === 'Both'
  const upcoming = (id: string) => api.get(`/admin/items/${id}/upcoming-appointments`).then((r) => r.data.count as number)

  async function close() {
    if (busy) return
    if (dirty && !(await ask(t(lang, 'unsavedChangesDiscard'), { yesLabel: t(lang, 'unsavedChangesDiscardYes'), noLabel: t(lang, 'unsavedChangesStay') }))) return
    onClose()
  }
  async function save() {
    // No longer bookable with bookings ahead: they stay booked but can't be moved, and its weekly series stop.
    if (item?.isBookable && !v.isBookable) {
      const n = await upcoming(item.id).catch(() => 0)
      if (n > 0 && !(await ask(t(lang, 'unbookableItemUpcoming').replace('{n}', String(n)), { yesLabel: t(lang, 'unbookableItemUpcomingYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    }
    setBusy(true); setError('')
    try {
      const own = v[mine].trim()
      // Names left empty take the owner's own language.
      const body = { ...v, nameEn: v.nameEn.trim() || own, nameAr: v.nameAr.trim() || own, nameHe: v.nameHe.trim() || own, durationMinutes: v.isBookable ? v.durationMinutes : null, price: v.price.trim() === '' ? null : Number(v.price.replace(',', '.')) }
      const { data } = await (item ? api.patch<Item>(`/admin/items/${item.id}`, body) : api.post<Item>('/admin/items', body))
      const first = !item
      setItem(data); setSaved(v)
      if (pic) {
        // The service itself is saved by now, so a picture that fails must say so and can be tried again.
        try { await (pic.file ? api.post(`/admin/items/${data.id}/photo`, await toForm({ file: pic.file }), FORM) : api.put(`/admin/items/${data.id}/photo`, { picture: pic.photo })) }
        catch (err) { setError(apiError(err) ?? t(lang, 'photoUploadError')); return void again() }
        setPic(undefined)
      }
      await again()
      // A new service with a gallery stays open, so its photos can be added right away.
      if (!(first && gallery)) onClose()
    } catch (err) { setError(apiError(err) ?? t(lang, 'failedToSave')) } finally { setBusy(false) }
  }
  async function remove() {
    if (!item) return
    setError('')
    // Says how many upcoming appointments it still has (they stay booked). A failed count isn't "none".
    const n = await upcoming(item.id).catch(() => null)
    const more = n === null ? t(lang, 'deleteItemUpcomingUnknown') : n > 0 ? t(lang, 'deleteItemUpcoming').replace('{n}', String(n)) : ''
    if (!(await ask([t(lang, 'deleteConfirm'), more].filter(Boolean).join('\n\n'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    try { await api.delete(`/admin/items/${item.id}`); await again(); onClose() } catch (err) { setError(apiError(err) ?? t(lang, 'failedToDelete')) }
  }
  async function addPhoto(f: Picked) {
    if (!item) return
    setSending(true); setPhotoError('')
    try { await api.post(`/admin/items/${item.id}/gallery`, await toForm({ file: f }), FORM); await again() } catch (err) { setPhotoError(apiError(err) ?? t(lang, 'photoUploadError')) } finally { setSending(false) }
  }
  async function dropPhoto(id: string) {
    if (!item || !(await ask(t(lang, 'deletePhotoConfirm'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    setPhotoError('')
    try { await api.delete(`/admin/items/${item.id}/gallery/${id}`); await again() } catch (err) { setPhotoError(apiError(err) ?? t(lang, 'somethingWentWrong')) }
  }
  const [pick, picker] = useFilePick(lang, (f) => void addPhoto(f))
  return (
    <>
      <Sheet title={item ? t(lang, 'editServiceTitle') : tr(lang, 'svcAdd')} onClose={() => void close()}>
        <Form lang={lang} onSubmit={() => void save()}>
          <Field label={t(lang, 'name')} required ltr={mine === 'nameEn'} maxLength={200} value={v[mine]} onChange={(x) => set({ [mine]: x })} />
          <B c="a-fold self-start" aria-expanded={more} onPress={() => setMore(!more)}><Icon n="next" s={16} style={{ transform: [{ rotate: more ? '-90deg' : '90deg' }] }} /><T>{tr(lang, 'moreLangs')}</T></B>
          {more && NAMES.filter(([, key]) => key !== mine).map(([, key, language]) => (
            <Field key={key} label={`${t(lang, 'name')} (${t(lang, language)}) · ${t(lang, 'optional')}`} ltr={key === 'nameEn'} maxLength={200} value={v[key]} onChange={(x) => set({ [key]: x })} />
          ))}
          {/* Not before the server knows pictures. */}
          {services[0]?.photo !== undefined || services.length === 0 ? <ServicePicture lang={lang} type={type} n={Math.max(0, services.findIndex((s) => s.id === item?.id))} now={{ photo: now?.photo, galleryPhotos: now?.galleryPhotos ?? [] }} value={pic} onChange={setPic} /> : null}
          <SwitchLine label={t(lang, 'isBookable')} on={v.isBookable} onChange={(isBookable) => set({ isBookable })} />
          <Grid n={2} gap={12}>
            {v.isBookable && <Select label={t(lang, 'durationMinLabel')} value={String(v.durationMinutes)} options={lengths(v.durationMinutes).map((n) => ({ value: String(n), label: `${n} ${t(lang, 'min')}` }))} onChange={(n) => set({ durationMinutes: Number(n) })} />}
            <Field label={t(lang, 'priceLabel')} kind="number" ltr placeholder="25.00" value={v.price} onChange={(x) => set({ price: x.replace(/[^\d.,]/g, '') })} />
          </Grid>
          <Select label={t(lang, 'photoMode')} value={v.photoMode} options={MODES.map(([value, k]) => ({ value, label: t(lang, k) }))} onChange={(x) => set({ photoMode: x as PhotoMode })} />
          {gallery && (
            <View>
              <T c="a-label">{t(lang, 'galleryPhotos')}</T>
              {!now ? <T c="a-mu">{t(lang, 'gallerySaveFirstHint')}</T> : (
                <V c="gap-2.5">
                  {now.galleryPhotos.length > 0 && (
                    <Grid n={3}>{now.galleryPhotos.map((p) => (
                      <View key={p.id} style={{ aspectRatio: 1, borderRadius: 16, overflow: 'hidden' }}>
                        <Photo url={p.url} />
                        <B c="a-shade" s={{ position: 'absolute', top: 5, end: 5, width: 34, height: 34 }} hitSlop={6} label={t(lang, 'delete')} onPress={() => void dropPhoto(p.id)}><Icon n="x" s={16} /></B>
                      </View>
                    ))}</Grid>
                  )}
                  <B c="a-btn soft" disabled={sending} onPress={pick}><Icon n="cam" s={18} />{t(lang, sending ? 'saving' : 'addGalleryPhoto').replace(/^\+\s*/, '')}</B>
                  <Err>{photoError}</Err>
                </V>
              )}
            </View>
          )}
          <Err>{error}</Err>
          <Submit disabled={busy}>{t(lang, busy ? 'saving' : 'saveService')}</Submit>
          {item && <B c="a-btn soft a-red" disabled={busy} onPress={() => void remove()}>{t(lang, 'delete')}</B>}
        </Form>
      </Sheet>
      {picker}{dialog}
    </>
  )
}
