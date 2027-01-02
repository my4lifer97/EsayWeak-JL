import { useState } from 'react'
import { Link } from 'react-router-dom'
import { t } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'

// The photos and videos a business shares in the app. `moreUrls`: the photos and videos after `url`, when a post has several.
export type Post = { id: string; isVideo: boolean; url: string; moreUrls?: string[] | null; coverUrl: string | null; caption: string | null; createdAt: string }

// The server keeps every video under one of these endings.
const isVideoUrl = (url: string) => /\.(mp4|webm)$/i.test(url)
const nameOf = (p: Post, lang: string) => p.caption || t(lang, p.isVideo ? 'postVideo' : 'postPhoto')

export function PostGrid({ posts, slug, lang }: { posts: Post[]; slug: string; lang: string }) {
  return (
    <div className="grid grid-cols-3 gap-1 rounded-2xl overflow-hidden">
      {posts.map((p) => (
        <Link key={p.id} to={`/${slug}?post=${p.id}`} aria-label={nameOf(p, lang)} className="relative block aspect-[4/5] bg-surface">
          {p.isVideo && !p.coverUrl
            ? <video src={`${mediaUrl(p.url)}#t=0.1`} preload="metadata" muted playsInline className="w-full h-full object-cover" />
            : <img src={mediaUrl(p.coverUrl ?? p.url)} alt="" loading="lazy" className="w-full h-full object-cover" />}
          {p.isVideo && <span aria-hidden className="absolute top-1.5 end-1.5 rounded-full bg-black/50 text-white text-xs px-2 py-1">▶</span>}
        </Link>
      ))}
    </div>
  )
}

export function PostCard({ post: p, slug, name, logo, lang }: { post: Post; slug: string; name: string; logo: string | null; lang: string }) {
  const locale = lang === 'AR' ? 'ar' : lang === 'HE' ? 'he' : 'en'
  return (
    <article className="bg-surface border border-line rounded-2xl overflow-hidden">
      <Link to={`/${slug}`} className="flex items-center gap-3 p-3">
        {logo ? <img src={mediaUrl(logo)} alt="" className="w-11 h-11 rounded-full object-cover border border-line" />
          : <span aria-hidden className="w-11 h-11 rounded-full bg-coral-tint text-coral-dark font-bold flex items-center justify-center">{[...name][0]}</span>}
        <span className="min-w-0">
          <span className="block font-semibold text-ink wrap-anywhere"><bdi>{name}</bdi></span>
          <span className="block text-muted text-xs">{new Date(p.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'long' })}</span>
        </span>
      </Link>
      <PostMedia post={p} lang={lang} />
      {p.caption && <p className="p-3 text-ink text-[15px] whitespace-pre-line wrap-anywhere"><bdi className="font-semibold">{name}</bdi>{': '}<bdi>{p.caption}</bdi></p>}
    </article>
  )
}

export function PostMedia({ post: p, lang }: { post: Post; lang: string }) {
  return p.isVideo && !p.moreUrls?.length
    ? <video src={mediaUrl(p.url)} poster={p.coverUrl ? mediaUrl(p.coverUrl) : undefined} controls playsInline aria-label={nameOf(p, lang)} className="w-full max-h-[65vh] bg-black" />
    : <Photos key={p.id} urls={[p.url, ...(p.moreUrls ?? [])]} cover={p.coverUrl} label={nameOf(p, lang)} lang={lang} />
}

// One photo, or several photos and videos side by side that are swiped (or reached with the dots). `cover`: the first video's still.
function Photos({ urls, cover, label, lang }: { urls: string[]; cover: string | null; label: string; lang: string }) {
  const [at, setAt] = useState(0), [row, setRow] = useState<HTMLDivElement | null>(null)
  if (urls.length === 1) return <img src={mediaUrl(urls[0])} alt={label} className="w-full max-h-[65vh] object-contain bg-black" />
  return (
    <div>
      {/* scrollLeft counts down from 0 in right-to-left pages. */}
      <div ref={setRow} onScroll={(e) => {
        const now = Math.round(Math.abs(e.currentTarget.scrollLeft) / e.currentTarget.clientWidth)
        // A video that was swiped away stops.
        if (now !== at) { e.currentTarget.querySelectorAll('video').forEach((v) => v.pause()); setAt(now) }
      }}
        className="flex overflow-x-auto snap-x snap-mandatory bg-black [scrollbar-width:none]">
        {urls.map((u, i) => {
          const look = { className: 'w-full shrink-0 snap-center h-[60vh] object-contain' }, name = `${label} (${i + 1}/${urls.length})`
          return isVideoUrl(u)
            ? <video key={u} src={`${mediaUrl(u)}#t=0.1`} poster={i === 0 && cover ? mediaUrl(cover) : undefined} preload="metadata" controls playsInline aria-label={name} {...look} />
            : <img key={u} src={mediaUrl(u)} alt={name} {...look} />
        })}
      </div>
      <div className="flex justify-center">
        {urls.map((u, i) => (
          <button key={u} aria-label={`${t(lang, isVideoUrl(u) ? 'postVideo' : 'postPhoto')} ${i + 1}`} aria-current={i === at} className="p-2"
            onClick={() => row?.children[i]?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })}>
            <span className={`block w-2 h-2 rounded-full ${i === at ? 'bg-coral' : 'bg-line'}`} />
          </button>
        ))}
      </div>
    </div>
  )
}
