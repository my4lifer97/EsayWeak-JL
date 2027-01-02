import { useSyncExternalStore } from 'react'

// A short word about what just happened, over any owner page: toast(text) from anywhere, shown by
// <Toaster /> in AdminLayout.
type Message = { text: string; bad: boolean } | null
let now: Message = null
let timer: ReturnType<typeof setTimeout> | undefined
const watchers = new Set<() => void>()

function show(next: Message) {
  now = next
  watchers.forEach((run) => run())
}

export function toast(text: string, bad = false) {
  clearTimeout(timer)
  show({ text, bad })
  timer = setTimeout(() => show(null), 5000)
}

export function Toaster() {
  const message = useSyncExternalStore((run) => { watchers.add(run); return () => { watchers.delete(run) } }, () => now)
  return message && (
    <div role="status" className={`fixed bottom-6 inset-x-4 sm:inset-x-auto sm:end-6 sm:max-w-md z-[70] text-white text-sm font-medium rounded-lg px-4 py-3 shadow-lg ${message.bad ? 'bg-red-600' : 'bg-emerald-600'}`}>
      {message.text}
    </div>
  )
}
