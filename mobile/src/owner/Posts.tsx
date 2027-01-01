import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { Area, B, Icon, LoadFailed, Loading, Menu, Quiet, Sheet, Slider, SwitchLine, T, toast, Toggle, V, type At } from '../kit/ui'
import type { Post } from '../customer/data'
import { coverOf, MAX_IN_POST, MAX_POST_BYTES, MAX_VIDEO_BYTES, useFilePick, type Picked } from '../shared/files'
import { PostGrid, PostView, Sign } from '../shared/Posts'
import { tr } from '../strings'
import { useSettings } from './data'
import { useSaveSettings } from './saving'
import { dropSending, sendAgain, sendPost, useSending, type Sending } from './sending'

export const useOwnPosts = () => useQuery({ queryKey: ['posts', 'own'], queryFn: () => api.get<Post[]>('/admin/posts').then((r) => r.data) })

// The posts on the owner's page. `adding`: the page's New post button, when it was just tapped. It is the same object at
// every tap, so it is handed back at once (`onAsked`); else only the first tap would open the menu.
export function Posts({ slug, name, logo, lang, talk, onTalk, adding, onAsked, onShared }: { slug: string; name: string; logo?: string | null; lang: string; talk?: string; onTalk: () => void; adding: At | null; onAsked: () => void; onShared: () => void }) {
  const queryClient = useQueryClient()
  const { data: posts = [], isLoading, isLoadingError, refetch } = useOwnPosts()
  // Undefined on a server without comments.
  const comments = useSettings().data?.postComments, save = useSaveSettings()
  const [saving, setSaving] = useState(false)
  async function allow(postComments: boolean) { setSaving(true); await save({ postComments }); setSaving(false) }
  const sending = useSending(slug), [onIts, setOnIts] = useState<{ at: At; id: number } | null>(null), its = sending.find((x) => x.id === onIts?.id)
  const [files, setFiles] = useState<Picked[] | null>(null), [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState<{ at: At; post: Post } | null>(null)
  const [editing, setEditing] = useState<{ post: Post; step: 'text' | 'delete' } | null>(null)
  const [text, setText] = useState(''), [busy, setBusy] = useState(false)
  const [pick, picker] = useFilePick(lang, (_, all) => { const good = fitting(all, lang); if (good.length) setFiles(good) }, { videos: true, many: MAX_IN_POST })
  useEffect(() => { if (adding) { pick(adding); onAsked() } }, [adding, pick, onAsked])

  // From a comment's notification: the post opens with its comments, once. A deleted post just isn't there.
  const [talking, setTalking] = useState('')
  useEffect(() => {
    if (!talk || !posts.length) return
    if (posts.some((p) => p.id === talk)) { setTalking(talk); setOpen(talk) }
    onTalk()
  }, [talk, posts])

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
  const patch = (p: Post, body: { caption?: string; pinned?: boolean; commentsOpen?: boolean }) => void change(() => api.patch(`/admin/posts/${p.id}`, body))
  const post = editing?.post
  return (
    <>
      {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} /> : (
        <>
          {comments !== undefined && posts.length > 0 && (
            <V c="a-card flex items-center gap-3 py-3">
              <Icon n="chat" c="a-ac" />
              <V c="flex-1"><T c="font-semibold">{tr(lang, 'cmAllowAll')}</T><T c="a-mu">{tr(lang, comments ? 'cmAllowOn' : 'cmAllowOff')}</T></V>
              <Toggle label={tr(lang, 'cmAllowAll')} on={comments} disabled={saving} onChange={(v) => void allow(v)} />
            </V>
          )}
          <PostGrid posts={posts} lang={lang} onOpen={setOpen} first={[<B key="new" c="flex-1 items-center justify-center gap-1 a-ac text-sm font-semibold" label={tr(lang, 'addPost')} onPress={pick}><Icon n="plus" s={30} /><T>{tr(lang, 'addIt')}</T></B>,
            ...sending.map((x) => <OnItsWay key={x.id} post={x} lang={lang} onPress={(at) => setOnIts({ at, id: x.id })} />)]} />
          {posts.length === 0 && sending.length === 0 && <Quiet c="">{tr(lang, 'noPostsO')}</Quiet>}
        </>
      )}
      {picker}
      {files && <NewPost first={files} lang={lang} comments={!!comments} onClose={() => setFiles(null)} onShare={(post) => { setFiles(null); sendPost({ ...post, slug }, queryClient, lang); onShared() }} />}
      {onIts && its && <Menu at={onIts.at} label={tr(lang, its.failed ? 'postFailed' : 'uploading')} onClose={() => setOnIts(null)} items={[
        ...(its.failed ? [{ icon: 'repeat' as const, title: tr(lang, 'tryAgain'), onClick: () => sendAgain(its.id, queryClient, lang) }] : []),
        { icon: 'trash', title: tr(lang, its.failed ? 'deleteW' : 'stopSend'), danger: true, onClick: () => dropSending(its.id) },
      ]} />}
      {open && <PostView own posts={comments === false ? posts.map((p) => ({ ...p, commentsOpen: false })) : posts} at={open} talk={talking} slug={slug} name={name} logo={logo} lang={lang} onClose={() => { setOpen(null); setTalking('') }}
        tools={(p) => <B c="a-ic" label={tr(lang, 'postMore')} onPress={(at) => setMore({ at, post: p })}><Icon n="more" /></B>} />}
      {more && <Menu at={more.at} label={tr(lang, 'postMore')} onClose={() => setMore(null)} items={[
        { icon: 'edit', title: tr(lang, 'editText'), onClick: () => { setText(more.post.caption ?? ''); setEditing({ post: more.post, step: 'text' }) } },
        { icon: 'tack', title: tr(lang, more.post.pinned ? 'unpinIt' : 'pinIt'), disabled: busy, onClick: () => patch(more.post, { pinned: !more.post.pinned }) },
        ...(comments ? [{ icon: 'chat' as const, title: tr(lang, more.post.commentsOpen ? 'cmClose' : 'cmOpen'), disabled: busy, onClick: () => patch(more.post, { commentsOpen: !more.post.commentsOpen }) }] : []),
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

// A post that is still being sent, in its place among the others.
function OnItsWay({ post: p, lang, onPress }: { post: Sending; lang: string; onPress: (at: At) => void }) {
  const still = p.files[0].video ? p.cover?.uri : p.files[0].uri
  return (
    <B flat s={{ flex: 1, backgroundColor: '#000' }} label={[p.failed ? tr(lang, 'postFailed') : `${tr(lang, 'uploading')} ${p.percent}%`, p.caption].filter(Boolean).join(', ')} onPress={onPress}>
      {still && <Image source={still} style={[StyleSheet.absoluteFill, { opacity: 0.55 }]} contentFit="cover" accessible={false} />}
      <V c="flex-1 items-center justify-center gap-1.5">
        <V c="a-shade" s={{ width: 44, height: 44 }}>{p.failed ? <Icon n="repeat" s={20} /> : <ActivityIndicator color="#fff" />}</V>
        <V c="a-shade" s={{ paddingHorizontal: 8, minHeight: 22 }}>{p.failed ? <T c="text-[12px] font-semibold">{tr(lang, 'postNot')}</T> : <T ltr c="text-[12px] font-semibold">{`${p.percent}%`}</T>}</V>
      </V>
    </B>
  )
}

// Without the videos that are too big, and a word about them.
function fitting(all: Picked[], lang: string) {
  const good = all.filter((f) => !f.video || (f.size ?? 0) <= MAX_VIDEO_BYTES)
  if (good.length < all.length) toast(tr(lang, 'bigVideo'))
  return good
}

// A chosen video. Its player is handed up, to make the still from it.
function Clip({ uri, style, play, onPlayer }: { uri: string; style: ViewStyle; play?: boolean; onPlayer: (uri: string, p: VideoPlayer) => void }) {
  const player = useVideoPlayer(uri, (p) => { p.loop = true; p.muted = true; if (play) p.play(); else p.currentTime = 0.1 })
  useEffect(() => { onPlayer(uri, player) }, [uri, player, onPlayer])
  return <VideoView player={player} style={style} contentFit={play ? 'contain' : 'cover'} nativeControls={false} pointerEvents="none" />
}

function NewPost({ first, lang, comments, onClose, onShare }: { first: Picked[]; lang: string; comments: boolean; onClose: () => void; onShare: (post: Omit<Sending, 'id' | 'slug' | 'percent' | 'failed'>) => void }) {
  const { height } = useWindowDimensions()
  const [files, setFiles] = useState(first), file = files[0], left = MAX_IN_POST - files.length
  const [pick, picker] = useFilePick(lang, (_, all) => { const good = fitting(all, lang); setFiles((was) => [...was, ...good].slice(0, MAX_IN_POST)) }, { videos: true, many: left })
  const [caption, setCaption] = useState(''), [open, setOpen] = useState(true), [busy, setBusy] = useState(false)
  const [players] = useState(() => new Map<string, VideoPlayer>()), keep = useRef((uri: string, p: VideoPlayer) => { players.set(uri, p) }).current
  const size = files.reduce((sum, f) => sum + (f.size ?? 0), 0)
  async function share() {
    if (size > MAX_POST_BYTES) { toast(tr(lang, 'postTooBig')); return }
    setBusy(true)
    try {
      let cover: Picked | undefined
      // A browser, used only for tests, can't make stills.
      if (Platform.OS !== 'web') for (const f of files.filter((x) => x.video)) {
        const player = players.get(f.uri)
        const [still] = await player?.generateThumbnailsAsync([Math.min(0.5, (player.duration || 1) / 2)], { maxWidth: 900 }).catch(() => []) ?? []
        // What this phone can't open, the customers' phones can't either.
        if (!still) { toast(tr(lang, 'badVideo')); setBusy(false); return }
        if (f === file) cover = await coverOf(still)
      }
      onShare({ files, cover, caption, open })
    } catch (err) { toast(apiError(err) ?? tr(lang, 'photoUploadError')); setBusy(false) }
  }
  const look = { width: '100%', height: height * 0.38, borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' } as const
  return (
    <Sheet title={tr(lang, 'newPost')} onClose={() => { if (!busy) onClose() }}>
      {files.length === 1 ? file.video ? <Clip key={file.uri} uri={file.uri} style={look} play onPlayer={keep} /> : <Image source={file.uri} style={look} contentFit="contain" accessible={false} /> : (
        <Slider gap={10}>
          {files.map((f, i) => (
            <View key={f.uri} style={{ width: height * 0.2, height: height * 0.26, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
              {f.video ? <><Clip uri={f.uri} style={{ width: '100%', height: '100%' }} onPlayer={keep} /><Sign n="play" low /></>
                : <Image source={f.uri} accessibilityLabel={`${tr(lang, 'postP')} ${tr(lang, 'nOf').replace('{n}', String(i + 1)).replace('{all}', String(files.length))}`} contentFit="cover" style={{ width: '100%', height: '100%' }} />}
              <V c="a-shade" s={{ position: 'absolute', top: 6, start: 6, width: 28, height: 28 }} pointerEvents="none"><T ltr c="text-sm font-semibold">{i + 1}</T></V>
              {!busy && <B c="a-shade" label={tr(lang, 'removeW')} onPress={() => setFiles(files.filter((x) => x !== f))} s={{ position: 'absolute', top: 6, end: 6, width: 32, height: 32 }}><Icon n="x" s={16} /></B>}
            </View>
          ))}
        </Slider>
      )}
      {left > 0 && <B c="a-btn soft" disabled={busy} onPress={pick}><Icon n="plus" s={20} />{tr(lang, 'photosAdd')}</B>}
      {picker}
      <Area label={tr(lang, 'captionL')} value={caption} maxLength={1000} editable={!busy} onChange={setCaption} />
      {comments && <SwitchLine label={tr(lang, 'cmAllow')} on={open} onChange={(v) => { if (!busy) setOpen(v) }} />}
      <B c="a-btn lg" disabled={busy} onPress={() => void share()}>{tr(lang, 'sharePost')}</B>
    </Sheet>
  )
}
