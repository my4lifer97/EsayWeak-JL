import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { t } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { PHOTO_TYPES, smallPhoto } from '../../lib/photo'
import { PICTURES, pictureOf } from '../../lib/readyPictures'
import { toast } from './toast'
import { LINK, Modal, SECONDARY } from './ui'

// What the owner chose for a service: a photo of their own, one of the ready pictures, or none (null).
export type Pic = { file?: File; photo: string | null }

// The app's four shades for a drawn picture.
const SHADES = [['#557f9a', '#103d59'], ['#2b6f98', '#0a293c'], ['#537f9c', '#153b51'], ['#5f797c', '#1b303e']]

// A service's picture, as the app shows it: a photo or a drawing. Nothing when there is none.
export function ServiceArt({ photo, className }: { photo?: string | null; className: string }) {
  if (!photo) return null
  const ready = pictureOf(photo)
  if (!ready) return photo.startsWith('art:') ? null : <img src={photo.startsWith('blob:') ? photo : mediaUrl(photo)} alt="" className={`${className} object-cover`} />
  const [from, to] = SHADES[ready.n % 4]
  return (
    <span aria-hidden className={`${className} flex items-center justify-center`} style={{ background: `linear-gradient(160deg, ${from}, ${to})` }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.8)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="w-1/2 h-1/2"><path d={ready.d} /></svg>
    </span>
  )
}

// Changed in the service's form, and saved with it.
export function ServicePicture({ lang, photo, onChange }: { lang: string; photo: string | null; onChange: (p: Pic) => void }) {
  const [gallery, setGallery] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const made = useRef<string | null>(null)
  useEffect(() => () => { if (made.current) URL.revokeObjectURL(made.current) }, [])
  async function pick(file?: File) {
    if (!file) return
    try {
      const small = await smallPhoto(file)
      if (made.current) URL.revokeObjectURL(made.current)
      made.current = URL.createObjectURL(small)
      onChange({ file: small, photo: made.current })
    } catch { toast(t(lang, 'photoUploadError'), true) }
  }
  return (
    <div>
      <div className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'svcPic')}</div>
      <div className="flex items-center gap-4">
        {photo ? <ServiceArt photo={photo} className="w-20 h-20 shrink-0 rounded-xl border border-line" />
          : <span aria-hidden className="w-20 h-20 shrink-0 rounded-xl border border-dashed border-line bg-cream" />}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setGallery(true)} className={SECONDARY}>{t(lang, 'readyPics')}</button>
          <button type="button" onClick={() => input.current?.click()} className={SECONDARY}>{t(lang, 'fromPhone')}</button>
          {photo && <button type="button" onClick={() => onChange({ photo: null })} className="text-sm text-red-600 hover:text-red-700 px-1">{t(lang, 'removeW')}</button>}
        </div>
        <input ref={input} type="file" accept={PHOTO_TYPES} className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      {gallery && <Gallery lang={lang} photo={photo} onClose={() => setGallery(false)} onPick={(p) => { onChange({ photo: p }); setGallery(false) }} />}
    </div>
  )
}

const nameOf = (names: [string, string, string], lang: string) => names[lang === 'HE' ? 1 : lang === 'AR' ? 2 : 0]

// Every ready picture, a kind at a time, opening on the one that is chosen.
function Gallery({ lang, photo, onPick, onClose }: { lang: string; photo: string | null; onPick: (photo: string) => void; onClose: () => void }) {
  // Added by Torlink itself, on the admin pages.
  const { data: added = [] } = useQuery<{ id: string; url: string }[]>({ queryKey: ['ready-pictures'], queryFn: () => api.get('/admin/ready-pictures').then((r) => r.data) })
  const [chosen, setChosen] = useState<string | null>(null)
  const at = chosen ?? (added.some((p) => p.url === photo) ? 'added' : PICTURES.find((g) => g.items.some((p) => `art:${p.key}` === photo))?.key ?? PICTURES[0].key)
  const tile = (key: string, label: string) => (
    <button key={key} type="button" aria-label={label} title={label} aria-pressed={key === photo} onClick={() => onPick(key)}
      className={`rounded-xl p-0.5 border-2 ${key === photo ? 'border-coral' : 'border-transparent hover:border-coral-soft'}`}>
      <ServiceArt photo={key} className="w-full aspect-square rounded-lg" />
    </button>
  )
  return (
    // Its clicks must not reach the form's own backdrop.
    <div onClick={(e) => e.stopPropagation()}>
      <Modal title={t(lang, 'readyPics')} lang={lang} wide onClose={onClose}>
        <select aria-label={t(lang, 'readyPics')} value={at} onChange={(e) => setChosen(e.target.value)}
          className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-coral">
          {PICTURES.map((g) => <option key={g.key} value={g.key}>{nameOf(g.names, lang)}</option>)}
          {added.length > 0 && <option value="added">{t(lang, 'morePics')}</option>}
        </select>
        <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 min-h-[16rem] content-start">
          {at === 'added' ? added.map((p, i) => tile(p.url, `${t(lang, 'morePics')} ${i + 1}`)) : PICTURES.find((g) => g.key === at)!.items.map((p) => tile(`art:${p.key}`, nameOf(p.names, lang)))}
        </div>
        <button type="button" onClick={onClose} className={`${LINK} mt-4`}>{t(lang, 'back')}</button>
      </Modal>
    </div>
  )
}
