import { Fragment } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import { t } from '../lib/i18n'
import Icon from './icons'
import { tr } from './strings'
import { LangPill, Logo, ThemeBtn, useAppLang } from './ui'
import { isRtl, lastSide } from './util'

// The first page: customer or business owner. Someone already signed in goes straight to the side
// they used last.
export default function Start() {
  const { lang, setLang } = useAppLang('customer')
  const customer = useCustomerAuth().isAuthenticated
  const { isAuthenticated: owner, setLang: setOwnerLang } = useAuth()
  const navigate = useNavigate()
  // The language read here carries on to the owner's sign-in.
  function go(to: string) { if (!owner) setOwnerLang(lang); void navigate(to) }
  const side = lastSide()
  if (side === 'customer' && customer) return <Navigate to="/account/home" replace />
  if (side === 'owner' && owner) return <Navigate to="/admin/dashboard" replace />

  const sides = [
    ['user', 'iCust', 'iCustS', customer ? '/account/home' : '/login'],
    ['shop', 'iOwn', 'iOwnS', owner ? '/admin/dashboard' : '/admin/login'],
  ] as const
  return (
    <div className="a-app flex flex-col px-5" dir={isRtl(lang) ? 'rtl' : 'ltr'} style={{ paddingTop: 'calc(12px + var(--sat))', paddingBottom: 'calc(18px + var(--sab))' }}>
      <div className="flex justify-between"><LangPill value={lang} onChange={setLang} /><ThemeBtn lang={lang} /></div>
      <div className="my-auto py-8 flex flex-col items-center text-center">
        <span className="a-ring logo"><Logo s={74} /></span>
        <h1 className="m-0 mt-5 text-[30px] leading-tight font-bold">{tr(lang, 'startT')}</h1>
        <p className="m-0 mt-1.5 text-[17px] text-muted">{tr(lang, 'startS')}</p>
      </div>
      <div className="flex flex-col gap-3">
        {sides.map(([icon, title, sub, to], i) => (
          <button key={to} type="button" className={`a-side-card ${i === 0 ? 'main' : ''}`} onClick={() => go(to)}>
            <span className="sign"><Icon n={icon} s={28} /></span>
            <span className="flex-1"><span className="block text-[19px] font-bold">{tr(lang, title)}</span><span className="block text-sm leading-snug mt-1">{tr(lang, sub)}</span></span>
            <Icon n="next" s={20} flip />
          </button>
        ))}
      </div>
      <p className="m-0 pt-4 text-center text-[13px] leading-normal text-muted"><Consent lang={lang} /> <Link to={`/accessibility?lang=${lang}`} className="underline" style={{ color: 'inherit' }}>{t(lang, 'legalAccessibility')}</Link></p>
    </div>
  )
}

// The website's consent sentence, with its links in the colour around them.
export function Consent({ lang }: { lang: string }) {
  return t(lang, 'consentNotice').split(/(\{terms\}|\{privacy\})/).map((part, i) =>
    part === '{terms}' || part === '{privacy}'
      ? <Link key={i} to={`${part === '{terms}' ? '/terms' : '/privacy'}?lang=${lang}`} className="underline" style={{ color: 'inherit' }}>{t(lang, part === '{terms}' ? 'legalTerms' : 'legalPrivacy')}</Link>
      : <Fragment key={i}>{part}</Fragment>)
}
