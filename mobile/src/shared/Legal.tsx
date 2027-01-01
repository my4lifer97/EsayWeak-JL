import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import { Body, Head, Row, Screen, useColors, useGo, V } from '../kit/ui'
import { tr } from '../strings'
import type { Side } from '../util'

// The three legal pages behind one row of the profile and of the settings.
export default function Legal({ side }: { side: Side }) {
  const owner = useAuth().language, customer = useCustomerAuth().language, lang = side === 'owner' ? owner : customer
  const go = useGo(), C = useColors()
  return (
    <Screen head={<Head lang={lang} back={side === 'owner' ? '/admin/settings' : '/account/me'} title={tr(lang, 'legalT')} />}>
      <Body>
        <V c="a-rows">
          <Row icon="doc" tile={C.blue} title={tr(lang, 'legalTerms')} sub={tr(lang, 'subTerms')} onPress={() => go(`/terms?lang=${lang}`)} />
          <Row icon="lock" tile={C.pink} title={tr(lang, 'legalPrivacy')} sub={tr(lang, 'subPriv')} onPress={() => go(`/privacy?lang=${lang}`)} />
          <Row icon="help" tile={C.gold} title={tr(lang, 'legalAccessibility')} sub={tr(lang, 'subAcc')} onPress={() => go(`/accessibility?lang=${lang}`)} />
        </V>
      </Body>
    </Screen>
  )
}
