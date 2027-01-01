import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { Image } from 'expo-image'
import { useVideoPlayer, VideoView } from 'expo-video'
import type { AxiosInstance } from 'axios'
import { API_URL } from '../lib/config'
import { call, openExternal } from '../lib/native'
import { waysTo } from '../customer/place'
import { B, Icon, ltr, Menu, T, toast, useColors, useEnv, V, type At, type IconName } from '../kit/ui'
import { useInk } from '../kit/box'
import { dirOf } from '../kit/env'
import { Portal } from '../kit/overlay'
import { tr } from '../strings'
import type { Side } from '../util'
import { Audio, bareName, bring, clock, CONTACT, fileSize, kindOf, placeIn, plays, signedIn, voiceLength } from './media'

// What a message carries besides words: a photo, a video, a voice message, a document, a contact, a place.
export type Attached = { id: string; fileName: string; contentType: string; size?: number }
type Props = { http: AxiosInstance; url: string; file: Attached; lang: string; side: Side; text: string }

// What to say about a message in a list, when it has no words of its own.
export function wordFor(lang: string, text: string, type: string | null | undefined, hasFile: boolean): string {
  if (placeIn(text)) return tr(lang, 'locationT')
  if (type === CONTACT) return `${tr(lang, 'atContact')}: ${text.split('\n')[0]}`
  if (text || !hasFile) return text
  return tr(lang, type?.startsWith('image/') ? 'photoW' : type?.startsWith('video/') ? 'videoW' : type?.startsWith('audio/') ? 'voiceW' : 'file')
}

export function Attachment(p: Props) {
  const { file } = p
  if (file.contentType.startsWith('image/')) return <Photo {...p} />
  if (file.contentType === CONTACT) return <Person {...p} />
  if (plays(file.contentType)) return file.contentType.startsWith('video/') ? <Film {...p} /> : <Voice {...p} />
  return <Doc {...p} />
}

// Outside the app, in the phone's own page, which can also save and share it.
async function openOutside({ http, url, lang }: Pick<Props, 'http' | 'url' | 'lang'>) {
  try {
    const { data } = await http.get<{ path: string }>(`${url}/link`)
    await openExternal(`${API_URL}${data.path}`)
  } catch { toast(tr(lang, 'loadFail')) }
}

const Tile = ({ n, busy }: { n: IconName; busy?: boolean }) => {
  const ink = useInk()
  return <View style={{ width: 42, height: 42, borderRadius: 999, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><View style={[StyleSheet.absoluteFill, { backgroundColor: ink, opacity: 0.14 }]} />{busy ? <ActivityIndicator color={ink} /> : <Icon n={n} s={20} />}</View>
}

function Doc(p: Props) {
  const { file, lang } = p, end = kindOf(file.fileName)
  return (
    <B c="flex items-center gap-3 mb-1 min-h-[48px]" label={`${tr(lang, 'file')}: ${file.fileName}`} onPress={() => void openOutside(p)}>
      <Tile n="doc" />
      <V s={{ flexShrink: 1 }}><T auto numberOfLines={2} c="text-[16px] font-medium">{bareName(file.fileName) || tr(lang, 'file')}</T><T c="text-[12px] opacity-75">{ltr([end, file.size && fileSize(file.size)].filter(Boolean).join(' · '))}</T></V>
    </B>
  )
}

function Photo(p: Props) {
  const { url, side, file, lang } = p
  const [ratio, setRatio] = useState(1.4), [open, setOpen] = useState(false)
  // One object for as long as it is shown: a new one would load the photo again.
  const photo = useMemo(() => signedIn(url, side), [url, side])
  const width = Math.min(230, 256 * ratio)
  return (
    <B flat label={tr(lang, 'photoW')} onPress={() => setOpen(true)} s={{ marginBottom: 8 }}>
      <Image source={photo} accessibilityLabel={file.fileName} contentFit="cover" transition={150}
        onLoad={(e) => setRatio(e.source.width / e.source.height)} style={{ width, height: width / ratio, maxWidth: '100%', borderRadius: 12, backgroundColor: 'rgba(0,0,0,.12)' }} />
      {open && <Full p={p} onClose={() => setOpen(false)}><Zoom><Image source={photo} accessibilityLabel={file.fileName} contentFit="contain" style={{ flex: 1 }} /></Zoom></Full>}
    </B>
  )
}
function Zoom({ children }: { children: React.ReactNode }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  return <ScrollView style={{ flex: 1 }} onLayout={(e) => setSize(e.nativeEvent.layout)} maximumZoomScale={4} minimumZoomScale={1} centerContent showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>{size && <View style={{ width: size.width, height: size.height }}>{children}</View>}</ScrollView>
}

function Film(p: Props) {
  const { url, side, file, lang } = p
  const [busy, setBusy] = useState(false), [uri, setUri] = useState<string | null>(null)
  async function open() {
    setBusy(true)
    try { setUri(await bring(file.id, file.contentType, url, side)) } catch { toast(tr(lang, 'loadFail')) } finally { setBusy(false) }
  }
  return (
    <>
      <B label={tr(lang, 'videoW')} disabled={busy} onPress={() => void open()} s={{ width: 230, maxWidth: '100%', height: 140, borderRadius: 12, marginBottom: 8, backgroundColor: '#11181d', alignItems: 'center', justifyContent: 'center' }}>
        <V c="a-shade" s={{ width: 56, height: 56 }}>{busy ? <ActivityIndicator color="#fff" /> : <Icon n="play" s={26} fill />}</V>
        <T ink="#ffffff" c="text-[12px]" s={{ position: 'absolute', bottom: 8, start: 12 }}>{tr(lang, 'videoW')}{file.size ? <>{' · '}{ltr(fileSize(file.size))}</> : null}</T>
      </B>
      {uri && <Full p={p} onClose={() => setUri(null)}><Playing uri={uri} /></Full>}
    </>
  )
}
function Playing({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri)
  useEffect(() => { player.play() }, [player])
  return <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls />
}

// The whole screen for one photo or video.
function Full({ p, children, onClose }: { p: Props; children: React.ReactNode; onClose: () => void }) {
  const { rtl, sat, sab } = useEnv(), { width, height } = useWindowDimensions()
  return (
    <Portal onClose={onClose}>
      <View {...dirOf(rtl)} aria-modal role="dialog" aria-label={tr(p.lang, p.file.contentType.startsWith('video/') ? 'videoW' : 'photoW')} style={[StyleSheet.absoluteFill, { direction: rtl ? 'rtl' : 'ltr', width, height, backgroundColor: '#000', paddingTop: sat, paddingBottom: sab }]}>
        <V c="flex items-center justify-between px-3 min-h-[60px]" ink="#ffffff">
          <B c="a-ic" ink="#ffffff" label={tr(p.lang, 'close')} onPress={onClose}><Icon n="x" color="#fff" /></B>
          <B c="a-ic" ink="#ffffff" label={tr(p.lang, 'saveFile')} onPress={() => void openOutside(p)}><Icon n="share" color="#fff" /></B>
        </V>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    </Portal>
  )
}

// Only one voice message sounds at a time.
let quiet: (() => void) | null = null
function Voice({ url, side, file, lang }: Props) {
  const [busy, setBusy] = useState(false), [uri, setUri] = useState<string | null>(null), long = voiceLength(file.fileName)
  async function start() {
    setBusy(true)
    try { setUri(await bring(file.id, file.contentType, url, side)) } catch { toast(tr(lang, 'loadFail')) } finally { setBusy(false) }
  }
  return uri ? <Sound uri={uri} lang={lang} long={long} /> : <VoiceRow lang={lang} busy={busy} time={long ? clock(long) : file.size ? fileSize(file.size) : ''} part={0} onPress={() => void start()} />
}
function VoiceRow({ lang, busy, on, time, part, onPress }: { lang: string; busy?: boolean; on?: boolean; time: string; part: number; onPress: () => void }) {
  const ink = useInk()
  return (
    <B c="flex items-center gap-3 mb-1" s={{ width: 214, maxWidth: '100%' }} label={`${tr(lang, on ? 'pauseW' : 'playW')}: ${tr(lang, 'voiceW')}`} disabled={busy} onPress={onPress}>
      <Tile n={on ? 'pause' : 'play'} busy={busy} />
      <V c="flex-1 gap-2">
        <View style={{ height: 4, borderRadius: 999, overflow: 'hidden' }}><View style={[StyleSheet.absoluteFill, { backgroundColor: ink, opacity: 0.25 }]} /><View style={{ width: `${Math.min(100, part * 100)}%`, height: 4, backgroundColor: ink }} /></View>
        <V c="flex items-center gap-1"><Icon n="mic" s={13} /><T c="text-[12px] opacity-75">{ltr(time)}</T></V>
      </V>
    </B>
  )
}
function Sound({ uri, lang, long }: { uri: string; lang: string; long: number }) {
  const { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } = Audio!
  const player = useAudioPlayer({ uri }, { updateInterval: 200 }), now = useAudioPlayerStatus(player)
  const total = Number.isFinite(now.duration) && now.duration > 0 ? now.duration : long
  const play = () => {
    const stop = () => { try { player.pause() } catch { /* already gone */ } }
    if (quiet) quiet()
    quiet = stop
    // Heard also when the phone's side switch is on silent, as in any chat.
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {}).then(() => { if (quiet === stop) player.play() })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the tap that brought it
  useEffect(() => { play() }, [])
  useEffect(() => { if (now.didJustFinish) { player.pause(); void player.seekTo(0) } }, [now.didJustFinish, player])
  return <VoiceRow lang={lang} on={now.playing} time={clock(now.playing || now.currentTime > 0.2 ? now.currentTime : total)} part={total ? now.currentTime / total : 0} onPress={() => { if (now.playing) player.pause(); else play() }} />
}

// The name and the numbers are also the words of the message.
function Person(p: Props) {
  const { text, lang } = p, [at, setAt] = useState<At | null>(null)
  const [name, ...phones] = text.split('\n').filter(Boolean)
  return (
    <>
      <B c="flex items-center gap-3 min-h-[48px]" label={`${tr(lang, 'atContact')}: ${name ?? ''}`} onPress={setAt}>
        <Tile n="user" /><V s={{ flexShrink: 1 }}><T auto c="text-[16px] font-medium">{name || tr(lang, 'atContact')}</T>{phones.map((x) => <T key={x} c="text-[14px] opacity-75">{ltr(x)}</T>)}</V>
      </B>
      {at && <Menu at={at} label={name ?? tr(lang, 'atContact')} onClose={() => setAt(null)} items={[
        ...phones.map((x) => ({ key: x, icon: 'phone' as const, title: tr(lang, 'call'), sub: `\u2066${x}\u2069`, onClick: () => call(x.replace(/[^\d+*#]/g, '')) })),
        { icon: 'plus', title: tr(lang, 'saveContact'), onClick: () => { setTimeout(() => void openOutside(p), 60) } },
      ]} />}
    </>
  )
}

export function PlaceCard({ at: spot, lang }: { at: { latitude: number; longitude: number }; lang: string }) {
  const [at, setAt] = useState<At | null>(null)
  return (
    <>
      <B c="flex items-center gap-3 min-h-[48px]" label={`${tr(lang, 'locationT')}, ${tr(lang, 'directions')}`} onPress={setAt}>
        <Tile n="pin" /><V s={{ flexShrink: 1 }}><T c="text-[16px] font-medium">{tr(lang, 'locationT')}</T><T c="text-[14px] opacity-75">{tr(lang, 'placeOpen')}</T></V>
      </B>
      {at && <Menu at={at} label={tr(lang, 'directions')} onClose={() => setAt(null)} items={waysTo({ mapUrl: null, addressLine: null, city: null, ...spot })} />}
    </>
  )
}
