import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import Svg, { Path } from 'react-native-svg'
import { mediaUrl } from '../lib/media'
import { Icon, useColors, type IconName } from '../kit/ui'
import type { Item } from './data'
import { pictureOf, type Picture } from './pictures'

// Pictures drawn from the trade itself. They must suit any trade, so nothing here is about hair, nails or teeth.
export function markFor(type: string | null | undefined): IconName {
  if (/barber|hair/.test(type ?? '')) return 'cut'
  if (/beauty|nail|spa|makeup|cosmet|brow|lash|tattoo/.test(type ?? '')) return 'glow'
  if (/clinic|medical|dent|physio|therap|doctor|health/.test(type ?? '')) return 'care'
  if (/^pet|vet/.test(type ?? '')) return 'paw'
  if (/^car\b|garage/.test(type ?? '')) return 'car'
  if (/fitness|gym|sport/.test(type ?? '')) return 'fit'
  if (/lesson|tutor|school/.test(type ?? '')) return 'book'
  if (/repair|clean|home/.test(type ?? '')) return 'tool'
  if (/photo/.test(type ?? '')) return 'cam'
  if (/consult|law|account/.test(type ?? '')) return 'bag'
  return 'shop'
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (a: string, part: number, b: string) => { const y = rgb(b); return `rgb(${rgb(a).map((v, i) => Math.round(v * part + y[i] * (1 - part))).join(',')})` }
const art = '#19628f'
const SHADES: [string, string][] = [
  [mix(art, 0.74, '#ffffff'), mix(art, 0.62, '#000000')], [mix(art, 0.92, '#ffffff'), mix(art, 0.42, '#000000')],
  [mix(art, 0.58, '#a3a7ae'), mix(art, 0.5, '#101418')], [mix(art, 0.3, '#7d838b'), mix(art, 0.24, '#1c2026')],
]
const Shade = ({ n }: { n: number }) => <LinearGradient colors={SHADES[n % 4]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />

// A ready picture from the app's gallery, on the same card as the trades' signs. Fills what it is in.
export const ReadyArt = ({ p, s, ink = 0.8 }: { p: Picture & { n?: number }; s: number; ink?: number }) => (
  <View aria-hidden style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
    <Shade n={p.n ?? 0} />
    {/* In a box of its own: a browser draws a bare svg under the shade. */}
    <View><Svg width={s} height={s} viewBox="0 0 24 24" fill="none"><Path d={p.d} stroke={`rgba(255,255,255,${ink})`} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></Svg></View>
  </View>
)

// The picture chosen for the service, else the first photo of its gallery, or a drawn card with the trade's sign on it. Fills what it is in.
export function ItemArt({ item, type, n = 0, mark = 92, aside, ink }: { item?: Pick<Item, 'galleryPhotos' | 'photo'>; type?: string | null; n?: number; mark?: number; aside?: boolean; ink?: number }) {
  const [broken, setBroken] = useState<string | null>(null)
  const ready = pictureOf(item?.photo)
  if (ready) return <ReadyArt p={ready} s={mark} ink={ink} />
  const url = item?.photo && !item.photo.startsWith('art:') ? item.photo : item?.galleryPhotos?.[0]?.url
  if (url && broken !== url) return <Image source={mediaUrl(url)} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} onError={() => setBroken(url)} accessible={false} />
  return <View aria-hidden style={[StyleSheet.absoluteFill, { flexDirection: 'row', alignItems: 'center', justifyContent: aside ? 'flex-start' : 'center' }]}><Shade n={n} /><Icon n={markFor(type)} s={mark} color={`rgba(255,255,255,${ink ?? (aside ? 0.16 : 0.3)})`} /></View>
}
export const Thumb = (p: Parameters<typeof ItemArt>[0] & { s?: number }) => <View style={{ width: p.s ?? 54, height: p.s ?? 54, borderRadius: 16, overflow: 'hidden', flexShrink: 0 }}><ItemArt ink={0.8} {...p} /></View>

// The strip behind the logo: the owner's photo, or the trade's own sign, so a page looks finished before any photo is added.
export function Cover({ type, url }: { type?: string | null; url?: string | null }) {
  const C = useColors()
  const [broken, setBroken] = useState<string | null>(null)
  if (url && broken !== url) return (
    <View aria-hidden style={{ height: 150, borderRadius: 22, boxShadow: C.lift, backgroundColor: C.up }}>
      <Image source={mediaUrl(url)} style={[StyleSheet.absoluteFill, { borderRadius: 22 }]} contentFit="cover" transition={150} onError={() => setBroken(url)} accessible={false} />
    </View>
  )
  const n = [...(type ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 4
  return (
    <View aria-hidden style={{ height: 112, borderRadius: 22, boxShadow: C.lift }}>
      <View style={{ flex: 1, borderRadius: 22, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}><Shade n={n} />{[64, 104, 64].map((s, i) => <Icon key={i} n={markFor(type)} s={s} w={1.3} color="rgba(255,255,255,.3)" />)}</View>
    </View>
  )
}
