import { Platform } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { API_URL } from '../lib/config'
import { getToken } from '../lib/store'
import type { Side } from '../util'

// Sound and contacts come from packages added after the first version. An app started before they were
// installed goes on without them, instead of not opening at all.
export const Audio = (() => { try { return require('expo-audio') as typeof import('expo-audio') } catch { return null } })()
export const Contacts = (() => { if (Platform.OS === 'web') return null; try { return require('expo-contacts/legacy') as typeof import('expo-contacts/legacy') } catch { return null } })()

const KINDS: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/3gpp': '3gp', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm' }
// What this phone can play itself; the rest opens like a document.
export const plays = (type: string) => type in KINDS && (type.startsWith('video/') || !!Audio) && !(Platform.OS === 'ios' && /webm|ogg/.test(type))

export const signedIn = (url: string, side: Side) => ({ uri: `${API_URL}/api${url}`, headers: { Authorization: `Bearer ${getToken(side === 'owner' ? 'token' : 'customerToken')}` } })

const here = new Map<string, Promise<string>>()
// A sound or a video is brought to the phone once, the first time it is played.
export function bring(id: string, type: string, url: string, side: Side): Promise<string> {
  const known = here.get(id)
  if (known) return known
  const from = signedIn(url, side)
  async function get() {
    if (Platform.OS === 'web') {
      const answer = await fetch(from.uri, { headers: from.headers })
      if (!answer.ok) throw new Error(String(answer.status))
      return URL.createObjectURL(await answer.blob())
    }
    const to = new File(Paths.cache, `chat-${id}.${KINDS[type] ?? 'bin'}`)
    if (to.exists && to.size) return to.uri
    return (await File.downloadFileAsync(from.uri, to, { headers: from.headers, idempotent: true })).uri
  }
  const got = get()
  here.set(id, got)
  got.catch(() => here.delete(id))
  return got
}

export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
// Without its ending, which is said beside it: ".pdf" after a Hebrew name jumps to its other side.
export const bareName = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '')
export const kindOf = (name: string) => /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toUpperCase()
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

// A voice message carries its length in its name: the player knows it only after the sound was fetched.
export const voiceName = (seconds: number, end: string) => `voice-${Math.max(1, Math.round(seconds))}.${end}`
export const voiceLength = (name: string) => Number(/^voice-(\d{1,4})\./.exec(name)?.[1] ?? 0)

// A place is a message that is only a map address, so it also works where this card is not known.
export const placeText = (p: { lat: number; lng: number }) => `https://maps.google.com/?q=${p.lat},${p.lng}`
export function placeIn(text: string) {
  const m = /^https:\/\/maps\.google\.com\/\?q=(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(text)
  return m ? { latitude: Number(m[1]), longitude: Number(m[2]) } : null
}

export const CONTACT = 'text/vcard'
export function vcard(name: string, phones: string[]) {
  const safe = (x: string) => x.replace(/[\\,;]/g, '\\$&').replace(/\s+/g, ' ')
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:${safe(name)};;;;`, `FN:${safe(name)}`, ...phones.map((p) => `TEL;TYPE=CELL:${p.replace(/[^\d+*#]/g, '')}`), 'END:VCARD', ''].join('\r\n')
}
