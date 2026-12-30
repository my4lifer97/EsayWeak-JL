import Notifications from '../../../shared/Notifications'
import { page } from '../../../shell'

export default page('customer', () => <Notifications side="customer" />, { tabs: true })
