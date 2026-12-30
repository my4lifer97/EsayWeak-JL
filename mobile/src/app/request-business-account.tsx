import { RequestAccount } from '../owner/Auth'
import { page } from '../shell'

export default page('owner', RequestAccount, { open: true })
