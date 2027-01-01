import { useState } from 'react'
import { View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { B, Chips, Grid, Icon, Photo, Sheet, T, useColors, V } from '../kit/ui'
import { markFor, ReadyArt, Thumb } from '../customer/art'
import { PICTURES, pictureOf } from '../customer/pictures'
import { useFilePick, type Picked } from '../shared/files'
import { tr } from '../strings'

// What the owner chose for a service: a photo from the phone, one of the ready pictures, or none (null).
export type Pic = { file?: Picked; photo: string | null }
type Shown = { photo?: string | null; galleryPhotos: { id: string; url: string }[] }

const nameOf = (names: [string, string, string], lang: string) => names[lang === 'HE' ? 1 : lang === 'AR' ? 2 : 0]

// A service's picture, changed in its form: from the phone, or from the app's own gallery.
export function ServicePicture({ lang, type, n, now, value, onChange }: { lang: string; type?: string | null; n: number; now: Shown; value?: Pic; onChange: (p: Pic) => void }) {
  const [gallery, setGallery] = useState(false)
  const [pick, menu] = useFilePick(lang, (file) => onChange({ file, photo: file.uri }), { label: tr(lang, 'svcPic') })
  const photo = value ? value.photo : now.photo
  return (
    <View>
      <T c="a-label">{tr(lang, 'svcPic')}</T>
      <V c="flex items-center gap-3.5">
        <View>
          <Thumb item={{ photo, galleryPhotos: now.galleryPhotos }} type={type} n={n} s={98} mark={42} />
          {!!photo && <B c="a-shade" s={{ position: 'absolute', top: 5, end: 5, width: 34, height: 34 }} hitSlop={6} label={`${tr(lang, 'delete')}: ${tr(lang, 'svcPic')}`} onPress={() => onChange({ photo: null })}><Icon n="x" s={16} /></B>}
        </View>
        <V c="flex-1 gap-2.5">
          <B c="a-btn soft" onPress={() => setGallery(true)}><Icon n="grid" s={18} />{tr(lang, 'readyPics')}</B>
          <B c="a-btn soft" onPress={pick}><Icon n="cam" s={18} />{tr(lang, 'fromPhone')}</B>
        </V>
      </V>
      {menu}
      {gallery && <Gallery lang={lang} type={type} photo={photo} onClose={() => setGallery(false)} onPick={(p) => { onChange({ photo: p }); setGallery(false) }} />}
    </View>
  )
}

const GROUP: Record<string, string> = { cut: 'hair', glow: 'beauty', care: 'health', paw: 'pets', car: 'car', fit: 'fitness', book: 'lessons', tool: 'home', cam: 'photo', bag: 'office' }

// Every ready picture, a kind at a time, opening on the one chosen or on the owner's own trade.
function Gallery({ lang, type, photo, onPick, onClose }: { lang: string; type?: string | null; photo?: string | null; onPick: (photo: string) => void; onClose: () => void }) {
  // Added by Torlink itself, on the website's admin pages.
  const { data: added = [] } = useQuery<{ id: string; url: string }[]>({ queryKey: ['ready-pictures'], queryFn: () => api.get('/admin/ready-pictures').then((r) => r.data) })
  const [chosen, setChosen] = useState<string | null>(null)
  const mine = PICTURES.find((g) => g.items.some((p) => `art:${p.key}` === photo))?.key ?? (/spa|massage/.test(type ?? '') ? 'spa' : GROUP[markFor(type)] ?? 'general')
  const at = chosen ?? (added.some((p) => p.url === photo) ? 'added' : mine)
  const first = PICTURES.find((g) => g.key === mine)!
  const groups = [first, ...PICTURES.filter((g) => g !== first)]
  const C = useColors()
  const tile = { width: '100%', aspectRatio: 1, borderRadius: 16, overflow: 'hidden' } as const
  const ring = (on: boolean) => ({ padding: 3, borderRadius: 19, borderWidth: 2.5, borderColor: 'transparent', ...(on && { borderColor: C.accent }) })
  return (
    <Sheet title={tr(lang, 'readyPics')} onClose={onClose}>
      <Chips>
        {groups.flatMap((g, i) => [
          <B key={g.key} c="a-chip" on={at === g.key} onPress={() => setChosen(g.key)}>{nameOf(g.names, lang)}</B>,
          // Right after the owner's own trade, where it is seen.
          ...(i === 0 && added.length > 0 ? [<B key="added" c="a-chip" on={at === 'added'} onPress={() => setChosen('added')}>{tr(lang, 'morePics')}</B>] : []),
        ])}
      </Chips>
      {/* The same height for every kind, so the chips stay where they are. */}
      <View style={{ minHeight: 440 }}>
        <Grid n={4} gap={6}>
          {at === 'added'
            ? added.map((p, i) => <B key={p.id} s={ring(p.url === photo)} on={p.url === photo} label={`${tr(lang, 'morePics')} ${i + 1}`} onPress={() => onPick(p.url)}><View style={tile}><Photo url={p.url} /></View></B>)
            : PICTURES.find((g) => g.key === at)!.items.map((p) => {
                const key = `art:${p.key}`
                return <B key={p.key} s={ring(key === photo)} on={key === photo} label={nameOf(p.names, lang)} onPress={() => onPick(key)}><View style={tile}><ReadyArt p={pictureOf(key)!} s={38} /></View></B>
              })}
        </Grid>
      </View>
    </Sheet>
  )
}
