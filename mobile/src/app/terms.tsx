import { legal } from '../customer/Links'
import { page } from '../shell'

export default page('customer', legal('terms'), { open: true })
