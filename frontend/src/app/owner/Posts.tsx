import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import type { Post } from '../customer/data'
import Icon from '../icons'
import { PostGrid, PostView } from '../shared/Posts'
import { tr } from '../strings'
import { Area, LoadFailed, Loading, Menu, Sheet, toast } from '../ui'
import { MAX_VIDEO_BYTES, smallerPhoto, videoCover } from './postFile'

export const useOwnPosts = () => useQuery({ queryKey: ['posts', 'own'], queryFn: () => api.get<Post[]>('/admin/posts').then((r) => r.data) })

// The posts on the owner's page. `adding` goes up each time the page's New post button is tapped.
export function Posts({ name, logo, lang, adding }: { name: string; logo?: string | null; lang: string; adding: number }) {
  const queryClient = useQueryClient()
  const { data: posts = [], isLoading, isLoadingError, refetch } = useOwnPosts()
  const [file, setFile] = useState<File | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState<{ at: Element; post: Post } | null>(null)
  const [editing, setEditing] = useState<Post | null>(null)
  const [step, setStep] = useState<'text' | 'delete'>('text')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const seen = useRef(0)
  useEffect(() => { if (adding > seen.current) { seen.current = adding; picker.current?.click() } }, [adding])

  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['business'] }); return queryClient.invalidateQueries({ queryKey: ['posts'] }) }
  function chosen(f: File) {
    if (f.type.startsWith('video/') && f.size > MAX_VIDEO_BYTES) toast(tr(lang, 'bigVideo'))
    else setFile(f)
  }
  async function change(work: () => Promise<unknown>, gone = false) {
    setBusy(true)
    try {
      await work()
      if (gone) setOpen(null)
      await refresh()
      setEditing(null)
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  const patch = (p: Post, body: { caption?: string; pinned?: boolean }) => void change(() => api.patch(`/admin/posts/${p.id}`, body))

  return (
    <>
      {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} /> : (
        <>
          <PostGrid posts={posts} lang={lang} onOpen={setOpen} first={<button type="button" className="add" onClick={() => picker.current?.click()}><Icon n="plus" s={30} />{tr(lang, 'addIt')}</button>} />
          {posts.length === 0 && <p className="a-mu text-center m-0">{tr(lang, 'noPostsO')}</p>}
        </>
      )}
      <input ref={picker} type="file" className="sr-only" tabIndex={-1} aria-label={tr(lang, 'addPost')} accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) chosen(f) }} />
      {file && <NewPost file={file} lang={lang} onClose={() => setFile(null)} onDone={() => { setFile(null); toast(tr(lang, 'postDone')); void refresh() }} />}
      {open && <PostView posts={posts} at={open} name={name} logo={logo} lang={lang} onClose={() => setOpen(null)}
        tools={(p) => <button type="button" className="a-ic" aria-label={tr(lang, 'postMore')} aria-haspopup="menu" onClick={(e) => setMore({ at: e.currentTarget, post: p })}><Icon n="more" className="a-more" /></button>} />}
      {more && <Menu at={more.at} label={tr(lang, 'postMore')} onClose={() => setMore(null)} items={[
        { icon: 'edit', title: tr(lang, 'editText'), onClick: () => { setStep('text'); setText(more.post.caption ?? ''); setEditing(more.post) } },
        { icon: 'tack', title: tr(lang, more.post.pinned ? 'unpinIt' : 'pinIt'), disabled: busy, onClick: () => patch(more.post, { pinned: !more.post.pinned }) },
        { icon: 'trash', title: tr(lang, 'deleteW'), danger: true, onClick: () => { setStep('delete'); setEditing(more.post) } },
      ]} />}
      {editing && (
        <Sheet title={tr(lang, step === 'delete' ? 'delPost' : 'editText')} onClose={() => { if (!busy) setEditing(null) }}>
          {step === 'text' && (
            <>
              <Area label={tr(lang, 'captionL')} autoFocus value={text} maxLength={1000} disabled={busy} onChange={(e) => setText(e.target.value)} />
              <button type="button" className="a-btn lg" disabled={busy} onClick={() => patch(editing, { caption: text })}>{tr(lang, busy ? 'saving' : 'saveChanges')}</button>
            </>
          )}
          {step === 'delete' && (
            <>
              <button type="button" className="a-btn danger" disabled={busy} onClick={() => void change(() => api.delete(`/admin/posts/${editing.id}`), true)}>{tr(lang, 'deleteW')}</button>
              <button type="button" className="a-btn soft" disabled={busy} onClick={() => setEditing(null)}>{tr(lang, 'back')}</button>
            </>
          )}
        </Sheet>
      )}
    </>
  )
}

function NewPost({ file, lang, onClose, onDone }: { file: File; lang: string; onClose: () => void; onDone: () => void }) {
  const video = file.type.startsWith('video/')
  const [url, setUrl] = useState('')
  const [caption, setCaption] = useState('')
  const [sent, setSent] = useState<number | null>(null)
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  async function share() {
    setSent(0)
    const form = new FormData()
    try {
      if (video) {
        const cover = await videoCover(file).catch(() => null)
        // What this phone can't open, the customers' phones can't either.
        if (!cover) { toast(tr(lang, 'badVideo')); setSent(null); return }
        form.append('file', file)
        form.append('cover', cover, 'cover.jpg')
      } else form.append('file', await smallerPhoto(file), 'photo.jpg')
      form.append('caption', caption)
      await api.post('/admin/posts', form, { onUploadProgress: (e) => setSent(Math.round((e.loaded / (e.total || 1)) * 100)) })
      onDone()
    } catch (err) { toast(apiError(err) ?? tr(lang, 'photoUploadError')); setSent(null) }
  }
  const busy = sent !== null
  return (
    <Sheet title={tr(lang, 'newPost')} onClose={() => { if (!busy) onClose() }}>
      {url && (video ? <video src={url} autoPlay loop playsInline muted preload="metadata" className="a-preview" /> : <img src={url} alt="" className="a-preview" />)}
      <Area label={tr(lang, 'captionL')} value={caption} maxLength={1000} disabled={busy} onChange={(e) => setCaption(e.target.value)} />
      <button type="button" className="a-btn lg" disabled={busy} onClick={() => void share()}>{busy ? `${tr(lang, 'uploading')} ${sent}%` : tr(lang, 'sharePost')}</button>
    </Sheet>
  )
}
