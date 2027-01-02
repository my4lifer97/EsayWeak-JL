import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../../lib/api'
import { t, type TKey } from '../../lib/i18n'
import { INPUT, LINK, SECONDARY } from './ui'

export type Place = { city: string; addressLine: string; mapUrl: string; latitude: number | null; longitude: number | null }
type Note = 'link' | 'here' | 'noPoint' | 'notMap' | 'fail' | 'refused'
const TEXT: Record<Note, TKey> = { link: 'placeByLink', here: 'placeByHere', noPoint: 'placeNoPoint', notMap: 'placeNotMap', fail: 'spotFail', refused: 'placeRefused' }

const KNOWN = /^https?:\/\/(?:[\w-]+\.)*(?:google\.(?:com?\.)?[a-z]{2,3}|goo\.gl|waze\.com|apple\.com)(?:[/?#]|$)/i
// The link itself out of what was pasted: sharing often adds the place's name above it.
function linkIn(text: string) {
  const link = /https?:\/\/\S+/i.exec(text)?.[0]
  if (link) return link
  const bare = text.trim()
  return KNOWN.test(`https://${bare}`) ? `https://${bare}` : bare
}

// Where the business is: city, address, and the exact spot, from a map link (the server reads it) or
// from where the owner is now. Every try ends in words right here, because the spot itself can't be seen.
export default function PlaceFields({ v, set, lang, onBusy }: { v: Place; set: (c: Partial<Place>) => void; lang: string; onBusy?: (busy: boolean) => void }) {
  const id = useId()
  const [note, setNote] = useState<Note | null>(null)
  const [busy, setBusy] = useState<'link' | 'here' | null>(null)
  const turn = useRef(0)
  useEffect(() => { onBusy?.(!!busy) }, [busy, onBusy])
  useEffect(() => () => { turn.current = -1 }, [])
  const placed = v.latitude != null && v.longitude != null

  // Only the newest try counts.
  async function run(what: 'link' | 'here', find: () => Promise<[Note, Partial<Place>?]>) {
    const mine = ++turn.current
    setBusy(what)
    setNote(null)
    const [said, found] = await find()
    if (turn.current !== mine) return
    if (found) set(found)
    setBusy(null)
    setNote(said)
  }
  function link(text: string) {
    const url = linkIn(text)
    if (url === v.mapUrl) return
    // A new link is a new place: the old spot must not stay behind it.
    set(url ? { mapUrl: url, latitude: null, longitude: null } : { mapUrl: '' })
    if (!KNOWN.test(url)) { turn.current++; setBusy(null); setNote(url.length > 7 ? 'notMap' : null); return }
    void run('link', async () => {
      try {
        const { data } = await api.get<{ latitude: number | null; longitude: number | null }>('/admin/map-point', { params: { url } })
        return data.latitude === null ? ['noPoint'] : ['link', data]
      } catch { return ['noPoint'] }
    })
  }
  const here = () => run('here', () => new Promise((done) => {
    if (!navigator.geolocation) { done(['fail']); return }
    navigator.geolocation.getCurrentPosition(
      // An old link may lead somewhere else, so it goes.
      (at) => done(['here', { latitude: +at.coords.latitude.toFixed(6), longitude: +at.coords.longitude.toFixed(6), mapUrl: '' }]),
      (err) => done([err.code === err.PERMISSION_DENIED ? 'refused' : 'fail']),
      { enableHighAccuracy: true, timeout: 15_000 })
  }))
  const good = note === 'link' || note === 'here' || (!note && placed)
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={`${id}c`} className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'city')}</label>
        <input id={`${id}c`} dir="auto" value={v.city} placeholder={t(lang, 'cityPlaceholder')} onChange={(e) => set({ city: e.target.value })} className={INPUT} />
      </div>
      <div>
        <label htmlFor={`${id}a`} className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'addressLine')}</label>
        <input id={`${id}a`} dir="auto" value={v.addressLine} onChange={(e) => set({ addressLine: e.target.value })} className={INPUT} />
      </div>
      <div>
        <label htmlFor={`${id}m`} className="block text-sm font-medium text-ink mb-1.5">{t(lang, 'placeLink')}</label>
        <input id={`${id}m`} dir="ltr" value={v.mapUrl} placeholder={t(lang, 'mapUrlPlaceholder')} onChange={(e) => link(e.target.value)} className={INPUT} />
        <p className="text-muted text-xs mt-1">{t(lang, 'placeLinkH')}</p>
      </div>
      <div>
        <button type="button" disabled={!!busy} onClick={() => void here()} className={SECONDARY}>📍 {t(lang, 'spotUse')}</button>
        {(busy || note || placed) && (
          <div role="status" className="mt-3 bg-cream border border-line rounded-lg px-3 py-2.5 text-sm text-ink">
            <p>{!busy && (good ? '✓ ' : '⚠️ ')}{t(lang, busy === 'link' ? 'placeLinkWait' : busy ? 'nearWait' : note ? TEXT[note] : 'spotSet')}</p>
            {!busy && placed && (
              <div className="flex flex-wrap gap-4 mt-1.5">
                <a href={`https://www.google.com/maps/search/?api=1&query=${v.latitude},${v.longitude}`} target="_blank" rel="noreferrer" className={LINK}>{t(lang, 'placeSee')}</a>
                <button type="button" onClick={() => { setNote(null); set({ latitude: null, longitude: null }) }} className={LINK}>{t(lang, 'spotDel')}</button>
              </div>
            )}
          </div>
        )}
        <p className="text-muted text-xs mt-2">{t(lang, 'spotH')}</p>
      </div>
    </div>
  )
}
