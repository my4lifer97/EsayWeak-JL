import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, FlatList, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { StatusBar } from 'expo-status-bar'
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
import { Lean, readsRtl } from './Lean'
import { hasVideo, Media } from './PostMedia'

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
export function Sign({ n, start, low }: { n: IconName; start?: boolean; low?: boolean }) {
  return <V c="a-shade" s={{ position: 'absolute', ...(low ? { bottom: 8 } : { top: 8 }), width: 28, height: 28, ...(start ? { start: 8 } : { end: 8 }) }}><Icon n={n} s={16} fill={n !== 'photos'} /></V>
}

export function PostGrid({ posts, lang, onOpen, first }: { posts: Post[]; lang: string; onOpen: (id: string) => void; first?: ReactNode[] }) {
  const C = useColors(), { width } = useWindowDimensions()
  const w = (Math.min(width, 620) - 6) / 3
  const cell = { width: w, height: w * 1.25, overflow: 'hidden', backgroundColor: C.up } as const
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2.99, marginHorizontal: -20 }}>
      {first?.map((x, i) => <View key={i} style={cell}>{x}</View>)}
      {posts.map((p) => (
        <B key={p.id} s={cell} label={[tr(lang, p.isVideo ? 'postV' : 'postP'), p.caption].filter(Boolean).join(': ') + (p.pinned ? `, ${tr(lang, 'pinned')}` : '')} onPress={() => onOpen(p.id)}>
          <Still post={p} />{p.pinned && <Sign n="tack" start />}{p.moreUrls?.length ? <Sign n="photos" /> : p.isVideo && <Sign n="play" />}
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
      <V c="flex items-center gap-2 px-5 min-h-[64px]"><BackBtn lang={lang} onPress={onClose} /><T role="heading" c="flex-1 ms-1 truncate text-[19px] font-semibold">{bdi(name)}</T></V>
      <FlatList ref={list} data={posts} extraData={[seen, muted]} keyExtractor={(p) => p.id} style={{ flex: 1, width: '100%', maxWidth: 620, alignSelf: 'center' }} contentContainerStyle={{ paddingBottom: 30 + (foot ? 0 : sab) }}
        initialNumToRender={start + 2} windowSize={5} viewabilityConfig={watch.viewabilityConfig} onViewableItemsChanged={watch.onViewableItemsChanged}
        onLayout={() => { if (start) setTimeout(() => list.current?.scrollToIndex({ index: start, animated: false }), 50) }} onScrollToIndexFailed={(e) => { setTimeout(() => list.current?.scrollToIndex({ index: e.index, animated: false }), 200) }}
        renderItem={({ item: p }) => <PostCard post={p} slug={slug} own={own} name={name} logo={logo} lang={lang} on={seen === p.id} muted={muted} onMute={() => setMuted(!muted)} tools={tools?.(p)} />} />
      {foot && <V c="px-5 pt-3" s={{ paddingBottom: 14 + sab, backgroundColor: C.surface }}>{foot}</V>}
    </View>
  )
}

// One post: whose it is, its photos and videos, likes and comments, and what was written about it. A tap on the picture
// opens it over the whole screen.
export function PostCard({ post: p, slug, own, name, logo, lang, on, muted, onMute, tools, onName }: {
  post: Post; slug: string; own?: boolean; name: string; logo?: string | null; lang: string; on: boolean; muted: boolean; onMute: () => void; tools?: ReactNode; onName?: () => void
}) {
  const max = useWindowDimensions().height * 0.6, env = useEnv()
  const client = useQueryClient(), go = useGo(), { isAuthenticated } = useCustomerAuth()
  const [talk, setTalk] = useState<'read' | 'write' | null>(null), [full, setFull] = useState(false), [item, setItem] = useState(0), sending = useRef(false)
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
  const twice = own || p.likeCount === undefined ? undefined : () => void like(true)
  const share = () => shareLink(lang, `${SITE_URL}/${slug}?post=${p.id}`, name)
  const who = <><Avatar name={name} url={logo} s={38} /><V c="flex-1"><T c="truncate font-semibold">{bdi(name)}</T><T c="a-mu">{bdi(formatDay(new Date(p.createdAt), lang, 'short'))}</T></V></>
  const count = (n: number) => n > 0 && <T c="font-semibold text-[15px]">{n}</T>
  return (
    <View style={{ marginBottom: 14 }}>
      {/* Whose it is stands on the left in every language (owner, 2027-01-01). */}
      <EnvCtx.Provider value={{ ...env, rtl: false }}>
        <V {...dirOf(false)} c="flex items-center gap-3 px-4 py-3" s={{ direction: 'ltr' }}>{onName ? <B c="flex-1 flex items-center gap-3" label={name} onPress={onName}>{who}</B> : who}{tools}</V>
      </EnvCtx.Provider>
      <Media post={p} lang={lang} max={max} on={on && !full} muted={muted} onMute={onMute} start={item} onAt={setItem} onTap={() => setFull(true)} onTwice={twice} />
      {p.likeCount !== undefined && (
        <V c="flex items-center gap-5 px-4 pt-1">
          {own ? <V c="flex items-center gap-1.5 min-h-[44px]" aria-label={`${tr(lang, 'likeIt')}: ${likes}`}><Icon n="heart" s={25} /><T c="font-semibold text-[15px]">{likes}</T></V>
            : <B c={`flex items-center gap-1.5 min-h-[44px] min-w-[44px] ${p.liked ? 'a-red' : ''}`} aria-pressed={!!p.liked} label={`${tr(lang, p.liked ? 'unlikeIt' : 'likeIt')}, ${likes}`} onPress={() => void like(!p.liked)}><Icon n="heart" s={25} fill={p.liked} />{count(likes)}</B>}
          {(own || p.commentsOpen) && <B c="flex items-center gap-1.5 min-h-[44px] min-w-[44px]" label={`${tr(lang, 'cmT')}, ${comments}`} onPress={() => setTalk('read')}><Icon n="chat" s={24} />{own ? <T c="font-semibold text-[15px]">{comments}</T> : count(comments)}</B>}
          {own && p.commentsOpen === false && <T c="a-mu flex-1">{tr(lang, 'cmShut')}</T>}
          {/* The website's address: it opens this post in the app, or on the website without it. */}
          <B c="items-center justify-center min-h-[44px] min-w-[44px]" s={{ marginStart: 'auto' }} label={tr(lang, 'sharePost')} onPress={share}><Icon n="share" s={24} /></B>
        </V>
      )}
      {p.caption && <Caption name={name} text={p.caption} onName={onName} />}
      {full && <Portal onClose={() => setFull(false)}><Full post={p} start={item} onAt={setItem} own={own} name={name} logo={logo} lang={lang} talk={!!talk} onTalk={setTalk} onLike={() => void like(!p.liked)} onTwice={twice} onShare={share} onName={onName} onClose={() => setFull(false)} /></Portal>}
      {talk && <Comments post={p} slug={slug} logo={logo} lang={lang} own={own} low={full} write={talk === 'write'} onClose={() => setTalk(null)} />}
    </View>
  )
}

// The business's name stays on the left. English words go on after it; Hebrew and Arabic ones stand on the right, beside it.
function Caption({ name, text, onName }: { name: string; text: string; onName?: () => void }) {
  const who = <T c="font-semibold" onPress={onName}>{bdi(name)}</T>
  if (!readsRtl(text)) return <Lean s={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 }}><T>{who}{' '}{text}</T></Lean>
  return (
    <Lean s={{ flexDirection: 'row', gap: 14, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 }}>
      <View style={{ maxWidth: '40%' }}>{who}</View>
      <Lean rtl s={{ flex: 1 }}><T>{text}</T></Lean>
    </Lean>
  )
}

// One post over the whole screen, as on Instagram (owner, 2027-01-01): always dark, its buttons in a column on the right, whose it
// is and the words at the bottom. While the comments are open it gets small above them and its video goes on.
const WHITE = '#fff', TOP = 56, WRITE = 66
function Full({ post: p, start, onAt, own, name, logo, lang, talk, onTalk, onLike, onTwice, onShare, onName, onClose }: {
  post: Post; start: number; onAt: (i: number) => void; own?: boolean; name: string; logo?: string | null; lang: string; talk: boolean; onTalk: (how: 'read' | 'write') => void
  onLike: () => void; onTwice?: () => void; onShare: () => void; onName?: () => void; onClose: () => void
}) {
  const env = useEnv(), { width, height } = useWindowDimensions(), { sat, sab } = env
  const [muted, setMuted] = useState(false), [all, setAll] = useState(false)
  const [come] = useState(() => new Animated.Value(0)), [small] = useState(() => new Animated.Value(0))
  useEffect(() => { Animated.timing(come, { toValue: 1, duration: 180, useNativeDriver: true }).start() }, [come])
  useEffect(() => { Animated.timing(small, { toValue: talk ? 1 : 0, duration: 220, useNativeDriver: true }).start() }, [small, talk])
  const known = p.likeCount !== undefined, likes = p.likeCount ?? 0, comments = p.commentCount ?? 0, writes = known && !!p.commentsOpen
  const top = sat + TOP, foot = sab + (writes ? WRITE : 12), h = height - top - foot
  // What the comments (a Sheet that is `low`) leave free.
  const room = height * 0.4 - sat - 8
  const between = (from: number, to: number) => small.interpolate({ inputRange: [0, 1], outputRange: [from, to] })
  const gone = { opacity: between(1, 0) }, touch = talk ? 'none' : 'box-none'
  const button = (n: IconName, label: string, onPress: (() => void) | undefined, count?: number, on?: boolean) => {
    const inside = <><Icon n={n} s={29} fill={on} color={on ? '#ff8f86' : WHITE} />{!!count && <T ltr c="text-[13px] font-semibold" ink={WHITE}>{count}</T>}</>
    const s = { minWidth: 52, minHeight: 52, alignItems: 'center', justifyContent: 'center', gap: 2 } as const
    return onPress ? <B s={s} label={label} on={on} onPress={onPress}>{inside}</B> : <V s={s} aria-label={label}>{inside}</V>
  }
  return (
    <Animated.View {...dirOf(false)} aria-modal role="dialog" aria-label={name} style={[StyleSheet.absoluteFill, { direction: 'ltr', backgroundColor: '#000', opacity: come }]}>
      <StatusBar style="light" />
      <Animated.View style={{ position: 'absolute', top, left: 0, width, height: h, transform: [{ translateY: between(0, sat + room / 2 - top - h / 2) }, { scale: between(1, Math.min(1, room / h)) }] }}>
        <Media post={p} lang={lang} box={{ w: width, h }} start={start} onAt={onAt} on muted={muted} onTwice={onTwice} />
      </Animated.View>
      <EnvCtx.Provider value={{ ...env, rtl: false }}>
        <Animated.View pointerEvents={touch} style={[{ position: 'absolute', top: sat, left: 12, right: 12, height: TOP, justifyContent: 'center' }, gone]}>
          <B c="a-ic" label={tr(lang, 'back')} onPress={onClose}><Icon n="back" s={26} color={WHITE} /></B>
        </Animated.View>
        <Animated.View pointerEvents={touch} style={[{ position: 'absolute', left: 0, right: 0, bottom: foot }, gone]}>
          <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0)', 'rgba(0,0,0,.75)']} style={[StyleSheet.absoluteFill, { top: -70 }]} />
          <V c="flex items-end gap-2" s={{ paddingLeft: 16, paddingRight: 8, paddingBottom: 12 }} pointerEvents="box-none">
            <V c="flex-1 gap-2" pointerEvents="box-none">
              <B c="flex items-center gap-3 self-start min-h-[44px]" label={name} disabled={!onName} onPress={onName}><Avatar name={name} url={logo} s={36} /><T c="truncate font-semibold" ink={WHITE}>{bdi(name)}</T></B>
              {p.caption && <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.35 }} scrollEnabled={all}><Lean rtl={readsRtl(p.caption)}><T c="text-[15px] leading-snug" ink={WHITE} numberOfLines={all ? undefined : 2} onPress={() => setAll(!all)}>{p.caption}</T></Lean></ScrollView>}
            </V>
            <V c="items-center gap-2">
              {known && button('heart', own ? `${tr(lang, 'likeIt')}: ${likes}` : `${tr(lang, p.liked ? 'unlikeIt' : 'likeIt')}, ${likes}`, own ? undefined : onLike, likes, p.liked)}
              {known && (own || p.commentsOpen) && button('chat', `${tr(lang, 'cmT')}, ${comments}`, () => onTalk('read'), comments)}
              {button('share', tr(lang, 'sharePost'), onShare)}
              {hasVideo(p) && button(muted ? 'mute' : 'sound', tr(lang, muted ? 'soundOn' : 'soundOff'), () => setMuted(!muted))}
            </V>
          </V>
        </Animated.View>
      </EnvCtx.Provider>
      {writes && (
        <Animated.View {...dirOf(env.rtl)} pointerEvents={touch} style={[{ position: 'absolute', left: 12, right: 12, bottom: sab, height: WRITE, justifyContent: 'center', direction: env.rtl ? 'rtl' : 'ltr' }, gone]}>
          <B s={{ height: 48, borderRadius: 24, paddingHorizontal: 20, justifyContent: 'center', backgroundColor: '#20262b' }} label={tr(lang, 'cmWrite')} onPress={() => onTalk('write')}><T ink="#c3ccd2">{tr(lang, 'cmWrite')}</T></B>
        </Animated.View>
      )}
    </Animated.View>
  )
}
