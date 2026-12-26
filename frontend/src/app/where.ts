export type Point = { lat: number; lng: number }

// Where the phone is. `exact` is for an owner marking their business; a customer's own position is
// rounded to about 100 metres before it goes anywhere.
export function whereAmI(exact = false): Promise<Point> {
  return new Promise((done, fail) => {
    if (!navigator.geolocation) { fail(new Error('no location')); return }
    const cut = (n: number) => Number(n.toFixed(exact ? 6 : 3))
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => done({ lat: cut(coords.latitude), lng: cut(coords.longitude) }), fail,
      { enableHighAccuracy: exact, timeout: 15_000, maximumAge: exact ? 0 : 300_000 })
  })
}
