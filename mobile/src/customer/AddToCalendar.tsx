import { B, Icon, Row, toast } from '../kit/ui'
import { itemName } from '../lib/i18n'
import { addToPhoneCalendar, hasPhoneCalendar } from '../lib/phoneCalendar'
import { tr } from '../strings'

// Puts a booking in the phone's calendar. Nothing at all where the phone has none to offer.
type Names = Parameters<typeof itemName>[0]
export function AddToCalendar({ date, start, end, item, business, place, lang, row }: { date: string; start: string; end?: string; item: Names; business: string; place?: string; lang: string; row?: boolean }) {
  if (!hasPhoneCalendar) return null
  const add = () => void addToPhoneCalendar({ date, start, end, title: `${itemName(item, lang)}, ${business}`, place }).catch(() => toast(tr(lang, 'calFail')))
  return row ? <Row icon="plus" title={tr(lang, 'calAdd')} onPress={add} /> : <B c="a-btn lg soft" onPress={add}><Icon n="cal" s={20} />{tr(lang, 'calAdd')}</B>
}
