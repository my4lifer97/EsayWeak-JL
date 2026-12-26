export const MAX_VIDEO_BYTES = 60 * 1024 * 1024 // PostMedia.MaxVideoBytes on the server
const SIDE = 1600

function jpeg(source: CanvasImageSource, width: number, height: number, side: number) {
  const scale = Math.min(1, side / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/jpeg', 0.85))
}

// Drawn again at the size of a phone screen: a camera photo is over the server's 5 MB, and it
// carries the place it was taken, which must not end up on a public page.
export async function smallerPhoto(file: File) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try { return await jpeg(image, image.width, image.height, SIDE) } finally { image.close() }
}

// A still from the start of the video, shown until it plays. Fails when the phone can't open it.
export function videoCover(file: File): Promise<Blob> {
  return new Promise((done, fail) => {
    const video = document.createElement('video'), url = URL.createObjectURL(file)
    const end = () => { clearTimeout(timer); URL.revokeObjectURL(url) }
    const stop = () => { end(); fail(new Error('unreadable video')) }
    const timer = setTimeout(stop, 20_000)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onerror = stop
    video.onloadeddata = () => { video.currentTime = Math.min(0.5, (video.duration || 1) / 2) }
    video.onseeked = () => {
      if (!video.videoWidth) { stop(); return }
      jpeg(video, video.videoWidth, video.videoHeight, 900).then((b) => { end(); done(b) }, stop)
    }
    video.src = url
  })
}
