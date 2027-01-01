import { Redirect } from 'expo-router'
import { useQ } from '../../kit/ui'

// From a comment's notification: that post, with its comments open.
export default function Page() {
  const id = useQ().comments
  return <Redirect href={`/admin/business?tab=posts${id ? `&comments=${encodeURIComponent(id)}` : ''}`} />
}
