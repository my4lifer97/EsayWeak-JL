import { API_URL } from './config'

// Photos come from the server as addresses without its name.
export function mediaUrl(path: string | null | undefined): string {
  if (!path) return ''
  return /^(https?:|blob:|data:|file:|content:|ph:)/.test(path) ? path : `${API_URL}${path}`
}
