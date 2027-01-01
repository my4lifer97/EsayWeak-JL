import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useEvent } from 'expo'
import { Image } from 'expo-image'
import { useVideoPlayer, VideoView } from 'expo-video'
import { mediaUrl } from '../lib/media'
import { B, Icon, T, useColors, useEnv, V, type Scroller } from '../kit/ui'
import { dirOf } from '../kit/env'
import { tr } from '../strings'
import type { Post } from '../customer/data'

// The server keeps every video under one of these endings (PostMedia.VideoExtensionAsync).
const isVideoUrl = (url: string) => /\.(mp4|webm)$/i.test(url)
export const hasVideo = (p: Post) => p.isVideo || !!p.moreUrls?.some(isVideoUrl)

// A tap, and two quick ones. `now`: the first counts at once and not only when no second comes.
function useTaps(one?: () => void, two?: () => void, now?: boolean) {
  const last = useRef(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return () => {
    const at = Date.now(), second = !!two && at - last.current < 300
    last.current = second ? 0 : at
    clearTimeout(timer.current)
    if (now || !two) one?.()
    else if (!second && one) timer.current = setTimeout(one, 300)
    if (second) two()
  }
}

// The photos and videos of a post, one beside the other, moved with a finger in the direction the screen is read. As wide as
// the screen and as tall as the first one is, up to `max`; or whole inside a `box`. Only the video in view plays.
// `start`: which one is in view, `onAt`: another one is. A post and its full-screen view keep each other on the same one.
// A right-to-left row is turned over, like the lines in kit/ui.
const TURN = [{ scaleX: -1 }]
type Props = { post: Post; lang: string; max?: number; box?: { w: number; h: number }; on: boolean; muted: boolean; onMute?: () => void; onTap?: () => void; onTwice?: () => void; start?: number; onAt?: (i: number) => void }
export function Media({ post, lang, max = 0, box, on, muted, onMute, onTap, onTwice, start = 0, onAt }: Props) {
  const C = useColors(), { rtl } = useEnv(), screen = useWindowDimensions().width, w = box?.w ?? Math.min(screen, 620)
  const [ratio, setRatio] = useState(0.8), [at, setAt] = useState(start), row = useRef<Scroller>(null), here = useRef(start), ready = useRef(false)
  const [first] = useState({ x: start * w, y: 0 })
  const urls = [post.url, ...(post.moreUrls ?? [])], n = urls.length, h = box?.h ?? Math.min(max, w / ratio)
  const one = (url: string, i: number) => {
    const video = i ? isVideoUrl(url) : post.isVideo
    const label = [tr(lang, video ? 'postV' : 'postP') + (n > 1 ? ` ${tr(lang, 'nOf').replace('{n}', String(i + 1)).replace('{all}', String(n))}` : ''), post.caption].filter(Boolean).join(': ')
    const same = { url, w, h, label, whole: !!box, onRatio: i ? undefined : setRatio, onTap, onTwice }
    return video ? <Video {...same} cover={i ? null : post.coverUrl} lang={lang} on={on && i === at} muted={muted} onMute={onMute} /> : <Photo {...same} />
  }
  const show = (i: number) => row.current?.scrollTo({ x: i * w, animated: false })
  useEffect(() => { if (ready.current && start !== here.current) { here.current = start; setAt(start); show(start) } }, [start]) // eslint-disable-line react-hooks/exhaustive-deps
  const moved = (x: number) => {
    const i = Math.max(0, Math.min(n - 1, Math.round(x / w)))
    // Before it stands on its first one it may say that it is at the beginning.
    if (!ready.current || i === here.current) return
    here.current = i; setAt(i); onAt?.(i)
  }
  if (n === 1) return one(urls[0], 0)
  return (
    <View>
      <ScrollView ref={row} {...dirOf(false)} contentOffset={first} onContentSizeChange={() => { if (ready.current) return; show(here.current); setTimeout(() => { ready.current = true }, 60) }} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32} onScroll={(e) => moved(e.nativeEvent.contentOffset.x)}
        style={[{ width: w, height: h, direction: 'ltr', backgroundColor: '#000' }, rtl && { transform: TURN }]}>
        {/* One that is two away loads when it gets nearer. */}
        {urls.map((url, i) => <View key={url} style={[{ width: w, height: h }, rtl && { transform: TURN }]}>{Math.abs(i - at) < 2 && one(url, i)}</View>)}
      </ScrollView>
      <V c="a-shade" s={{ position: 'absolute', top: 12, end: 12, paddingHorizontal: 10, height: 28 }} pointerEvents="none" accessible={false}><T ltr c="text-[13px] font-semibold">{`${at + 1}/${n}`}</T></V>
      {!box && <V c="flex justify-center gap-1.5 pt-2.5" accessible={false}>{urls.map((url, i) => <View key={url} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: i === at ? C.accent : C.off, opacity: i === at ? 1 : 0.5 }} />)}</V>}
    </View>
  )
}

type One = { url: string; w: number; h: number; label: string; whole: boolean; onRatio?: (r: number) => void; onTap?: () => void; onTwice?: () => void }
// Fills its place when only a little of it is cut off, else it is shown whole.
function Photo({ url, w, h, label, whole, onRatio, onTap, onTwice }: One) {
  const [own, setOwn] = useState(0), fit = own / (w / h), tap = useTaps(onTap, onTwice)
  const picture = <Image source={mediaUrl(url)} accessibilityLabel={label} accessible={!onTap} contentFit={!whole && fit > 0.8 && fit < 1.25 ? 'cover' : 'contain'} transition={150} onLoad={(e) => { const r = e.source.width / e.source.height; setOwn(r); onRatio?.(r) }} style={{ width: '100%', height: h, backgroundColor: '#000' }} />
  return onTap || onTwice ? <Pressable accessible={!!onTap} role={onTap ? 'button' : undefined} aria-label={onTap ? label : undefined} onPress={tap}>{picture}</Pressable> : picture
}

// Where each video was, so that it goes on from there when it is opened over the whole screen and when that is closed.
const reached = new Map<string, number>()
// Plays while it is on the screen and stops when scrolled away. The app's own buttons, not the phone's player.
function Video({ url, cover, h, label, lang, on, muted, onMute, onRatio, onTap, onTwice }: One & { cover: string | null; lang: string; on: boolean; muted: boolean; onMute?: () => void }) {
  const C = useColors()
  const player = useVideoPlayer(mediaUrl(url), (p) => { p.loop = true; p.timeUpdateEventInterval = 0.25 })
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing })
  const time = useEvent(player, 'timeUpdate')
  const { videoTrack } = useEvent(player, 'videoTrackChange', { videoTrack: player.videoTrack })
  const size = videoTrack?.size, ratio = size && size.height > 0 ? size.width / size.height : 0
  const tell = useRef(onRatio)
  useEffect(() => { if (ratio) tell.current?.(ratio) }, [ratio])
  useEffect(() => { player.muted = muted }, [player, muted])
  useEffect(() => {
    if (!on) { player.pause(); return }
    const was = reached.get(url)
    if (was !== undefined && Math.abs(player.currentTime - was) > 1) player.currentTime = was
    player.play()
  }, [player, on, url])
  useEffect(() => { if (on && time) reached.set(url, time.currentTime) }, [on, time, url])
  const toggle = () => { if (player.playing) player.pause(); else player.play() }
  const tap = useTaps(onTap ?? toggle, onTwice, !onTap)
  return (
    <View style={{ width: '100%', height: h, backgroundColor: '#000', overflow: 'hidden' }}>
      {!isPlaying && !time && cover && <Image source={mediaUrl(cover)} style={StyleSheet.absoluteFill} contentFit="contain" />}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      <B flat s={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]} label={onTap ? label : tr(lang, isPlaying ? 'pauseW' : 'playW')} onPress={tap}>
        {!isPlaying && <V c="a-shade" s={{ width: 74, height: 74 }}><Icon n="play" s={34} fill /></V>}
      </B>
      {onMute && <B c="a-shade" s={{ position: 'absolute', bottom: 14, end: 14, width: 44, height: 44 }} label={tr(lang, muted ? 'soundOn' : 'soundOff')} onPress={onMute}><Icon n={muted ? 'mute' : 'sound'} s={20} /></B>}
      <View style={{ position: 'absolute', bottom: 0, start: 0, height: 3, width: `${Math.min(100, ((time?.currentTime ?? 0) / (player.duration || 1)) * 100)}%`, backgroundColor: C.accent }} />
    </View>
  )
}
