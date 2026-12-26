import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { Nothing } from '../customer/parts'
import type { Post } from '../customer/data'
import Icon from '../icons'
import { PostGrid, PostView } from '../shared/Posts'
import { tr } from '../strings'
import { Area, Head, LoadFailed, Loading, Row, Sheet, toast } from '../ui'
import { useSettings } from './data'
import { MAX_VIDEO_BYTES, smallerPhoto, videoCover } from './postFile'

// The photos and videos the owner shares on their page.
export default function Posts() {
  const { user, language: lang } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: s } = useSettings()
  const { data: posts = [], isLoading, isLoadingError, refetch } = useQuery({ queryKey: ['posts', 'own'], queryFn: () => api.get<Post[]>('/admin/posts').then((r) => r.data) })
  const [file, setFile] = useState<File | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [removing, setRemoving] = useState<Post | null>(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const name = s?.name ?? user?.name ?? ''

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['posts'] })
  function chosen(f: File) {
    if (f.type.startsWith('video/') && f.size > MAX_VIDEO_BYTES) toast(tr(lang, 'bigVideo'))
    else setFile(f)
  }
  async function remove(post: Post) {
    setBusy(true)
    try {
      await api.delete(`/admin/posts/${post.id}`)
      setOpen(null)
      await refresh()
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')) } finally { setBusy(false); setRemoving(null) }
  }

  return (
    <div className="a-screen barred">
      <Head lang={lang} back="/admin/business" title={tr(lang, 'myPage')} />
      <div className="a-body">
        <div className="a-rows">
          <Row icon="shop" title={tr(lang, 'seePage')} onClick={() => navigate(`/${user?.slug ?? ''}`)} />
          <Row icon="pin" tile="var(--t-blue)" title={tr(lang, 'buttonsT')} sub="WhatsApp · Instagram" onClick={() => navigate('/admin/settings/info')} />
        </div>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : posts.length === 0 ? <Nothing icon="cam" title={tr(lang, 'noPosts')} sub={tr(lang, 'noPostsO')} />
          : <><h2 className="a-h2 flex items-center gap-2">{tr(lang, 'tabPosts')} <span className="a-count">{posts.length}</span></h2><PostGrid posts={posts} lang={lang} onOpen={setOpen} /></>}
        <div className="a-bar"><button type="button" className="a-btn lg" onClick={() => picker.current?.click()}><Icon n="plus" s={20} />{tr(lang, 'addPost')}</button></div>
        <input ref={picker} type="file" className="sr-only" tabIndex={-1} aria-label={tr(lang, 'addPost')} accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) chosen(f) }} />
      </div>
      {file && <NewPost file={file} lang={lang} onClose={() => setFile(null)} onDone={() => { setFile(null); toast(tr(lang, 'postDone')); void refresh() }} />}
      {open && <PostView posts={posts} at={open} name={name} logo={s?.logo} lang={lang} onClose={() => setOpen(null)}
        tools={(p) => <button type="button" className="a-ic" aria-label={tr(lang, 'deleteW')} onClick={() => setRemoving(p)}><Icon n="trash" /></button>} />}
      {removing && (
        <Sheet title={tr(lang, 'delPost')} onClose={() => { if (!busy) setRemoving(null) }}>
          <button type="button" className="a-btn danger" disabled={busy} onClick={() => void remove(removing)}>{tr(lang, 'deleteW')}</button>
          <button type="button" className="a-btn soft" disabled={busy} onClick={() => setRemoving(null)}>{tr(lang, 'back')}</button>
        </Sheet>
      )}
    </div>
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
