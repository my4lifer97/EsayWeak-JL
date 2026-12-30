import { useState } from 'react'
import { View } from 'react-native'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { B, Err, Grid, Icon, Photo, T, useColors, V } from '../kit/ui'
import { FORM, toForm, useFilePick, type Picked } from '../shared/files'
import { tr } from '../strings'
import type { Item } from './data'

export type PhotoChoice = { gallery?: string; upload?: string }
// The owner's gallery, the customer's own photo, or both, as the service asks for.
export function PhotoPick({ slug, item, lang, value, onChange, title }: {
  slug: string; item: { photoMode?: Item['photoMode']; galleryPhotos?: Item['galleryPhotos'] | null }; lang: string; value: PhotoChoice; onChange: (v: PhotoChoice) => void; title?: string
}) {
  const C = useColors()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const gallery = item.photoMode === 'OwnerGallery' || item.photoMode === 'Both'
  const upload = item.photoMode === 'CustomerUpload' || item.photoMode === 'Both'
  async function send(file: Picked) {
    setBusy(true); setError('')
    try {
      const { data } = await customerApi.post<{ url: string }>(`/${slug}/appointments/photo`, await toForm({ file }), FORM)
      onChange({ upload: data.url })
    } catch (err) { setError(apiError(err) ?? tr(lang, 'photoUploadError')) } finally { setBusy(false) }
  }
  const [pick, picker] = useFilePick(lang, (f) => void send(f))
  return (
    <V c="a-card gap-3">
      <View><T c="font-semibold">{title ?? tr(lang, gallery ? 'choosePhoto' : 'uploadYourPhoto')}</T>{!title && <T c="a-mu mt-0.5">{tr(lang, gallery ? 'choosePhotoHint' : 'uploadYourPhotoHint')}</T>}</View>
      {gallery && !!item.galleryPhotos?.length && (
        <Grid n={3} gap={6}>
          {item.galleryPhotos.map((p, i) => (
            <B key={p.id} aria-pressed={value.gallery === p.id} label={`${tr(lang, 'choosePhoto')} ${i + 1}`} onPress={() => onChange({ gallery: p.id })} s={{ aspectRatio: 1, borderRadius: 16, overflow: 'hidden', borderWidth: 3, borderColor: value.gallery === p.id ? C.accent : 'transparent' }}><Photo url={p.url} /></B>
          ))}
        </Grid>
      )}
      {value.upload && <View style={{ width: 96 }}><Photo url={value.upload} h={96} label={tr(lang, 'referencePhoto')} /></View>}
      {upload && <B c="a-btn soft" disabled={busy} onPress={pick}><Icon n="cam" s={18} />{tr(lang, busy ? 'uploading' : 'uploadYourPhoto')}</B>}
      <Err>{error}</Err>
      {picker}
    </V>
  )
}
