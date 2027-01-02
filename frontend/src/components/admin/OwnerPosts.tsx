import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { format, isToday } from 'date-fns'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { dateLocale } from '../../lib/dateLocale'
import { t } from '../../lib/i18n'
import { mediaUrl } from '../../lib/media'
import { PHOTO_TYPES, smallPhoto, VIDEO_TYPES, videoStill } from '../../lib/photo'
import { useConfirmDialog } from '../ConfirmDialog'
import { PostMedia } from '../customer/BusinessPosts'
import { useBlock, useOwnerSettings, useOwnPosts, useSaveSettings, type OwnerPost } from './ownerData'
import { toast } from './toast'
import { Avatar, CARD, INPUT, LINK, Loaded, Modal, PRIMARY, SECONDARY, Switch } from './ui'

// The server's limits (PostMedia).
const MAX_FILES = 20, MAX_VIDEO = 60 * 1024 * 1024, MAX_POST = 200 * 1024 * 1024, MAX_CAPTION = 1000, MAX_COMMENT = 500
const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name)

// The posts on the business page: share one, change, pin or delete it, and answer its comments.
// `opened`: the post to open with its comments, from a notification.
export default function OwnerPosts({ lang, opened, onOpen }: { lang: string; opened: string | null; onOpen: (id: string | null) => void }) {
  const query = useOwnPosts()
  const posts = query.data ?? []
  const { data: settings } = useOwnerSettings()
  const save = useSaveSettings(lang)
  const [saving, setSaving] = useState(false)
  const [files, setFiles] = useState<File[] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const open = posts.find((p) => p.id === opened)
  const comments = !!settings?.postComments
  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-ink font-semibold">{t(lang, 'tabPosts')}</h2>
        <button onClick={() => input.current?.click()} className={PRIMARY}>{t(lang, 'newPost')}</button>
        <input ref={input} type="file" multiple accept={`${PHOTO_TYPES},${VIDEO_TYPES}`} className="hidden" onChange={(e) => {
          const good = fitting([...(e.target.files ?? [])], lang).slice(0, MAX_FILES)
          e.target.value = ''
          if (good.length) setFiles(good)
        }} />
      </div>
      <Loaded lang={lang} query={query}>
        {posts.length === 0 ? <p className="text-muted text-sm">{t(lang, 'noPostsO')}</p> : (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1 rounded-xl overflow-hidden">
            {posts.map((p) => (
              <button key={p.id} onClick={() => onOpen(p.id)} aria-label={p.caption || t(lang, p.isVideo ? 'postV' : 'postP')} className="relative block aspect-[4/5] bg-cream">
                {p.isVideo && !p.coverUrl
                  ? <video src={`${mediaUrl(p.url)}#t=0.1`} preload="metadata" muted playsInline className="w-full h-full object-cover" />
                  : <img src={mediaUrl(p.coverUrl ?? p.url)} alt="" loading="lazy" className="w-full h-full object-cover" />}
                {(p.isVideo || !!p.moreUrls?.length) && <span aria-hidden className="absolute top-1.5 end-1.5 rounded-full bg-black/50 text-white text-xs px-2 py-1">{p.isVideo ? '▶' : `1/${1 + p.moreUrls!.length}`}</span>}
                {p.pinned && <span className="absolute top-1.5 start-1.5 rounded-full bg-black/50 text-white text-xs px-2 py-1">📌 <span className="sr-only">{t(lang, 'pinned')}</span></span>}
                {(!!p.likeCount || !!p.commentCount) && (
                  <span aria-hidden className="absolute bottom-1.5 start-1.5 rounded-full bg-black/50 text-white text-xs px-2 py-1" dir="ltr">
                    {!!p.likeCount && `♥ ${p.likeCount}`}{!!p.likeCount && !!p.commentCount && ' · '}{!!p.commentCount && `💬 ${p.commentCount}`}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </Loaded>
      {settings?.postComments !== undefined && posts.length > 0 && (
        <div className="border-t border-line mt-5 pt-4">
          <Switch label={t(lang, 'cmAllowAll')} hint={t(lang, comments ? 'cmAllowOn' : 'cmAllowOff')} on={comments} disabled={saving}
            onChange={async (postComments) => { setSaving(true); await save({ postComments }); setSaving(false) }} />
        </div>
      )}
      {files && <NewPost first={files} lang={lang} comments={comments} onClose={() => setFiles(null)} />}
      {open && <PostWindow key={open.id} post={open} lang={lang} comments={comments} logo={settings?.logo} onClose={() => onOpen(null)} />}
    </section>
  )
}

// Without what can't be posted, and a word about it.
function fitting(all: File[], lang: string) {
  const good = all.filter((f) => !isVideo(f) || f.size <= MAX_VIDEO)
  if (good.length < all.length) toast(t(lang, 'bigVideo'), true)
  return good
}

function useRefreshPosts() {
  const client = useQueryClient()
  return () => Promise.all(['own-posts', 'business'].map((key) => client.invalidateQueries({ queryKey: [key] })))
}

function NewPost({ first, lang, comments, onClose }: { first: File[]; lang: string; comments: boolean; onClose: () => void }) {
  const refresh = useRefreshPosts()
  const [files, setFiles] = useState(first)
  const [caption, setCaption] = useState('')
  const [open, setOpen] = useState(true)
  // null: not sending. Under 0 while the files are made ready.
  const [percent, setPercent] = useState<number | null>(null)
  const [error, setError] = useState('')
  const stop = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const [ask, dialog] = useConfirmDialog(lang)
  const busy = percent !== null
  useEffect(() => () => stop.current?.abort(), [])

  async function send() {
    if (busy) return
    setError('')
    setPercent(-1)
    const control = stop.current = new AbortController()
    try {
      const ready: File[] = []
      let cover: File | null = null
      for (const f of files) {
        if (isVideo(f)) {
          const still = await videoStill(f)
          if (!still) { setError(t(lang, 'badVideo')); setPercent(null); return }
          if (!ready.length) cover = still
          ready.push(f)
        } else ready.push(await smallPhoto(f))
      }
      if (ready.reduce((sum, f) => sum + f.size, 0) > MAX_POST) { setError(t(lang, 'postTooBig')); setPercent(null); return }
      if (control.signal.aborted) return
      const form = new FormData()
      form.append('file', ready[0])
      ready.slice(1).forEach((f) => form.append('more', f))
      if (cover) form.append('cover', cover)
      form.append('caption', caption.trim())
      form.append('commentsOpen', String(open))
      await api.post('/admin/posts', form, { signal: control.signal, onUploadProgress: (e) => setPercent(e.total ? Math.round((e.loaded / e.total) * 100) : 0) })
      await refresh()
      toast(t(lang, 'postDone'))
      onClose()
    } catch (err) {
      setPercent(null)
      if (!control.signal.aborted) setError(apiError(err) ?? t(lang, 'photoUploadError'))
    }
  }
  async function close() {
    if (busy) return
    if (await ask(t(lang, 'unsavedChangesLeave'), { yesLabel: t(lang, 'unsavedChangesLeaveYes'), noLabel: t(lang, 'unsavedChangesStay') })) onClose()
  }
  return (
    <>
      <Modal title={t(lang, 'newPost')} lang={lang} wide onClose={() => void close()}>
        <div className="grid grid-cols-3 gap-2">
          {files.map((f, i) => (
            <div key={`${f.name}${f.lastModified}${i}`} className="relative aspect-[4/5] rounded-lg overflow-hidden bg-black">
              <Preview file={f} />
              <span className="absolute top-1.5 start-1.5 rounded-full bg-black/60 text-white text-xs px-2 py-1" dir="ltr">{i + 1}</span>
              {!busy && files.length > 1 && (
                <button onClick={() => setFiles(files.filter((x) => x !== f))} aria-label={t(lang, 'removeW')}
                  className="absolute top-1 end-1 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white text-sm">✕</button>
              )}
            </div>
          ))}
        </div>
        {files.length < MAX_FILES && !busy && (
          <>
            <button onClick={() => input.current?.click()} className={`${LINK} mt-3`}>+ {t(lang, 'photosAdd')}</button>
            <input ref={input} type="file" multiple accept={`${PHOTO_TYPES},${VIDEO_TYPES}`} className="hidden" onChange={(e) => {
              const good = fitting([...(e.target.files ?? [])], lang)
              e.target.value = ''
              setFiles((was) => [...was, ...good].slice(0, MAX_FILES))
            }} />
          </>
        )}
        <label htmlFor="post-caption" className="block text-sm font-medium text-ink mt-4 mb-1.5">{t(lang, 'captionL')}</label>
        <textarea id="post-caption" dir="auto" rows={3} maxLength={MAX_CAPTION} disabled={busy} value={caption} onChange={(e) => setCaption(e.target.value)} className={`${INPUT} resize-none`} />
        {comments && <div className="mt-4"><Switch label={t(lang, 'cmAllow')} on={open} disabled={busy} onChange={setOpen} /></div>}
        {error && <p className="text-red-600 text-sm mt-3">{error}</p>}
        <div className="flex items-center gap-3 mt-5">
          <button disabled={busy} onClick={() => void send()} className={`${PRIMARY} flex-1 py-2.5`}>
            {percent === null ? t(lang, 'sharePost') : percent < 0 ? t(lang, 'photosWork') : <>{t(lang, 'uploading')} <bdi dir="ltr">{percent}%</bdi></>}
          </button>
          {busy && <button onClick={() => stop.current?.abort()} className={SECONDARY}>{t(lang, 'stopSend')}</button>}
        </div>
      </Modal>
      {dialog}
    </>
  )
}

function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const made = URL.createObjectURL(file)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file])
  if (!url) return null
  return isVideo(file) ? <video src={`${url}#t=0.1`} muted playsInline preload="metadata" className="w-full h-full object-cover" /> : <img src={url} alt="" className="w-full h-full object-cover" />
}

function PostWindow({ post: p, lang, comments, logo, onClose }: { post: OwnerPost; lang: string; comments: boolean; logo?: string | null; onClose: () => void }) {
  const refresh = useRefreshPosts()
  const [ask, dialog] = useConfirmDialog(lang)
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function change(work: () => Promise<unknown>) {
    setBusy(true)
    try { await work(); await refresh(); return true }
    catch (err) { toast(apiError(err) ?? t(lang, 'somethingWentWrong'), true); return false }
    finally { setBusy(false) }
  }
  const patch = (body: { caption?: string; pinned?: boolean; commentsOpen?: boolean }) => change(() => api.patch(`/admin/posts/${p.id}`, body))
  return (
    <>
      <Modal title={format(new Date(p.createdAt), 'd MMMM yyyy', { locale: dateLocale(lang) })} lang={lang} wide onClose={onClose}>
        <div className="rounded-xl overflow-hidden"><PostMedia post={p} lang={lang} /></div>
        {text === null ? p.caption && <p dir="auto" className="text-ink text-sm whitespace-pre-line wrap-anywhere mt-3">{p.caption}</p> : (
          <div className="mt-3">
            <textarea autoFocus dir="auto" rows={3} maxLength={MAX_CAPTION} aria-label={t(lang, 'captionL')} value={text} onChange={(e) => setText(e.target.value)} className={`${INPUT} resize-none`} />
            <div className="flex gap-2 mt-2">
              <button disabled={busy} className={PRIMARY} onClick={async () => { if (await patch({ caption: text.trim() })) setText(null) }}>{t(lang, busy ? 'saving' : 'saveChanges')}</button>
              <button disabled={busy} className={SECONDARY} onClick={() => setText(null)}>{t(lang, 'cancel')}</button>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4">
          {!!p.likeCount && <span className="text-muted text-sm" dir="ltr">♥ {p.likeCount}</span>}
          {text === null && <button disabled={busy} className={LINK} onClick={() => setText(p.caption ?? '')}>{t(lang, 'editText')}</button>}
          <button disabled={busy} className={LINK} onClick={() => void patch({ pinned: !p.pinned })}>{t(lang, p.pinned ? 'unpinIt' : 'pinIt')}</button>
          {comments && <button disabled={busy} className={LINK} onClick={() => void patch({ commentsOpen: !p.commentsOpen })}>{t(lang, p.commentsOpen ? 'cmClose' : 'cmOpen')}</button>}
          <button disabled={busy} className="text-sm text-red-600 hover:text-red-700 disabled:opacity-50 ms-auto" onClick={async () => {
            if (await ask(t(lang, 'delPost'), { yesLabel: t(lang, 'deleteW'), danger: true }) && await change(() => api.delete(`/admin/posts/${p.id}`))) onClose()
          }}>{t(lang, 'deleteW')}</button>
        </div>
        <Comments post={p} lang={lang} logo={logo} />
      </Modal>
      {dialog}
    </>
  )
}

type Comment = { id: string; name: string; fromBusiness: boolean; text: string; createdAt: string; accountId?: string | null; blocked?: boolean }
type CommentPage = { open: boolean; items: Comment[]; hasMore: boolean }

// What people wrote under a post, newest first. The owner answers here, deletes a comment or blocks its writer.
function Comments({ post, lang, logo }: { post: OwnerPost; lang: string; logo?: string | null }) {
  const client = useQueryClient()
  const list = useInfiniteQuery({
    queryKey: ['post-comments', post.id, post.commentsOpen], initialPageParam: '',
    queryFn: ({ pageParam }) => api.get<CommentPage>(`/admin/posts/${post.id}/comments`, { params: pageParam ? { before: pageParam } : {} }).then((r) => r.data),
    getNextPageParam: (last) => (last.hasMore ? last.items.at(-1)?.createdAt : undefined),
  })
  const setBlocked = useBlock(lang)
  const [ask, dialog] = useConfirmDialog(lang)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const open = list.data?.pages[0].open
  const rows = list.data?.pages.flatMap((p) => p.items) ?? []
  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    try {
      await work()
      await Promise.all(['post-comments', 'own-posts'].map((key) => client.invalidateQueries({ queryKey: [key] })))
      return true
    } catch (err) { toast(apiError(err) ?? t(lang, 'somethingWentWrong'), true); return false } finally { setBusy(false) }
  }
  return (
    <div className="border-t border-line mt-4 pt-4">
      <h3 className="text-ink font-semibold text-sm mb-3">{t(lang, 'cmT')}</h3>
      <Loaded lang={lang} query={list}>
        {open ? (
          <form className="flex items-end gap-2 mb-4" onSubmit={async (e) => {
            e.preventDefault()
            if (!busy && text.trim() && await run(() => api.post(`/admin/posts/${post.id}/comments`, { text: text.trim() }))) setText('')
          }}>
            <textarea dir="auto" rows={1} maxLength={MAX_COMMENT} value={text} onChange={(e) => setText(e.target.value)} placeholder={t(lang, 'cmWrite')} aria-label={t(lang, 'cmWrite')} className={`${INPUT} py-2 text-sm resize-none`} />
            <button disabled={busy || !text.trim()} aria-label={t(lang, 'cmSend')} className={PRIMARY}>{t(lang, 'chatsSend')}</button>
          </form>
        ) : <p className="text-muted text-sm mb-3">{t(lang, 'cmShutO')}</p>}
        {open && rows.length === 0 && <p className="text-muted text-sm">{t(lang, 'cmNone')}</p>}
        <ul className="space-y-3">
          {rows.map((c) => (
            <li key={c.id} className={`flex items-start gap-3 ${c.fromBusiness ? 'ms-8' : ''}`}>
              <Avatar name={c.name} url={c.fromBusiness ? logo : null} className="w-9 h-9 text-sm" />
              <div className="min-w-0 flex-1">
                <div className="text-sm"><bdi className="font-medium text-ink">{c.name}</bdi> <bdi className="text-muted text-xs">{when(c.createdAt, lang)}</bdi></div>
                <p dir="auto" className="text-ink text-sm whitespace-pre-line wrap-anywhere">{c.text}</p>
                <div className="flex gap-3 mt-0.5 text-xs">
                  <button disabled={busy} className="text-muted hover:text-red-600" onClick={async () => {
                    if (await ask(`${t(lang, 'cmDel')}?`, { yesLabel: t(lang, 'deleteW'), danger: true })) void run(() => api.delete(`/admin/comments/${c.id}`))
                  }}>{t(lang, 'deleteW')}</button>
                  {c.accountId && <button disabled={busy} title={c.blocked ? undefined : t(lang, 'cmBlockS')} className="text-muted hover:text-ink" onClick={() => void run(() => setBlocked(c.accountId!, !c.blocked))}>{t(lang, c.blocked ? 'unblock' : 'block')}</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
        {list.hasNextPage && <button disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} className={`${LINK} mt-3`}>{t(lang, 'loadMore')}</button>}
      </Loaded>
      {dialog}
    </div>
  )
}

function when(iso: string, lang: string) {
  const d = new Date(iso)
  return isToday(d) ? format(d, 'HH:mm') : format(d, 'd MMM HH:mm', { locale: dateLocale(lang) })
}
