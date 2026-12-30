import { useEffect, useRef, useState } from 'react'
import { useWindowDimensions } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useVideoPlayer, VideoView } from 'expo-video'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { Area, B, Icon, LoadFailed, Loading, Menu, Quiet, Sheet, T, toast, type At } from '../kit/ui'
import type { Post } from '../customer/data'
import { coverOf, FORM, MAX_VIDEO_BYTES, toForm, useFilePick, type Picked } from '../shared/files'
import { PostGrid, PostView } from '../shared/Posts'
import { tr } from '../strings'

export const useOwnPosts = () => useQuery({ queryKey: ['posts', 'own'], queryFn: () => api.get<Post[]>('/admin/posts').then((r) => r.data) })

// The posts on the owner's page. `adding` changes each time the page's New post button is tapped.
export function Posts({ name, logo, lang, adding }: { name: string; logo?: string | null; lang: string; adding: At | null }) {
  const queryClient = useQueryClient()
  const { data: posts = [], isLoading, isLoadingError, refetch } = useOwnPosts()
  const [file, setFile] = useState<Picked | null>(null), [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState<{ at: At; post: Post } | null>(null)
  const [editing, setEditing] = useState<{ post: Post; step: 'text' | 'delete' } | null>(null)
  const [text, setText] = useState(''), [busy, setBusy] = useState(false)
  const [pick, picker] = useFilePick(lang, (f) => { if (f.video && (f.size ?? 0) > MAX_VIDEO_BYTES) toast(tr(lang, 'bigVideo')); else setFile(f) }, { videos: true })
  const seen = useRef<At | null>(null)
  useEffect(() => { if (adding && adding !== seen.current) { seen.current = adding; pick(adding) } }, [adding, pick])

  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['business'] }); return queryClient.invalidateQueries({ queryKey: ['posts'] }) }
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
  const post = editing?.post
  return (
    <>
      {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} /> : (
        <>
          <PostGrid posts={posts} lang={lang} onOpen={setOpen} first={<B c="flex-1 items-center justify-center gap-1 a-ac text-sm font-semibold" label={tr(lang, 'addPost')} onPress={pick}><Icon n="plus" s={30} /><T>{tr(lang, 'addIt')}</T></B>} />
          {posts.length === 0 && <Quiet c="">{tr(lang, 'noPostsO')}</Quiet>}
        </>
      )}
      {picker}
      {file && <NewPost file={file} lang={lang} onClose={() => setFile(null)} onDone={() => { setFile(null); toast(tr(lang, 'postDone')); void refresh() }} />}
      {open && <PostView posts={posts} at={open} name={name} logo={logo} lang={lang} onClose={() => setOpen(null)}
        tools={(p) => <B c="a-ic" label={tr(lang, 'postMore')} onPress={(at) => setMore({ at, post: p })}><Icon n="more" /></B>} />}
      {more && <Menu at={more.at} label={tr(lang, 'postMore')} onClose={() => setMore(null)} items={[
        { icon: 'edit', title: tr(lang, 'editText'), onClick: () => { setText(more.post.caption ?? ''); setEditing({ post: more.post, step: 'text' }) } },
        { icon: 'tack', title: tr(lang, more.post.pinned ? 'unpinIt' : 'pinIt'), disabled: busy, onClick: () => patch(more.post, { pinned: !more.post.pinned }) },
        { icon: 'trash', title: tr(lang, 'deleteW'), danger: true, onClick: () => setEditing({ post: more.post, step: 'delete' }) },
      ]} />}
      {editing && post && (
        <Sheet title={tr(lang, editing.step === 'delete' ? 'delPost' : 'editText')} onClose={() => { if (!busy) setEditing(null) }}>
          {editing.step === 'text' ? (
            <>
              <Area label={tr(lang, 'captionL')} autoFocus value={text} maxLength={1000} editable={!busy} onChange={setText} />
              <B c="a-btn lg" disabled={busy} onPress={() => patch(post, { caption: text })}>{tr(lang, busy ? 'saving' : 'saveChanges')}</B>
            </>
          ) : (
            <>
              <B c="a-btn danger" disabled={busy} onPress={() => void change(() => api.delete(`/admin/posts/${post.id}`), true)}>{tr(lang, 'deleteW')}</B>
              <B c="a-btn soft" disabled={busy} onPress={() => setEditing(null)}>{tr(lang, 'back')}</B>
            </>
          )}
        </Sheet>
      )}
    </>
  )
}

function NewPost({ file, lang, onClose, onDone }: { file: Picked; lang: string; onClose: () => void; onDone: () => void }) {
  const { height } = useWindowDimensions()
  const [caption, setCaption] = useState(''), [sent, setSent] = useState<number | null>(null)
  const player = useVideoPlayer(file.video ? file.uri : null, (p) => { p.loop = true; p.muted = true; p.play() })
  async function share() {
    setSent(0)
    try {
      const files: Record<string, Picked> = { file }
      if (file.video) {
        const [still] = await player.generateThumbnailsAsync([Math.min(0.5, (player.duration || 1) / 2)], { maxWidth: 900 }).catch(() => [])
        // What this phone can't open, the customers' phones can't either.
        if (!still) { toast(tr(lang, 'badVideo')); setSent(null); return }
        files.cover = await coverOf(still)
      }
      await api.post('/admin/posts', await toForm(files, { caption }), { ...FORM, onUploadProgress: (e) => setSent(Math.min(100, Math.round((e.loaded / (e.total || file.size || e.loaded || 1)) * 100))) })
      onDone()
    } catch (err) { toast(apiError(err) ?? tr(lang, 'photoUploadError')); setSent(null) }
  }
  const busy = sent !== null, look = { width: '100%', height: height * 0.38, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' } as const
  return (
    <Sheet title={tr(lang, 'newPost')} onClose={() => { if (!busy) onClose() }}>
      {file.video ? <VideoView player={player} style={look} contentFit="contain" nativeControls={false} /> : <Image source={file.uri} style={look} contentFit="contain" accessible={false} />}
      <Area label={tr(lang, 'captionL')} value={caption} maxLength={1000} editable={!busy} onChange={setCaption} />
      <B c="a-btn lg" disabled={busy} onPress={() => void share()}>{busy ? `${tr(lang, 'uploading')} ${sent}%` : tr(lang, 'sharePost')}</B>
    </Sheet>
  )
}
