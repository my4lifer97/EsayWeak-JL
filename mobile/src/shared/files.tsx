import { useRef, useState, type ReactNode } from 'react'
import { Platform } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'
import type { VideoThumbnail } from 'expo-video'
import { Loading, Menu, Sheet, T, toast, type At, type MenuItem } from '../kit/ui'
import { tr } from '../strings'

export type Picked = { uri: string; name: string; type: string; size?: number; video?: boolean }
export const MAX_VIDEO_BYTES = 60 * 1024 * 1024 // PostMedia.MaxVideoBytes on the server

// A file as a form sends it: a phone reads it from its address, a browser needs its content.
export async function toForm(files: Record<string, Picked | Picked[]>, texts: Record<string, string> = {}) {
  const form = new FormData()
  for (const [key, f] of Object.entries(files).flatMap(([k, v]) => [v].flat().map((x) => [k, x] as const))) {
    if (Platform.OS === 'web') form.append(key, await (await fetch(f.uri)).blob(), f.name)
    else form.append(key, { uri: f.uri, name: f.name, type: f.type } as unknown as Blob)
  }
  for (const [key, v] of Object.entries(texts)) form.append(key, v)
  return form
}
export const FORM = { headers: { 'Content-Type': 'multipart/form-data' } }

async function jpeg(source: string | ImageRef | VideoThumbnail, width: number, height: number, side: number): Promise<Picked> {
  const work = ImageManipulator.manipulate(source as string)
  if (Math.max(width, height) > side) work.resize(width >= height ? { width: side } : { height: side })
  const { uri } = await (await work.renderAsync()).saveAsync({ compress: 0.85, format: SaveFormat.JPEG })
  return { uri, name: 'photo.jpg', type: 'image/jpeg' }
}
// A photo the phone never finishes drawing must end in a message, not in nothing.
const inTime = <X,>(work: Promise<X>) => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('photo took too long')), 60000) })]).finally(() => clearTimeout(timer))
}
// A still from the start of a video, shown until it plays.
export const coverOf = async (still: VideoThumbnail) => ({ ...(await jpeg(still, still.width, still.height, 900)), name: 'cover.jpg' })

// In a chat a file can be of more kinds than elsewhere (AppChatMedia on the server) and several photos go at once.
const DOCS = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain', 'text/csv', 'text/comma-separated-values', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'video/mp4', 'video/quicktime', 'image/*']
export const MAX_AT_ONCE = 10
// In one post, photos and videos together, as on Instagram (PostMedia on the server).
export const MAX_IN_POST = 20, MAX_POST_BYTES = 200 * 1024 * 1024

export async function choose(from: 'camera' | 'photos' | 'files', lang: string, { videos, chat, many }: { videos?: boolean; chat?: boolean; many?: number } = {}): Promise<Picked[]> {
  if (from === 'files') {
    const got = await DocumentPicker.getDocumentAsync({ type: DOCS, multiple: true })
    return Promise.all((got.assets ?? []).slice(0, MAX_AT_ONCE).map(async (f) => {
      const type = f.mimeType ?? 'application/octet-stream'
      if (type.startsWith('image/') && type !== 'image/gif') {
        // Any kind of photo, an iPhone's too, becomes one that every phone shows.
        const drawn = await ImageManipulator.manipulate(f.uri).renderAsync()
        return jpeg(drawn, drawn.width, drawn.height, 1600)
      }
      return { uri: f.uri, name: f.name, type, size: f.size, video: type.startsWith('video/') }
    }))
  }
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) { toast(tr(lang, 'noCam')); return [] }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: videos ? ['images', 'videos'] : ['images'], quality: 1, exif: false,
    ...((chat || (many ?? 1) > 1) && from === 'photos' ? { allowsMultipleSelection: true, selectionLimit: many ?? MAX_AT_ONCE, orderedSelection: true } : {}),
    ...(chat ? { videoMaxDuration: 60 } : {}),
    // In the form every phone can play, and small enough to send.
    videoExportPreset: chat ? ImagePicker.VideoExportPreset.H264_960x540 : ImagePicker.VideoExportPreset.H264_1280x720,
    // The photo as it is: it is drawn again below, so the iPhone need not turn it into a JPEG first.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  }
  const got = await (from === 'camera' ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options))
  const all: Picked[] = []
  // One after another: many full-size photos at once are too much for a phone's memory.
  for (const f of got.assets ?? []) {
    if (f.type === 'video') all.push({ uri: f.uri, name: f.fileName ?? 'video.mp4', type: f.mimeType ?? (/\.mov$/i.test(f.uri) ? 'video/quicktime' : 'video/mp4'), size: f.fileSize, video: true })
    // Drawn again at the size of a phone screen: a camera photo is over the server's 5 MB, and it
    // carries the place it was taken, which must not end up on a public page.
    else all.push(await inTime(jpeg(f.uri, f.width, f.height, 1600)))
  }
  return all
}

// The button that asked opens a small menu: the camera or the photos. `many`: how many photos may be chosen at once.
export function useFilePick(lang: string, onPick: (f: Picked, all: Picked[]) => void, { videos, many, label, more = [] }: { videos?: boolean; many?: number; label?: string; more?: MenuItem[] } = {}): [(at: At) => void, ReactNode] {
  const [at, setAt] = useState<At | null>(null)
  // After the choice the phone may work on a video for a minute, without a word. So a window waits under the phone's own
  // one from the start; leaving it drops what was chosen.
  const [waiting, setWaiting] = useState(false), turn = useRef(0)
  const leave = () => { turn.current++; setWaiting(false) }
  const run = (from: 'camera' | 'photos') => () => {
    // After the menu is gone: the phone won't open its window over one that is closing.
    setTimeout(() => {
      const mine = ++turn.current
      setWaiting(true)
      choose(from, lang, { videos, many })
        .then((all) => { if (mine === turn.current && all[0]) onPick(all[0], all) })
        .catch(() => { if (mine === turn.current) toast(tr(lang, 'photoUploadError')) })
        .finally(() => { if (mine === turn.current) setWaiting(false) })
    }, 60)
  }
  return [setAt, waiting ? (
    <Sheet title={tr(lang, videos ? 'filesWork' : 'photosWork')} onClose={leave}><Loading lang={lang} />{videos && <T c="a-mu text-center">{tr(lang, 'filesWorkS')}</T>}</Sheet>
  ) : at && (
    <Menu at={at} label={label ?? tr(lang, videos ? 'addPost' : 'uploadYourPhoto')} onClose={() => setAt(null)} items={[
      { icon: 'cam', title: tr(lang, 'takePhoto'), onClick: run('camera') },
      { icon: 'grid', title: tr(lang, 'fromPhotos'), onClick: run('photos') },
      ...more,
    ]} />
  )]
}
