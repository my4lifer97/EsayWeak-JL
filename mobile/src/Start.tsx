import { Redirect, type Href } from 'expo-router'
import { ScrollView, View } from 'react-native'
import { useAuth } from './lib/auth'
import { useCustomerAuth } from './lib/customerAuth'
import { t } from './lib/i18n'
import { B, Icon, LangPill, Logo, T, ThemeBtn, useAppLang, useEnv, useGo, V } from './kit/ui'
import { tr } from './strings'
import { lastSide } from './util'

// The first page: customer or business owner. Someone already signed in goes straight to the side they used last.
export default function Start() {
  const { lang, setLang } = useAppLang('customer')
  const { sat, sab, focused } = useEnv()
  const customer = useCustomerAuth().isAuthenticated
  const { isAuthenticated: owner, setLang: setOwnerLang } = useAuth()
  const go = useGo()
  const side = lastSide()
  if (focused && side === 'customer' && customer) return <Redirect href={'/account/home' as Href} />
  if (focused && side === 'owner' && owner) return <Redirect href={'/admin/dashboard' as Href} />

  const sides = [['user', 'iCust', 'iCustS', customer ? '/account/home' : '/login'], ['shop', 'iOwn', 'iOwnS', owner ? '/admin/dashboard' : '/admin/login']] as const
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingTop: 12 + sat, paddingBottom: 18 + sab }}>
      <V c="flex justify-between"><LangPill value={lang} onChange={setLang} /><ThemeBtn lang={lang} /></V>
      <V c="my-auto py-8 items-center">
        <V c="a-ring logo"><Logo s={74} /></V>
        <T role="heading" c="mt-5 text-[30px] leading-tight font-bold text-center">{tr(lang, 'startT')}</T>
        <T c="mt-1.5 text-[17px] text-muted text-center">{tr(lang, 'startS')}</T>
      </V>
      <V c="gap-3">
        {sides.map(([icon, title, sub, to], i) => (
          // The language read here carries on to the owner's sign-in.
          <B key={to} c={`a-side ${i === 0 ? 'main' : ''}`} onPress={() => { if (!owner) setOwnerLang(lang); go(to) }}>
            <V c={`a-sign ${i === 0 ? '' : ''}`} s={{ width: 56, height: 56, flexShrink: 0, ...(i === 0 && { backgroundColor: 'transparent' }) }}><Badge main={i === 0} icon={icon} /></V>
            <View style={{ flex: 1 }}><T c="text-[19px] font-bold">{tr(lang, title)}</T><T c="text-sm leading-snug mt-1">{tr(lang, sub)}</T></View>
            <Icon n="next" s={20} flip />
          </B>
        ))}
      </V>
      <T c="pt-4 text-center text-[13px] leading-normal text-muted"><Consent lang={lang} /> <T c="underline" role="link" onPress={() => go(`/accessibility?lang=${lang}`)}>{t(lang, 'legalAccessibility')}</T></T>
    </ScrollView>
  )
}
function Badge({ main, icon }: { main: boolean; icon: 'user' | 'shop' }) {
  return <V c={main ? 'text-on' : 'a-ac'} s={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', ...(main && { backgroundColor: 'rgba(127,160,180,.25)' }) }}><Icon n={icon} s={28} /></V>
}

// The website's consent sentence. It stands inside a text, with its links in the colour around them.
export function Consent({ lang }: { lang: string }) {
  const go = useGo()
  return t(lang, 'consentNotice').split(/(\{terms\}|\{privacy\})/).map((part, i) =>
    part === '{terms}' || part === '{privacy}'
      ? <T key={i} c="underline" role="link" onPress={() => go(`${part === '{terms}' ? '/terms' : '/privacy'}?lang=${lang}`)}>{t(lang, part === '{terms}' ? 'legalTerms' : 'legalPrivacy')}</T>
      : part)
}
