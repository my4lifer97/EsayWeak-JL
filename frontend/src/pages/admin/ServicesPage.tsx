import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useConfirmDialog } from '../../components/ConfirmDialog'
import { useUnsavedChangesGuard } from '../../components/admin/useUnsavedChangesGuard'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { imageTooLarge } from '../../lib/imageFile'
import { apiError } from '../../lib/apiError'
import { t, itemName } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { ServiceArt, ServicePicture, type Pic } from '../../components/admin/ServicePicture'

type GalleryPhoto = { id: string; url: string }
type PhotoMode = 'None' | 'OwnerGallery' | 'CustomerUpload' | 'Both'
type Item = {
  id: string; nameEn: string; nameAr: string; nameHe: string; durationMinutes: number | null; price: number | null
  photoMode: PhotoMode; isBookable: boolean; galleryPhotos: GalleryPhoto[]; photo?: string | null
}
const EMPTY = { nameEn: '', nameAr: '', nameHe: '', durationMinutes: 30, price: '', photoMode: 'None' as PhotoMode, isBookable: true }

// Up to 8 hours (the API allows 24), plus the item's own duration when it's something else: a
// 180-minute item showed "15 min" here because its value wasn't an option (QA run 4).
const DURATION_OPTIONS = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300, 360, 480]
function durationOptions(current: number) {
  return DURATION_OPTIONS.includes(current) || !current ? DURATION_OPTIONS : [...DURATION_OPTIONS, current].sort((a, b) => a - b)
}

const OWN: Record<string, 'nameEn' | 'nameAr' | 'nameHe'> = { EN: 'nameEn', AR: 'nameAr', HE: 'nameHe' }

// One name is enough. In the older phone app (`app`) a tap on a service opens it, and deleting is inside.
export default function ServicesPage({ app = false }: { app?: boolean }) {
  const queryClient = useQueryClient()
  const { language: lang } = useAuth()
  const [ask, confirmDialog] = useConfirmDialog(lang)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Item | null>(null)
  const [form, setForm] = useState(EMPTY)
  // The form as it was opened (or last saved) -- edits since then are unsaved.
  const [savedForm, setSavedForm] = useState(EMPTY)
  // Undefined until the picture is changed.
  const [pic, setPic] = useState<Pic>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [uploadingGallery, setUploadingGallery] = useState(false)
  const [galleryError, setGalleryError] = useState('')
  const [deleteError, setDeleteError] = useState('')

  const { data: services = [] } = useQuery<Item[]>({
    queryKey: ['services'],
    queryFn: () => api.get('/admin/items').then((r) => r.data),
  })

  // Keep the modal's gallery list in sync with the latest fetched data while editing.
  const editingService = editing ? services.find((s) => s.id === editing.id) ?? editing : null

  const dirty = showForm && (JSON.stringify(form) !== JSON.stringify(savedForm) || !!pic)
  const unsavedDialog = useUnsavedChangesGuard(dirty, lang)

  function openCreate() { setEditing(null); setPic(undefined); setForm(EMPTY); setSavedForm(EMPTY); setError(''); setGalleryError(''); setShowForm(true) }
  function openEdit(s: Item) {
    setEditing(s)
    setPic(undefined)
    const values = {
      nameEn: s.nameEn, nameAr: s.nameAr, nameHe: s.nameHe,
      durationMinutes: s.durationMinutes ?? 30, price: s.price === null ? '' : String(s.price),
      photoMode: s.photoMode, isBookable: s.isBookable,
    }
    setForm(values); setSavedForm(values)
    setError(''); setGalleryError(''); setShowForm(true)
  }

  // The app's page opens a service straight from the business page (?edit=id, ?new=1).
  const [params, setParams] = useSearchParams()
  const wanted = params.get('edit'), wantsNew = params.has('new')
  useEffect(() => {
    const item = services.find((s) => s.id === wanted)
    if (!item && !wantsNew) return
    if (item) openEdit(item); else openCreate()
    setParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, wantsNew, services])

  async function closeForm() {
    if (dirty && !(await ask(t(lang, 'unsavedChangesDiscard'), { yesLabel: t(lang, 'unsavedChangesDiscardYes'), noLabel: t(lang, 'unsavedChangesStay') }))) return
    setShowForm(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // Unticking "bookable" on a service with upcoming bookings: they stay booked but can't be
    // moved, and its weekly series stop (QA run 11). The delete flow already warned; this didn't.
    if (editing?.isBookable && !form.isBookable) {
      const upcoming = await api.get(`/admin/items/${editing.id}/upcoming-appointments`).then((r) => r.data.count as number).catch(() => 0)
      if (upcoming > 0 && !(await ask(t(lang, 'unbookableItemUpcoming').replace('{n}', String(upcoming)),
        { yesLabel: t(lang, 'unbookableItemUpcomingYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    }
    setLoading(true); setError('')
    const wasCreating = !editing
    try {
      const own = form[OWN[lang] ?? 'nameEn'].trim()
      const payload = {
        ...form,
        // Names left empty take the owner's own language.
        ...({ nameEn: form.nameEn.trim() || own, nameAr: form.nameAr.trim() || own, nameHe: form.nameHe.trim() || own }),
        durationMinutes: form.isBookable ? Number(form.durationMinutes) : null,
        price: form.price === '' ? null : Number(form.price),
      }
      const { data } = editing ? await api.patch<Item>(`/admin/items/${editing.id}`, payload) : await api.post<Item>('/admin/items', payload)
      setEditing(data)
      setSavedForm(form)
      if (pic) {
        if (pic.file) {
          const photo = new FormData()
          photo.append('file', pic.file)
          await api.post(`/admin/items/${data.id}/photo`, photo)
        } else await api.put(`/admin/items/${data.id}/photo`, { picture: pic.photo })
        setPic(undefined)
      }
      // On first creation of a gallery/both-mode service, keep the modal open so gallery photos
      // can be added right away (the service has to exist first); on every later save, close it.
      const needsGallerySetup = wasCreating && (form.photoMode === 'OwnerGallery' || form.photoMode === 'Both')
      if (!needsGallerySetup) setShowForm(false)
      queryClient.invalidateQueries({ queryKey: ['services'] })
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(msg ?? t(lang, 'failedToSave'))
    } finally { setLoading(false) }
  }

  async function handleDelete(id: string) {
    // Says how many upcoming appointments it still has (they stay booked).
    setDeleteError('')
    // A failed count isn't "none": the warning would quietly go missing (QA run 7).
    const upcoming = await api.get(`/admin/items/${id}/upcoming-appointments`).then((r) => r.data.count as number).catch(() => null)
    const question = upcoming === null
      ? `${t(lang, 'deleteConfirm')}\n\n${t(lang, 'deleteItemUpcomingUnknown')}`
      : upcoming > 0 ? `${t(lang, 'deleteConfirm')}\n\n${t(lang, 'deleteItemUpcoming').replace('{n}', String(upcoming))}` : t(lang, 'deleteConfirm')
    if (!(await ask(question, { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    try {
      await api.delete(`/admin/items/${id}`)
    } catch (err: unknown) {
      setDeleteError(apiError(err) ?? t(lang, 'failedToDelete'))
      return
    }
    if (app) setShowForm(false)
    queryClient.invalidateQueries({ queryKey: ['services'] })
  }

  async function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !editing) return
    if (imageTooLarge(file)) { setGalleryError(t(lang, 'photoUploadError')); return }
    setUploadingGallery(true); setGalleryError('')
    try {
      const formData = new FormData()
      formData.append('file', file)
      await api.post(`/admin/items/${editing.id}/gallery`, formData)
      queryClient.invalidateQueries({ queryKey: ['services'] })
    } catch (err: unknown) {
      setGalleryError(apiError(err) ?? t(lang, 'photoUploadError'))
    } finally { setUploadingGallery(false) }
  }

  async function handleGalleryDelete(photoId: string) {
    if (!editing || !(await ask(t(lang, 'deletePhotoConfirm'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    setGalleryError('')
    // A failed delete used to be an unhandled rejection with no message (QA run 3).
    try {
      await api.delete(`/admin/items/${editing.id}/gallery/${photoId}`)
      queryClient.invalidateQueries({ queryKey: ['services'] })
    } catch (err: unknown) {
      setGalleryError(apiError(err) ?? t(lang, 'somethingWentWrong'))
    }
  }

  return (
    <div>
      {confirmDialog}
      {deleteError && <p className="text-red-600 text-sm mb-3">{deleteError}</p>}
      {unsavedDialog}
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-ink">{t(lang, 'services')}</h1>
        <button onClick={openCreate} className="bg-coral hover:bg-coral-dark text-on-coral text-sm font-medium px-4 py-2 rounded-lg transition-colors">
          {t(lang, 'addService')}
        </button>
      </div>

      {services.length === 0 ? (
        <div className="text-center text-muted py-16">
          {t(lang, 'noServicesYet')} <button onClick={openCreate} className="text-coral-dark hover:text-coral">{t(lang, 'addFirstService')}</button>
        </div>
      ) : (
        <div className="grid gap-3">
          {services.map((s) => (
            <div key={s.id} className="bg-surface border border-line rounded-xl px-5 py-4 flex items-center justify-between gap-4 relative">
              {!app && <ServiceArt photo={s.photo} className="w-14 h-14 shrink-0 rounded-xl" />}
              <div className="min-w-0 flex-1">
                {/* The dashboard's own language first, then the other two. */}
                <div className="text-ink font-medium">{itemName(s, lang)}</div>
                {!app && <div className="text-muted text-sm mt-0.5">
                  {[s.nameEn, s.nameAr, s.nameHe].filter((n) => n && n !== itemName(s, lang)).join(' · ')}
                </div>}
                <div className="text-muted text-xs mt-1">
                  <bdi>
                    {[s.isBookable && s.durationMinutes !== null ? `${s.durationMinutes} ${t(lang, 'min')}` : null,
                      s.price !== null ? `₪${s.price}` : null].filter(Boolean).join(' · ')}
                  </bdi>
                </div>
                {s.photoMode !== 'None' && (
                  <div className="text-xs text-teal mt-1">
                    {s.photoMode === 'OwnerGallery' ? t(lang, 'photoModeGallery')
                      : s.photoMode === 'CustomerUpload' ? t(lang, 'photoModeUpload')
                      : t(lang, 'photoModeBoth')}
                  </div>
                )}
              </div>
              {app ? <button onClick={() => openEdit(s)} aria-label={`${t(lang, 'edit')}: ${itemName(s, lang)}`} className="a-cover-btn"><span aria-hidden="true">›</span></button> : <div className="flex gap-3">
                <button onClick={() => openEdit(s)} className="text-sm text-coral-dark hover:text-coral">{t(lang, 'edit')}</button>
                <button onClick={() => handleDelete(s.id)} className="text-sm text-red-600 hover:text-red-500">{t(lang, 'delete')}</button>
              </div>}
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div onClick={closeForm} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div onClick={(e) => e.stopPropagation()} className="bg-surface rounded-2xl p-6 w-full max-w-md border border-line max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-ink font-semibold text-lg">{editing ? t(lang, 'editServiceTitle') : t(lang, 'addServiceTitle')}</h2>
              <button onClick={closeForm} aria-label={t(lang, 'close')}
                className="text-muted hover:text-ink w-11 h-11 -m-2 flex items-center justify-center rounded-lg hover:bg-cream text-2xl leading-none transition-colors">✕</button>
            </div>
            {error && <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3 mb-4">{error}</div>}
            <form onSubmit={handleSubmit} className="space-y-4">
              {[[`${t(lang, 'name')} (${t(lang, 'langEnglish')})`, 'nameEn'], [`${t(lang, 'name')} (${t(lang, 'langArabic')})`, 'nameAr'], [`${t(lang, 'name')} (${t(lang, 'langHebrew')})`, 'nameHe']]
                .sort((a, b) => Number(b[1] === OWN[lang]) - Number(a[1] === OWN[lang])).map(([label, key]) => (
                <div key={key}>
                  <label htmlFor={`service-${key}`} className="block text-sm font-medium text-ink mb-1.5">{label}{key !== OWN[lang] && ` · ${t(lang, 'optional')}`}</label>
                  <input id={`service-${key}`} type="text" required={key === OWN[lang]} value={form[key as keyof typeof form] as string}
                    onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                    className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
                </div>
              ))}
              <label className="flex items-center gap-2 text-sm font-medium text-ink">
                <input type="checkbox" checked={form.isBookable}
                  onChange={(e) => setForm((f) => ({ ...f, isBookable: e.target.checked }))}
                  className="rounded border-line bg-cream text-coral focus:ring-coral" />
                {t(lang, 'isBookable')}
              </label>
              <div className="grid grid-cols-2 gap-4">
                {form.isBookable && (
                  <div>
                    <label htmlFor="service-duration" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'durationMinLabel')}</label>
                    <select id="service-duration" value={form.durationMinutes} onChange={(e) => setForm((f) => ({ ...f, durationMinutes: Number(e.target.value) }))}
                      className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral">
                      {durationOptions(form.durationMinutes).map((v) => <option key={v} value={v}>{v} {t(lang, 'min')}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="service-price" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'priceLabel')}</label>
                  <input id="service-price" type="number" min="0" step="0.01" value={form.price}
                    onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} placeholder="25.00"
                    className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral" />
                </div>
              </div>
              {!app && <ServicePicture lang={lang} photo={pic ? pic.photo : editing?.photo ?? null} onChange={setPic} />}
              <div>
                <label htmlFor="service-photo-mode" className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'photoMode')}</label>
                <select id="service-photo-mode" value={form.photoMode}
                  onChange={(e) => setForm((f) => ({ ...f, photoMode: e.target.value as PhotoMode }))}
                  className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink focus:outline-none focus:ring-2 focus:ring-coral">
                  <option value="None">{t(lang, 'photoModeNone')}</option>
                  <option value="OwnerGallery">{t(lang, 'photoModeGallery')}</option>
                  <option value="CustomerUpload">{t(lang, 'photoModeUpload')}</option>
                  <option value="Both">{t(lang, 'photoModeBoth')}</option>
                </select>
              </div>

              {(form.photoMode === 'OwnerGallery' || form.photoMode === 'Both') && (
                <div>
                  <label className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'galleryPhotos')}</label>
                  {!editingService ? (
                    <p className="text-muted text-xs">{t(lang, 'gallerySaveFirstHint')}</p>
                  ) : (
                    <div>
                      <div className="grid grid-cols-3 gap-2 mb-2">
                        {editingService.galleryPhotos.map((p) => (
                          <div key={p.id} className="relative group">
                            <img src={mediaUrl(p.url)} alt="" className="w-full aspect-square object-cover rounded-lg border border-line" />
                            <button type="button" onClick={() => handleGalleryDelete(p.id)}
                              aria-label={t(lang, 'delete')}
                              className="absolute top-1 end-1 bg-red-600 hover:bg-red-700 text-white text-sm rounded-full w-7 h-7 flex items-center justify-center transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100">
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                      <label className="inline-block cursor-pointer text-sm text-coral-dark hover:text-coral">
                        {uploadingGallery ? t(lang, 'saving') : t(lang, 'addGalleryPhoto')}
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                          disabled={uploadingGallery} onChange={handleGalleryUpload} />
                      </label>
                      {galleryError && <p className="text-red-600 text-xs mt-1">{galleryError}</p>}
                    </div>
                  )}
                </div>
              )}

              <button type="submit" disabled={loading}
                className="w-full bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-semibold py-2.5 rounded-lg transition-colors mt-2">
                {loading ? t(lang, 'saving') : t(lang, 'saveService')}
              </button>
              {app && editing && <button type="button" onClick={() => handleDelete(editing.id)} disabled={loading} className="w-full text-red-600 text-sm font-medium py-2.5">{t(lang, 'delete')}</button>}
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
