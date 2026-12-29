import { useAuth } from '../../lib/auth'
import { Nothing } from '../customer/parts'
import Icon from '../icons'
import { shareLink } from '../Pickers'
import { tr } from '../strings'
import { useSettings } from './data'
import { websiteUrl } from './Hub'

// What a page shared with the website says in the app while it has nothing yet: what it is for, and what to do.
export function NoReviews() {
  const { user, language: lang } = useAuth()
  const { data: s } = useSettings()
  return <Nothing icon="star" title={tr(lang, 'noReviews')} sub={tr(lang, 'revNoneS')}
    action={<button type="button" className="a-btn" onClick={(e) => shareLink(e.currentTarget, websiteUrl(user?.slug), s?.name ?? '')}><Icon n="share" s={18} />{tr(lang, 'sharePage')}</button>} />
}

export function NoSeries({ onAdd }: { onAdd: () => void }) {
  const { language: lang } = useAuth()
  return <Nothing icon="repeat" title={tr(lang, 'noSeriesYet')} sub={tr(lang, 'recNoneS')}
    action={<button type="button" className="a-btn" onClick={onAdd}><Icon n="plus" s={18} />{tr(lang, 'recAdd')}</button>} />
}
