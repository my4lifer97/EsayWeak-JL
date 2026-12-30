import Notifications from '../../../shared/Notifications'
import { page } from '../../../shell'

export default page('owner', () => <Notifications side="owner" />, { tabs: true })
