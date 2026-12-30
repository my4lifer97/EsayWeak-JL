import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator } from 'react-native'
import { B, Field, Icon, T, useColors, V } from '../kit/ui'
import { openInItsApp, openPhoneSettings } from '../lib/native'
import { tr, type AnyKey } from '../strings'
import { Refused, whereAmI } from '../where'
import type { Settings } from './data'
import { isMapLink, linkIn, pointOf } from './mapLink'

type Note = 'link' | 'here' | 'noPoint' | 'notMap' | 'fail' | 'refused'
const TEXT: Record<Note, AnyKey> = { link: 'placeByLink', here: 'placeByHere', noPoint: 'placeNoPoint', notMap: 'placeNotMap', fail: 'spotFail', refused: 'placeRefused' }

// Where the business is: city, address, and the exact spot, from a map link or from where the phone is now.
// Every try ends in words right here, because the point itself can't be seen.
export default function PlaceFields({ v, set, lang, onBusy }: { v: Settings; set: (c: Partial<Settings>) => void; lang: string; onBusy?: (busy: boolean) => void }) {
  const C = useColors()
  const [note, setNote] = useState<Note | null>(null), [busy, setBusy] = useState<'link' | 'here' | null>(null)
  const turn = useRef(0)
  useEffect(() => { onBusy?.(!!busy) }, [busy, onBusy])
  useEffect(() => () => { turn.current = -1 }, [])
  const known = v.latitude !== undefined, placed = v.latitude != null && v.longitude != null

  // Only the newest try counts.
  async function run(what: 'link' | 'here', find: () => Promise<Note>) {
    const mine = ++turn.current
    setBusy(what); setNote(null)
    const said = await find()
    if (turn.current === mine) { setBusy(null); setNote(said) }
  }
  function link(text: string) {
    const url = linkIn(text)
    // A new link is a new place: the old spot must not stay behind it.
    set(url && known ? { mapUrl: url, latitude: null, longitude: null } : { mapUrl: url })
    if (!isMapLink(url)) { turn.current++; setBusy(null); setNote(url.length > 7 ? 'notMap' : null); return }
    if (!known) return
    const mine = turn.current + 1
    void run('link', async () => {
      const at = await pointOf(url)
      if (at && turn.current === mine) set({ latitude: at.lat, longitude: at.lng })
      return at ? 'link' : 'noPoint'
    })
  }
  function here() {
    const mine = turn.current + 1
    void run('here', async () => {
      try {
        const at = await whereAmI(true)
        // An old link may lead somewhere else, so it goes.
        if (turn.current === mine) set({ latitude: at.lat, longitude: at.lng, mapUrl: null })
        return 'here'
      } catch (err) { return err instanceof Refused ? 'refused' : 'fail' }
    })
  }
  const good = note === 'link' || note === 'here'
  return (
    <>
      <Field label={tr(lang, 'city')} value={v.city ?? ''} placeholder={tr(lang, 'cityPlaceholder')} onChange={(city) => set({ city })} />
      <Field label={tr(lang, 'addressLine')} value={v.addressLine ?? ''} onChange={(addressLine) => set({ addressLine })} />
      <Field label={tr(lang, 'placeLink')} hint={tr(lang, 'placeLinkH')} kind="url" ltr value={v.mapUrl ?? ''} placeholder="https://maps.app.goo.gl/..." onChange={link} />
      {known && (
        <>
          <B c="a-btn soft" disabled={!!busy} onPress={here}><Icon n="pin" s={18} />{tr(lang, 'spotUse')}</B>
          {(busy || note || placed) && (
            <V c="rounded-[18px] bg-up px-4 py-3 gap-1" role="status" aria-live="polite">
              <V c="flex items-center gap-3">
                {busy ? <ActivityIndicator color={C.ac} /> : <Icon n={good || (!note && placed) ? 'check' : 'help'} s={20} color={good || (!note && placed) ? C.ok : C.ask} />}
                <T c="flex-1 text-[15px] font-medium">{tr(lang, busy === 'link' ? 'placeLinkWait' : busy ? 'nearWait' : note ? TEXT[note] : 'spotSet')}</T>
              </V>
              {!busy && note === 'refused' && <B c="a-btn link self-start" onPress={openPhoneSettings}>{tr(lang, 'openSettings')}</B>}
              {!busy && placed && (
                <V c="flex flex-wrap" s={{ columnGap: 18 }}>
                  <B c="a-btn link" onPress={() => openInItsApp(`https://www.google.com/maps/search/?api=1&query=${v.latitude},${v.longitude}`)}>{tr(lang, 'placeSee')}</B>
                  <B c="a-btn link" onPress={() => { setNote(null); set({ latitude: null, longitude: null }) }}>{tr(lang, 'spotDel')}</B>
                </V>
              )}
            </V>
          )}
          <T c="a-mu text-[13px]">{tr(lang, 'spotH')}</T>
        </>
      )}
    </>
  )
}
