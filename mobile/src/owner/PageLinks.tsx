import { B, Field, ltr } from '../kit/ui'
import { toAsciiDigits } from '../lib/digits'
import { openInItsApp } from '../lib/native'
import { tr } from '../strings'

// The WhatsApp and Instagram buttons of the business page: what to write, and a button that opens what a customer will see.

function whatsOf(text: string) {
  const all = toAsciiDigits(text).replace(/\D/g, '').replace(/^00/, '')
  const full = all.startsWith('0') ? `972${all.slice(1)}` : all
  return full.length >= 11 ? full : null
}
// "@name", "name" or a link to the profile, as the server reads it.
const instaOf = (text: string) => /^(?:(?:https?:\/\/)?(?:www\.)?instagram\.com\/|@)?([a-z0-9._]{1,30})\/?(?:\?.*)?$/i.exec(text.trim())?.[1] ?? null

type Props = { lang: string; value: string | null | undefined; onChange: (v: string) => void; autoFocus?: boolean }
export function WhatsField({ lang, value, onChange, autoFocus }: Props) {
  const to = whatsOf(value ?? '')
  return (
    <>
      <Field label={tr(lang, 'waPublic')} hint={tr(lang, 'waPublicH')} kind="tel" ltr autoFocus={autoFocus} placeholder="0501234567" value={value ?? ''} onChange={onChange} />
      {to && <B c="a-btn link self-start" onPress={() => openInItsApp(`https://wa.me/${to}`)}>{tr(lang, 'tryIt')} {ltr(`+${to}`)}</B>}
    </>
  )
}
export function InstaField({ lang, value, onChange, autoFocus }: Props) {
  const name = instaOf(value ?? '')
  return (
    <>
      <Field label={tr(lang, 'instaName')} hint={tr(lang, 'instaH')} ltr autoFocus={autoFocus} autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder="my.business" value={value ?? ''} onChange={onChange} />
      {name && <B c="a-btn link self-start" onPress={() => openInItsApp(`https://www.instagram.com/${encodeURIComponent(name)}/`)}>{tr(lang, 'tryIt')} {ltr(`@${name}`)}</B>}
    </>
  )
}
