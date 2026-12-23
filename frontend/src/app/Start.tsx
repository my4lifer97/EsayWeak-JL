import { Fragment } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import { t } from '../lib/i18n'
import Icon, { type IconName } from './icons'
import { tr, type AppKey } from './strings'
import { LangPill, Links, Logo, useAppLang } from './ui'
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

  const choices: [AppKey, AppKey, IconName, string, React.CSSProperties][] = [
    ['iCust', 'iCustS', 'user', customer ? '/account/home' : '/login', { background: 'var(--accent)', color: 'var(--on-accent)' }],
    ['iOwn', 'iOwnS', 'shop', owner ? '/admin/dashboard' : '/admin/login', { background: 'var(--hero-dark)', color: '#f6f1ea' }],
  ]
  return (
    <div className="a-app a-hero flex flex-col" dir={isRtl(lang) ? 'rtl' : 'ltr'} style={{ padding: 'calc(18px + var(--sat)) 20px calc(26px + var(--sab))' }}>
      <Links />
      <div className="relative flex items-center gap-2">
        <Logo /><span className="flex-1 text-[21px] font-bold">Torlink</span>
        <LangPill value={lang} onChange={setLang} />
      </div>
      <div className="mt-auto pt-10 flex flex-col gap-3.5">
        <Logo s={84} />
        <h1 className="m-0 text-[34px] leading-[1.12] font-bold">{tr(lang, 'startT')}</h1>
        <p className="m-0 mb-2 text-[17px]" style={{ color: '#c9dedc' }}>{tr(lang, 'startS')}</p>
        {choices.map(([title, sub, icon, to, style]) => (
          <button key={title} type="button" onClick={() => go(to)} style={style} className="w-full rounded-[26px] p-5 flex items-center gap-4 text-start">
            <span className="w-[54px] h-[54px] rounded-[19px] shrink-0 flex items-center justify-center" style={{ background: 'rgb(0 0 0 / .14)' }}><Icon n={icon} s={28} /></span>
            <span className="flex-1"><span className="block text-[19px] font-bold">{tr(lang, title)}</span><span className="block text-sm leading-snug mt-1">{tr(lang, sub)}</span></span>
            <Icon n="next" s={20} flip />
          </button>
        ))}
        <p className="m-0 pt-1 px-1 text-[13px] leading-normal" style={{ color: '#c9dedc' }}><Consent lang={lang} /> <Link to={`/accessibility?lang=${lang}`} className="underline" style={{ color: 'inherit' }}>{t(lang, 'legalAccessibility')}</Link></p>
      </div>
    </div>
  )
}

// The website's consent sentence, with its links in the hero's own colours.
export function Consent({ lang }: { lang: string }) {
  return t(lang, 'consentNotice').split(/(\{terms\}|\{privacy\})/).map((part, i) =>
    part === '{terms}' || part === '{privacy}'
      ? <Link key={i} to={`${part === '{terms}' ? '/terms' : '/privacy'}?lang=${lang}`} className="underline" style={{ color: 'inherit' }}>{t(lang, part === '{terms}' ? 'legalTerms' : 'legalPrivacy')}</Link>
      : <Fragment key={i}>{part}</Fragment>)
}
