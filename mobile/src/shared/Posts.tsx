import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useEvent } from 'expo'
import { Image } from 'expo-image'
import { useVideoPlayer, VideoView } from 'expo-video'
import { formatDay } from '../lib/dateLocale'
import { mediaUrl } from '../lib/media'
import { Avatar, B, BackBtn, Icon, T, useColors, useEnv, V, type IconName } from '../kit/ui'
import { dirOf } from '../kit/env'
import { Portal } from '../kit/overlay'
import { tr } from '../strings'
import type { Post } from '../customer/data'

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
  return <V c="a-shade" s={{ position: 'absolute', top: 8, width: 28, height: 28, ...(start ? { start: 8 } : { end: 8 }) }}><Icon n={n} s={16} fill /></V>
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
          <Still post={p} />{p.pinned && <Sign n="tack" start />}{p.isVideo && <Sign n="play" />}
        </B>
      ))}
    </View>
  )
}

type ViewProps = { posts: Post[]; at: string; name: string; logo?: string | null; lang: string; onClose: () => void; foot?: ReactNode; tools?: (p: Post) => ReactNode }
export function PostView(props: ViewProps) { return <Portal onClose={props.onClose}><Viewer {...props} /></Portal> }
function Viewer({ posts, at, name, logo, lang, onClose, foot, tools }: ViewProps) {
  const C = useColors(), { rtl, sat, sab } = useEnv(), win = useWindowDimensions()
  const [muted, setMuted] = useState(false)
  const [seen, setSeen] = useState<string>(at)
  const list = useRef<FlatList<Post>>(null)
  const start = Math.max(0, posts.findIndex((p) => p.id === at))
  const [watch] = useState(() => ({ viewabilityConfig: { itemVisiblePercentThreshold: 60 }, onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item: Post }[] }) => { if (viewableItems[0]) setSeen(viewableItems[0].item.id) } }))
  return (
    <View {...dirOf(rtl)} aria-modal role="dialog" aria-label={name} style={[StyleSheet.absoluteFill, { direction: rtl ? 'rtl' : 'ltr', backgroundColor: C.bg, paddingTop: sat }]}>
      <V c="flex items-center gap-2 px-5 min-h-[64px]"><BackBtn lang={lang} onPress={onClose} /><T role="heading" c="flex-1 ms-1 truncate text-[19px] font-semibold">{name}</T></V>
      <FlatList ref={list} data={posts} extraData={[seen, muted]} keyExtractor={(p) => p.id} style={{ flex: 1, width: '100%', maxWidth: 620, alignSelf: 'center' }} contentContainerStyle={{ paddingBottom: 30 + (foot ? 0 : sab) }}
        initialNumToRender={start + 2} windowSize={5} viewabilityConfig={watch.viewabilityConfig} onViewableItemsChanged={watch.onViewableItemsChanged}
        onLayout={() => { if (start) setTimeout(() => list.current?.scrollToIndex({ index: start, animated: false }), 50) }} onScrollToIndexFailed={(e) => { setTimeout(() => list.current?.scrollToIndex({ index: e.index, animated: false }), 200) }}
        renderItem={({ item: p }) => (
          <View style={{ marginBottom: 14 }}>
            <V c="flex items-center gap-3 px-4 py-3"><Avatar name={name} url={logo} s={38} /><V c="flex-1"><T c="truncate font-semibold">{name}</T><T c="a-mu">{formatDay(new Date(p.createdAt), lang, 'short')}</T></V>{tools?.(p)}</V>
            {p.isVideo ? <Video post={p} lang={lang} muted={muted} onMute={() => setMuted(!muted)} on={seen === p.id} max={win.height * 0.68} /> : <Media post={p} max={win.height * 0.68} label={p.caption ?? tr(lang, 'postP')} />}
            {p.caption && <T auto c="px-4 py-3">{p.caption}</T>}
          </View>
        )} />
      {foot && <V c="px-5 pt-3" s={{ paddingBottom: 14 + sab, backgroundColor: C.surface }}>{foot}</V>}
    </View>
  )
}

// As wide as the screen and as tall as the photo is, up to `max`.
function Media({ post, max, label }: { post: Post; max: number; label: string }) {
  const [ratio, setRatio] = useState(0.8), { width } = useWindowDimensions()
  return <Image source={mediaUrl(post.url)} accessibilityLabel={label} contentFit="contain" transition={150} onLoad={(e) => setRatio(e.source.width / e.source.height)} style={{ width: '100%', height: Math.min(max, Math.min(width, 620) / ratio), backgroundColor: '#000' }} />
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
    <View style={{ width: '100%', height: Math.min(max, Math.min(width, 620) / ratio), backgroundColor: '#000' }}>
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
