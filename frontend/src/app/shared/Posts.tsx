import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { formatDay } from '../../lib/dateLocale'
import { mediaUrl } from '../../lib/media'
import type { Post } from '../customer/data'
import Icon from '../icons'
import { tr } from '../strings'
import { Avatar, BackBtn, useBackCloses } from '../ui'

// The photos and videos of a business: three in a row, and one under the other once one is opened.
export function PostGrid({ posts, lang, onOpen, first }: { posts: Post[]; lang: string; onOpen: (id: string) => void; first?: ReactNode }) {
  return (
    <div className="a-posts">
      {first}
      {posts.map((p) => (
        <button key={p.id} type="button" aria-label={[tr(lang, p.isVideo ? 'postV' : 'postP'), p.caption].filter(Boolean).join(': ') + (p.pinned ? `, ${tr(lang, 'pinned')}` : '')} onClick={() => onOpen(p.id)}>
          {/* A video sent without a still shows its own first picture. */}
          {p.isVideo && !p.coverUrl ? <video src={`${mediaUrl(p.url)}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} />
            : <img src={mediaUrl(p.coverUrl ?? p.url)} alt="" loading="lazy" />}
          {p.pinned && <span className="sign start"><Icon n="tack" s={16} /></span>}
          {p.isVideo && <span className="sign"><Icon n="play" s={16} /></span>}
        </button>
      ))}
    </div>
  )
}

export function PostView({ posts, at, name, logo, lang, onClose, foot, tools }: {
  posts: Post[]; at: string; name: string; logo?: string | null; lang: string; onClose: () => void; foot?: ReactNode; tools?: (p: Post) => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [muted, setMuted] = useState(false)
  useBackCloses(onClose)
  useEffect(() => {
    box.current?.querySelector(`[data-post="${at}"]`)?.scrollIntoView?.()
    box.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return createPortal(
    <div className="a-view" role="dialog" aria-modal="true" aria-label={name}>
      <header className="a-head"><BackBtn lang={lang} onClick={onClose} /><h1>{name}</h1></header>
      <div ref={box} tabIndex={-1} className="feed" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
        {posts.map((p) => (
          <article key={p.id} data-post={p.id}>
            <div className="flex items-center gap-3 px-4 py-3"><Avatar name={name} url={logo} s={38} /><span className="flex-1 min-w-0"><b className="block font-semibold truncate">{name}</b><span className="block a-mu">{formatDay(new Date(p.createdAt), lang, 'short')}</span></span>{tools?.(p)}</div>
            {p.isVideo ? <Video post={p} lang={lang} muted={muted} onMute={() => setMuted(!muted)} /> : <img src={mediaUrl(p.url)} alt={p.caption ?? tr(lang, 'postP')} className="media" />}
            {p.caption && <p className="m-0 px-4 py-3 whitespace-pre-wrap wrap-anywhere" dir="auto">{p.caption}</p>}
          </article>
        ))}
      </div>
      {foot && <div className="foot">{foot}</div>}
    </div>, document.querySelector('.a-app') ?? document.body)
}

// Plays while it is on the screen and stops when scrolled away. The app's own buttons, not the phone's player.
function Video({ post, lang, muted, onMute }: { post: Post; lang: string; muted: boolean; onMute: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [done, setDone] = useState(0)
  useEffect(() => {
    const el = video.current
    if (!el || !('IntersectionObserver' in window)) return
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.play().catch(() => {}); else el.pause() }, { threshold: 0.6 })
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  function toggle() { const el = video.current; if (el) { if (el.paused) el.play().catch(() => {}); else el.pause() } }
  return (
    <div className="media a-video">
      <video ref={video} src={mediaUrl(post.url)} poster={post.coverUrl ? mediaUrl(post.coverUrl) : undefined} muted={muted} loop playsInline preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(e) => setDone(e.currentTarget.currentTime / (e.currentTarget.duration || 1))} />
      <button type="button" className="hit" aria-label={tr(lang, playing ? 'pauseW' : 'playW')} onClick={toggle}>{!playing && <span><Icon n="play" s={34} /></span>}</button>
      <button type="button" className="mute" aria-label={tr(lang, muted ? 'soundOn' : 'soundOff')} onClick={onMute}><Icon n={muted ? 'mute' : 'sound'} s={20} /></button>
      <i style={{ transform: `scaleX(${done})` }} />
    </div>
  )
}
