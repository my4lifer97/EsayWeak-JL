import { useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { toast } from '../kit/ui'
import { FORM, toForm, type Picked } from '../shared/files'
import { tr } from '../strings'

// New posts on their way to the server. Each stands among the owner's posts with a small loading sign on it (owner,
// 2027-01-01), also after another screen was opened. One that failed stays, with its files, until it is sent again or removed.
export type Sending = { id: number; slug: string; files: Picked[]; cover?: Picked; caption: string; open: boolean; percent: number; failed: boolean }
let all: Sending[] = [], last = 0
const watchers = new Set<() => void>(), stops = new Map<number, AbortController>()
const watch = (run: () => void) => { watchers.add(run); return () => { watchers.delete(run) } }
const set = (next: Sending[]) => { all = next; watchers.forEach((run) => run()) }
const change = (id: number, to: Partial<Sending>) => set(all.map((x) => (x.id === id ? { ...x, ...to } : x)))
export const useSending = (slug: string) => useSyncExternalStore(watch, () => all, () => all).filter((x) => x.slug === slug)

export function sendPost(post: Omit<Sending, 'id' | 'percent' | 'failed'>, client: QueryClient, lang: string) {
  const id = ++last
  set([{ ...post, id, percent: 0, failed: false }, ...all])
  void send(id, client, lang)
}
export const sendAgain = (id: number, client: QueryClient, lang: string) => { change(id, { failed: false, percent: 0 }); void send(id, client, lang) }
export function dropSending(id: number) { stops.get(id)?.abort(); set(all.filter((x) => x.id !== id)) }

async function send(id: number, client: QueryClient, lang: string) {
  const post = all.find((x) => x.id === id)
  if (!post) return
  const { files, cover, caption, open } = post, size = files.reduce((sum, f) => sum + (f.size ?? 0), 0), stop = new AbortController()
  const refresh = () => { void client.invalidateQueries({ queryKey: ['business'] }); return client.invalidateQueries({ queryKey: ['posts'] }) }
  stops.set(id, stop)
  try {
    const form: Record<string, Picked | Picked[]> = { file: files[0], more: files.slice(1), ...(cover && { cover }) }
    await api.post('/admin/posts', await toForm(form, { caption, commentsOpen: String(open) }), {
      ...FORM, signal: stop.signal,
      onUploadProgress: (e) => { const percent = Math.min(100, Math.round((e.loaded / (e.total || size || e.loaded || 1)) * 100)); if (percent !== all.find((x) => x.id === id)?.percent) change(id, { percent }) },
    })
    // The real one is there before this one goes.
    await refresh().catch(() => {})
    if (!stop.signal.aborted) { dropSending(id); toast(tr(lang, 'postDone')) }
  } catch (err) {
    if (stop.signal.aborted) return
    change(id, { failed: true })
    toast(apiError(err) ?? tr(lang, 'postFailed'))
  } finally { if (stops.get(id) === stop) stops.delete(id) }
}
