import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useEvent } from 'expo'
import { useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useVideoPlayer, VideoView } from 'expo-video'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { formatDay } from '../lib/dateLocale'
import { mediaUrl } from '../lib/media'
import { Avatar, B, BackBtn, bdi, Icon, T, toast, useColors, useEnv, useGo, V, type IconName } from '../kit/ui'
import { dirOf, EnvCtx } from '../kit/env'
import { shareLink } from '../kit/pickers'
import { Portal } from '../kit/overlay'
import { tr } from '../strings'
import { SITE_URL } from '../util'
import { patchPost, type Post } from '../customer/data'
import Comments from './Comments'

// The photos and videos of a business: three in a row, and one under the other once one is opened.
type Picture = Pick<Post, 'isVideo' | 'url' | 'coverUrl'>

// A video sent without a still shows its own first picture.
export function Still({ post, style }: { post: Picture; style?: object }) {
  if (post.isVideo && !post.coverUrl) return <FirstPicture url={post.url} />
  return <Image source={mediaUrl(post.coverUrl ?? post.url)} style={[StyleSheet.absoluteFill, style]} contentFit="cover" transition={150} accessible={false} />
}
function FirstPicture({ url }: { url: string }) {
  const player = useVideoPlayer(mediaUrl(url), (p) => { p.muted = true; p.currentTime = 0.1 })
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} pointerEvents="none" />
}
export function Sign({ n, start }: { n: IconName; start?: boolean }) {
  return <V c="a-shade" s={{ position: 'absolute', top: 8, width: 28, height: 28, ...(start ? { start: 8 } : { end: 8 }) }}><Icon n={n} s={16} fill={n !== 'photos'} /></V>
}

export function PostGrid({ posts, lang, onOpen, first }: { posts: Post[]; lang: string; onOpen: (id: string) => void; first?: ReactNode }) {
  const C = useColors(), { width } = useWindowDimensions()
  const w = (Math.min(width, 620) - 6) / 3
  const cell = { width: w, height: w * 1.25, overflow: 'hidden', backgroundColor: C.up } as const
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2.99, marginHorizontal: -20 }}>
      {first && <View style={cell}>{first}</View>}
      {posts.map((p) => (
        <B key={p.id} s={cell} label={[tr(lang, p.isVideo ? 'postV' : 'postP'), p.caption].filter(Boolean).join(': ') + (p.pinned ? `, ${tr(lang, 'pinned')}` : '')} onPress={() => onOpen(p.id)}>
          <Still post={p} />{p.pinned && <Sign n="tack" start />}{p.isVideo ? <Sign n="play" /> : !!p.moreUrls?.length && <Sign n="photos" />}
        </B>
      ))}
    </View>
  )
}

// Which post is the one being looked at: only its video plays.
export function useSeen(first = '') {
  const [seen, setSeen] = useState(first)
  const [watch] = useState(() => ({ viewabilityConfig: { itemVisiblePercentThreshold: 55 }, onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item: Post }[] }) => setSeen(viewableItems[0]?.item.id ?? '') }))
  return { seen, watch }
}

// `own`: the owner looking at their own posts.
type ViewProps = { posts: Post[]; at: string; slug: string; own?: boolean; name: string; logo?: string | null; lang: string; onClose: () => void; foot?: ReactNode; tools?: (p: Post) => ReactNode }
export function PostView(props: ViewProps) { return <Portal onClose={props.onClose}><Viewer {...props} /></Portal> }
function Viewer({ posts, at, slug, own, name, logo, lang, onClose, foot, tools }: ViewProps) {
  const C = useColors(), { rtl, sat, sab } = useEnv()
  const [muted, setMuted] = useState(false)
  const { seen, watch } = useSeen(at)
  const list = useRef<FlatList<Post>>(null)
  const start = Math.max(0, posts.findIndex((p) => p.id === at))
  return (
    <View {...dirOf(rtl)} aria-modal role="dialog" aria-label={name} style={[StyleSheet.absoluteFill, { direction: rtl ? 'rtl' : 'ltr', backgroundColor: C.bg, paddingTop: sat }]}>
      <V c="flex items-center gap-2 px-5 min-h-[64px]"><BackBtn lang={lang} onPress={onClose} /><T role="heading" c="flex-1 ms-1 truncate text-[19px] font-semibold">{name}</T></V>
      <FlatList ref={list} data={posts} extraData={[seen, muted]} keyExtractor={(p) => p.id} style={{ flex: 1, width: '100%', maxWidth: 620, alignSelf: 'center' }} contentContainerStyle={{ paddingBottom: 30 + (foot ? 0 : sab) }}
        initialNumToRender={start + 2} windowSize={5} viewabilityConfig={watch.viewabilityConfig} onViewableItemsChanged={watch.onViewableItemsChanged}
        onLayout={() => { if (start) setTimeout(() => list.current?.scrollToIndex({ index: start, animated: false }), 50) }} onScrollToIndexFailed={(e) => { setTimeout(() => list.current?.scrollToIndex({ index: e.index, animated: false }), 200) }}
        renderItem={({ item: p }) => <PostCard post={p} slug={slug} own={own} name={name} logo={logo} lang={lang} on={seen === p.id} muted={muted} onMute={() => setMuted(!muted)} tools={tools?.(p)} />} />
      {foot && <V c="px-5 pt-3" s={{ paddingBottom: 14 + sab, backgroundColor: C.surface }}>{foot}</V>}
    </View>
  )
}

// One post: whose it is, the photo or video, likes and comments, and what was written about it.
export function PostCard({ post: p, slug, own, name, logo, lang, on, muted, onMute, tools, onName }: {
  post: Post; slug: string; own?: boolean; name: string; logo?: string | null; lang: string; on: boolean; muted: boolean; onMute: () => void; tools?: ReactNode; onName?: () => void
}) {
  const max = useWindowDimensions().height * 0.6, env = useEnv()
  const client = useQueryClient(), go = useGo(), { isAuthenticated } = useCustomerAuth()
  const [talk, setTalk] = useState(false), sending = useRef(false)
  const likes = p.likeCount ?? 0, comments = p.commentCount ?? 0
  async function like(liked: boolean) {
    if (!isAuthenticated) { go(`/login?next=${encodeURIComponent(`/${slug}`)}`); return }
    if (sending.current || !!p.liked === liked) return
    sending.current = true
    // Shown at once; put back when it could not be sent.
    patchPost(client, p.id, () => ({ liked, likeCount: Math.max(0, likes + (liked ? 1 : -1)) }))
    try {
      const { likeCount } = (await customerApi.post<{ likeCount: number }>(`/customer/posts/${p.id}/like`, { liked })).data
      patchPost(client, p.id, () => ({ likeCount }))
    } catch (err) {
      patchPost(client, p.id, () => ({ liked: !liked, likeCount: likes }))
      toast(apiError(err) ?? tr(lang, 'somethingWentWrong'))
    } finally { sending.current = false }
  }
  const who = <><Avatar name={name} url={logo} s={38} /><V c="flex-1"><T c="truncate font-semibold">{bdi(name)}</T><T c="a-mu">{bdi(formatDay(new Date(p.createdAt), lang, 'short'))}</T></V></>
  const count = (n: number) => n > 0 && <T c="font-semibold text-[15px]">{n}</T>
  return (
    <View style={{ marginBottom: 14 }}>
      {/* Whose it is stands on the left in every language (owner, 2027-01-01). */}
      <EnvCtx.Provider value={{ ...env, rtl: false }}>
        <V {...dirOf(false)} c="flex items-center gap-3 px-4 py-3" s={{ direction: 'ltr' }}>{onName ? <B c="flex-1 flex items-center gap-3" label={name} onPress={onName}>{who}</B> : who}{tools}</V>
      </EnvCtx.Provider>
      {p.isVideo ? <Video post={p} lang={lang} muted={muted} onMute={onMute} on={on} max={max} /> : <Photos post={p} max={max} lang={lang} onTwice={own || p.likeCount === undefined ? undefined : () => void like(true)} />}
      {p.likeCount !== undefined && (
        <V c="flex items-center gap-5 px-4 pt-1">
          {own ? <V c="flex items-center gap-1.5 min-h-[44px]" aria-label={`${tr(lang, 'likeIt')}: ${likes}`}><Icon n="heart" s={25} /><T c="font-semibold text-[15px]">{likes}</T></V>
            : <B c={`flex items-center gap-1.5 min-h-[44px] min-w-[44px] ${p.liked ? 'a-red' : ''}`} aria-pressed={!!p.liked} label={`${tr(lang, p.liked ? 'unlikeIt' : 'likeIt')}, ${likes}`} onPress={() => void like(!p.liked)}><Icon n="heart" s={25} fill={p.liked} />{count(likes)}</B>}
          {(own || p.commentsOpen) && <B c="flex items-center gap-1.5 min-h-[44px] min-w-[44px]" label={`${tr(lang, 'cmT')}, ${comments}`} onPress={() => setTalk(true)}><Icon n="chat" s={24} />{own ? <T c="font-semibold text-[15px]">{comments}</T> : count(comments)}</B>}
          {own && p.commentsOpen === false && <T c="a-mu flex-1">{tr(lang, 'cmShut')}</T>}
          {/* The website's address: it opens this post in the app, or on the website without it. */}
          <B c="items-center justify-center min-h-[44px] min-w-[44px]" s={{ marginStart: 'auto' }} label={tr(lang, 'sharePost')} onPress={() => shareLink(lang, `${SITE_URL}/${slug}?post=${p.id}`, name)}><Icon n="share" s={24} /></B>
        </V>
      )}
      {p.caption && <T auto c="px-4 pt-1.5 pb-2"><T c="font-semibold" onPress={onName}>{bdi(name)}</T>{' '}{p.caption}</T>}
      {talk && <Comments post={p} slug={slug} logo={logo} lang={lang} own={own} onClose={() => setTalk(false)} />}
    </View>
  )
}

// The photos of a post, one beside the other, moved with a finger in the direction the screen is read. As wide as the
// screen and as tall as the first one is, up to `max`. A right-to-left one is turned over, like the lines in kit/ui.
const TURN = [{ scaleX: -1 }]
function Photos({ post, max, lang, onTwice }: { post: Post; max: number; lang: string; onTwice?: () => void }) {
  const C = useColors(), { rtl } = useEnv(), w = Math.min(useWindowDimensions().width, 620)
  const [ratio, setRatio] = useState(0.8), [at, setAt] = useState(0)
  const urls = [post.url, ...(post.moreUrls ?? [])], n = urls.length, h = Math.min(max, w / ratio)
  const one = (url: string, i: number) => (
    <Photo url={url} h={h} w={w} label={[n > 1 && tr(lang, 'photoNo').replace('{n}', String(i + 1)).replace('{all}', String(n)), post.caption ?? (n > 1 ? '' : tr(lang, 'postP'))].filter(Boolean).join(': ')} onRatio={i ? undefined : setRatio} onTwice={onTwice} />
  )
  if (n === 1) return one(urls[0], 0)
  return (
    <View>
      <ScrollView {...dirOf(false)} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32} onScroll={(e) => setAt(Math.max(0, Math.min(n - 1, Math.round(e.nativeEvent.contentOffset.x / w))))}
        style={[{ width: w, height: h, direction: 'ltr', backgroundColor: '#000' }, rtl && { transform: TURN }]}>
        {/* One that is two away loads when it gets nearer. */}
        {urls.map((url, i) => <View key={url} style={[{ width: w, height: h }, rtl && { transform: TURN }]}>{Math.abs(i - at) < 2 && one(url, i)}</View>)}
      </ScrollView>
      <V c="a-shade" s={{ position: 'absolute', top: 12, end: 12, paddingHorizontal: 10, height: 28 }} pointerEvents="none" accessible={false}><T ltr c="text-[13px] font-semibold">{`${at + 1}/${n}`}</T></V>
      <V c="flex justify-center gap-1.5 pt-2.5" accessible={false}>{urls.map((url, i) => <View key={url} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: i === at ? C.accent : C.off, opacity: i === at ? 1 : 0.5 }} />)}</V>
    </View>
  )
}
// Fills its place when only a little of it is cut off, else it is shown whole.
function Photo({ url, w, h, label, onRatio, onTwice }: { url: string; w: number; h: number; label: string; onRatio?: (r: number) => void; onTwice?: () => void }) {
  const [own, setOwn] = useState(0), last = useRef(0), fit = own / (w / h)
  const picture = <Image source={mediaUrl(url)} accessibilityLabel={label} contentFit={fit > 0.8 && fit < 1.25 ? 'cover' : 'contain'} transition={150} onLoad={(e) => { const r = e.source.width / e.source.height; setOwn(r); onRatio?.(r) }} style={{ width: '100%', height: h, backgroundColor: '#000' }} />
  // Two quick taps like it.
  return onTwice ? <Pressable accessible={false} onPress={(e) => { const at = e.nativeEvent.timestamp; if (at - last.current < 350) onTwice(); last.current = at }}>{picture}</Pressable> : picture
}

// Plays while it is on the screen and stops when scrolled away. The app's own buttons, not the phone's player.
function Video({ post, lang, muted, onMute, on, max }: { post: Post; lang: string; muted: boolean; onMute: () => void; on: boolean; max: number }) {
  const C = useColors(), { width } = useWindowDimensions()
  const player = useVideoPlayer(mediaUrl(post.url), (p) => { p.loop = true; p.timeUpdateEventInterval = 0.25 })
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing })
  const time = useEvent(player, 'timeUpdate')
  const { videoTrack } = useEvent(player, 'videoTrackChange', { videoTrack: player.videoTrack })
  useEffect(() => { player.muted = muted }, [player, muted])
  useEffect(() => { if (on) player.play(); else player.pause() }, [player, on])
  const size = videoTrack?.size, ratio = size && size.height > 0 ? size.width / size.height : 0.8
  return (
    <View style={{ width: '100%', height: Math.min(max, Math.min(width, 620) / ratio), backgroundColor: '#000', overflow: 'hidden' }}>
      {!isPlaying && !time && post.coverUrl && <Image source={mediaUrl(post.coverUrl)} style={StyleSheet.absoluteFill} contentFit="contain" />}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      <B flat s={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]} label={tr(lang, isPlaying ? 'pauseW' : 'playW')} onPress={() => { if (player.playing) player.pause(); else player.play() }}>
        {!isPlaying && <V c="a-shade" s={{ width: 74, height: 74 }}><Icon n="play" s={34} fill /></V>}
      </B>
      <B c="a-shade" s={{ position: 'absolute', bottom: 14, end: 14, width: 44, height: 44 }} label={tr(lang, muted ? 'soundOn' : 'soundOff')} onPress={onMute}><Icon n={muted ? 'mute' : 'sound'} s={20} /></B>
      <View style={{ position: 'absolute', bottom: 0, start: 0, height: 3, width: `${Math.min(100, ((time?.currentTime ?? 0) / (player.duration || 1)) * 100)}%`, backgroundColor: C.accent }} />
    </View>
  )
}
