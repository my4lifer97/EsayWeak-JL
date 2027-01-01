import { View } from 'react-native'
import { itemName } from '../lib/i18n'
import { formatPrice } from '../lib/price'
import { B, ltr, StatusBadge, T, useColors, useGo, V } from '../kit/ui'
import { dayName } from '../util'
import { Thumb } from './art'
import { useBusiness, type Appointment } from './data'

// Bookings on one line of time: when, a picture, what and where (`here`: on that business's own page).
export function Visits({ rows, lang, here }: { rows: Appointment[]; lang: string; here?: boolean }) {
  const C = useColors()
  return (
    <View>
      <View style={{ position: 'absolute', top: 24, bottom: 24, start: 6, width: 1.5, backgroundColor: C.rule }} />
      {rows.map((a) => <Visit key={a.id} a={a} lang={lang} here={here} />)}
    </View>
  )
}
export function Dot({ color }: { color: string }) {
  const C = useColors()
  return <View style={{ position: 'absolute', start: 0, width: 13, height: 13, borderRadius: 7, backgroundColor: C.bg, borderWidth: 2.5, borderColor: color }} />
}
function Visit({ a, lang, here }: { a: Appointment; lang: string; here?: boolean }) {
  const go = useGo(), C = useColors()
  const { data: b } = useBusiness(a.businessSlug)
  const off = a.status === 'CANCELLED'
  return (
    <B c="flex items-center gap-3 py-2" s={{ minHeight: 84, paddingStart: 26 }} onPress={() => go(`/account/bookings/${a.id}`)}>
      <Dot color={off ? C.red : a.status === 'COMPLETED' ? '#3f8a4d' : C.accent} />
      <V c="text-sm" s={{ width: 68, flexShrink: 0 }}><T>{dayName(a.date, lang).split(/[,،]/)[0]}</T><T c="font-semibold">{ltr(`${a.date.slice(8, 10)}/${a.date.slice(5, 7)}`)}</T><T c="a-ac">{ltr(a.startTime)}</T></V>
      <Thumb item={{ photo: a.item.photo, galleryPhotos: a.item.galleryPhotos ?? [] }} type={b?.businessTypeKey} n={a.item.id.charCodeAt(0)} mark={26} />
      <V c="flex-1"><T c={`font-semibold ${off ? 'line-through' : ''}`}>{itemName(a.item, lang)}</T>{!here && <T c="a-mu">{a.businessName}</T>}
        {a.status !== 'COMPLETED' && <V c="mt-1"><StatusBadge lang={lang} status={a.status} /></V>}</V>
      {a.item.price !== null && <T c="a-ac font-semibold flex-none">{ltr(formatPrice(a.item.price))}</T>}
    </B>
  )
}
