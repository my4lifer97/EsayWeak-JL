import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './icons'
import { tr } from './strings'

const ARRIVED = 'app-push'
export interface Arrived { title: string; text: string; url?: string }
export const showArrived = (note: Arrived) => window.dispatchEvent(new CustomEvent(ARRIVED, { detail: note }))

// Two short notes, for an owner whose phone lies open on the counter.
function chime() {
  try {
    const audio = new AudioContext()
    for (const [at, pitch] of [[0, 784], [0.14, 1047]]) {
      const note = audio.createOscillator(), level = audio.createGain(), start = audio.currentTime + at
      note.frequency.value = pitch
      level.gain.setValueAtTime(0.0001, start)
      level.gain.exponentialRampToValueAtTime(0.25, start + 0.02)
      level.gain.exponentialRampToValueAtTime(0.0001, start + 0.3)
      note.connect(level).connect(audio.destination)
      note.start(start)
      note.stop(start + 0.32)
    }
    setTimeout(() => void audio.close(), 1000)
  } catch { /* no sound on this phone */ }
}

// A notification that arrives while the app is open. The app shows it itself: Android stays silent
// about the second one in a row, when it puts them in one group.
export function PushBanner() {
  const navigate = useNavigate()
  const [note, setNote] = useState<Arrived | null>(null)
  useEffect(() => {
    let timer = 0
    const show = (e: Event) => {
      const next = (e as CustomEvent<Arrived>).detail
      // The open chat already shows its new message.
      if (next.url === window.location.pathname) return
      setNote(next)
      chime()
      clearTimeout(timer)
      timer = window.setTimeout(() => setNote(null), 8000)
    }
    window.addEventListener(ARRIVED, show)
    return () => { window.removeEventListener(ARRIVED, show); clearTimeout(timer) }
  }, [])
  function open() { setNote(null); if (note?.url) navigate(note.url) }
  return (
    <div role="status" aria-live="polite">
      {note && (
        <div className="a-pushed">
          <button type="button" className="go" onClick={open}>
            <Icon n="bell" s={22} />
            <span className="min-w-0"><b dir="auto">{note.title}</b><span dir="auto">{note.text}</span></span>
          </button>
          <button type="button" className="a-ic" aria-label={tr(document.documentElement.lang.toUpperCase(), 'close')} onClick={() => setNote(null)}><Icon n="x" /></button>
        </div>
      )}
    </div>
  )
}
