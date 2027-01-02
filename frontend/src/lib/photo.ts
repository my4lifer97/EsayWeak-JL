// Photos are made smaller before they are sent: a phone's photo is often over the server's 5 MB, and
// drawing it again also leaves out the place it was taken at, which the file carries.
export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp'
export const VIDEO_TYPES = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm'
const MAX_SIDE = 1600

function toJpeg(from: CanvasImageSource, width: number, height: number, side: number): Promise<File> {
  const scale = Math.min(1, side / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const draw = canvas.getContext('2d')!
  // A JPEG has no see-through parts; they would turn black.
  draw.fillStyle = '#fff'
  draw.fillRect(0, 0, canvas.width, canvas.height)
  draw.drawImage(from, 0, 0, canvas.width, canvas.height)
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(new File([b], 'photo.jpg', { type: 'image/jpeg' })) : fail(new Error('photo'))), 'image/jpeg', 0.86))
}

// Throws when the browser can't read the picture.
export async function smallPhoto(file: File, side = MAX_SIDE): Promise<File> {
  const picture = await createImageBitmap(file)
  try { return await toJpeg(picture, picture.width, picture.height, side) } finally { picture.close() }
}

// A still from near the start of a video, shown until it plays. Null when this browser can't play the
// video, which then most phones can't either.
export function videoStill(file: File): Promise<File | null> {
  return new Promise((done) => {
    const video = document.createElement('video'), url = URL.createObjectURL(file)
    const end = (still: File | null) => { clearTimeout(timer); URL.revokeObjectURL(url); video.removeAttribute('src'); done(still) }
    const timer = setTimeout(() => end(null), 15_000)
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onerror = () => end(null)
    video.onloadeddata = () => { video.currentTime = Math.min(0.5, (Number.isFinite(video.duration) ? video.duration : 1) / 2) }
    video.onseeked = () => { void toJpeg(video, video.videoWidth, video.videoHeight, 900).then(end, () => end(null)) }
    video.src = url
  })
}
