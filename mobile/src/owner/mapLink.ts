import type { Point } from '../where'

// The exact point behind a pasted Google Maps, Waze or Apple Maps link. A full link has it written inside; a short one
// (maps.app.goo.gl) is opened here, on the phone, to see where it leads.

const N = String.raw`(-?\d{1,3}\.\d+)`
const FORMS = [
  `!3d${N}!4d${N}`, // the pin itself on Google
  String.raw`[?&](?:q|query|ll|sll|latlng|daddr|destination)=(?:loc:)?${N},\s*\+?${N}`,
  String.raw`[?&]to=ll\.${N},${N}`, // Waze
  String.raw`/(?:search|place|dir/[^/]*)/${N},\s*\+?${N}`,
  `@${N},${N}`, // the middle of the map
].map((x) => new RegExp(x))

function inText(text: string, forms = FORMS): Point | null {
  let plain = text
  for (let i = 0; i < 2; i++) { try { plain = decodeURIComponent(plain) } catch { break } }
  for (const form of forms) {
    const m = form.exec(plain)
    if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) return { lat: +(+m[1]).toFixed(6), lng: +(+m[2]).toFixed(6) }
  }
  return null
}

// Waze's own short links, waze.com/ul/hsv8wrz1x2y, are the point itself written as a geohash after an "h".
const CODE = '0123456789bcdefghjkmnpqrstuvwxyz'
function inWazeCode(url: string): Point | null {
  const hash = /waze\.com\/ul\/h([0-9bcdefghjkmnpqrstuvwxyz]{6,12})(?:[/?#]|$)/i.exec(url)?.[1].toLowerCase()
  if (!hash) return null
  const lat = [-90, 90], lng = [-180, 180]
  let even = true
  for (const c of hash) {
    for (let bit = 4; bit >= 0; bit--) {
      const range = even ? lng : lat, mid = (range[0] + range[1]) / 2
      range[(CODE.indexOf(c) >> bit) & 1 ? 0 : 1] = mid
      even = !even
    }
  }
  return { lat: +((lat[0] + lat[1]) / 2).toFixed(6), lng: +((lng[0] + lng[1]) / 2).toFixed(6) }
}

const KNOWN = /^https?:\/\/(?:[\w-]+\.)*(?:google\.(?:com?\.)?[a-z]{2,3}|goo\.gl|waze\.com|apple\.com)(?:[/?#]|$)/i
export const isMapLink = (url: string) => KNOWN.test(url)

// The link itself out of what was pasted: sharing often adds the place's name above it.
export function linkIn(text: string) {
  const link = /https?:\/\/\S+/i.exec(text)?.[0]
  if (link) return link
  const bare = text.trim()
  return isMapLink(`https://${bare}`) ? `https://${bare}` : bare
}

export async function pointOf(url: string): Promise<Point | null> {
  const here = inText(url) ?? inWazeCode(url)
  if (here || !isMapLink(url)) return here
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12_000)
  try {
    const page = await fetch(url, { signal: stop.signal })
    const there = inText(page.url) ?? inWazeCode(page.url)
    if (there) return there
    // Some Google links lead to a page without the point in its address; its preview picture has it.
    const body = (await page.text()).replace(/&amp;/g, '&').replace(/\\u0026/g, '&').replace(/\\u003d/g, '=')
    const picture = /staticmap\?[^"'\\\s]+/.exec(body)?.[0]
    return picture ? inText(picture, [new RegExp(`markers=[^&]*?${N},${N}`), new RegExp(`center=${N},${N}`)]) : null
  } catch { return null } finally { clearTimeout(timer) }
}
