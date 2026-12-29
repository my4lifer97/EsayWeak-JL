import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { customerApi } from '../lib/customerApi'
import { openInItsApp } from '../lib/native'
import { waysTo } from './customer/place'
import { search, type Found } from './customer/findBusiness'
import Search from './customer/Search'

vi.mock('../lib/customerAuth', () => ({ useCustomerAuth: () => ({ language: 'EN', isAuthenticated: true }) }))
vi.mock('../lib/customerApi', () => ({ customerApi: { get: vi.fn(), post: vi.fn() } }))
vi.mock('../lib/native', async (real) => ({ ...(await real<object>()), openInItsApp: vi.fn() }))

const biz = (slug: string, name: string): Found => ({ business: { slug, name, description: null, logo: null, city: 'Haifa', businessTypeKey: 'pets', followerCount: 0, ratingCount: 0, ratingAverage: 0, isFollowed: false }, approximate: false, km: 1.2 })
const old = { response: { status: 404 } }

function open(path = '/account/search?list=mine') {
  const router = createMemoryRouter([{ path: '/account/search', element: <Search /> }, { path: '/browse', element: <p>LIST</p> }, { path: '/:slug', element: <p>BUSINESS</p> }], { initialEntries: [path] })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}
const place = (r: ReturnType<typeof open>) => r.state.location.pathname + r.state.location.search

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  const answers: Record<string, unknown> = { '/business-types': [{ id: '1', key: 'pets', displayNameEn: 'Pets' }], '/paws/info': { latitude: 32.81, longitude: 35 }, '/businesses/cities': ['Haifa', 'Acre'], '/businesses/followed': [], '/customer/appointments?filter=all': [], '/businesses/search': { items: [biz('lens', 'Bright Lens').business, biz('paws', 'Happy Paws').business] } }
  vi.mocked(customerApi.get).mockImplementation((url: string) => (url in answers ? Promise.resolve({ data: answers[url] }) : Promise.reject(old)))
  vi.mocked(customerApi.post).mockImplementation((_url, body) => {
    const { query, fromLat } = body as { query?: string; fromLat?: number }
    return Promise.resolve({ data: { items: query && query !== 'zzz' ? [biz('paws', 'Happy Paws')] : [], places: query?.startsWith('hai') ? [{ name: 'Haifa' }] : [], here: fromLat ? { name: 'Netanya' } : null } })
  })
})

describe('the one search', () => {
  it('opens a business by its name, and remembers it and the words', async () => {
    const router = open()
    expect(screen.getByRole('searchbox')).toHaveFocus()
    await userEvent.type(screen.getByRole('searchbox'), 'paws')
    await userEvent.click(await screen.findByRole('button', { name: /Happy Paws/ }))
    expect(place(router)).toBe('/paws')
    expect(localStorage.getItem('searchRecent')).toContain('paws')
  })

  it('goes back to the list it was opened from with a city, a kind or the closest', async () => {
    const router = open()
    await userEvent.type(screen.getByRole('searchbox'), 'haif')
    await userEvent.click(await screen.findByRole('button', { name: /^Haifa.*City/ }))
    expect(place(router)).toBe('/browse?tab=mine&city=Haifa')
    await router.navigate('/account/search?list=other')
    await userEvent.type(await screen.findByRole('searchbox'), 'pet')
    await userEvent.click(await screen.findByRole('button', { name: /^Pets/ }))
    expect(place(router)).toBe('/browse?tab=other&type=pets')
    await router.navigate('/account/search?list=other')
    await userEvent.click(await screen.findByRole('button', { name: /^Closest to me/ }))
    expect(place(router)).toBe('/browse?tab=other&near=1')
  })

  it('names the town they are in only when the location is already allowed', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: 32.321512, longitude: 34.853267 } } as GeolocationPosition))
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } })
    open()
    expect(getCurrentPosition).not.toHaveBeenCalled()
    localStorage.setItem('nearOn', '1')
    open()
    expect(await screen.findByText('You are here: Netanya')).toBeInTheDocument()
    expect(customerApi.post).toHaveBeenLastCalledWith('/businesses/map', expect.objectContaining({ fromLat: 32.322, fromLng: 34.853 }))
  })

  it('says so when nothing fits or the server does not answer', async () => {
    open('/account/search?q=zzz')
    expect(await screen.findByText(/No businesses match/)).toBeInTheDocument()
    vi.mocked(customerApi.post).mockRejectedValue({ response: { status: 500 } })
    await userEvent.type(screen.getByRole('searchbox'), 'y')
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('works with a server that does not have it yet', async () => {
    vi.mocked(customerApi.post).mockRejectedValue(old)
    const { items, places } = await search({ query: 'ha', from: { lat: 32.8, lng: 35 }, lang: 'EN' })
    expect(items.map((b) => [b.business.slug, b.km])).toEqual([['paws', 1.1], ['lens', null]])
    expect(places).toEqual([{ name: 'Haifa' }])
  })
})

describe('getting there', () => {
  const at = { mapUrl: 'https://maps.app.goo.gl/x', addressLine: 'Herzl 5', city: 'Haifa', latitude: 32.81, longitude: 35 }
  const go = (b: typeof at | object) => waysTo({ ...at, ...b }).map((w) => { w.onClick!(); return [w.title, vi.mocked(openInItsApp).mock.lastCall![0]] })
  it('offers Google Maps and Waze, to the exact spot or else the address', () => {
    expect(go({})).toEqual([['Google Maps', 'https://www.google.com/maps/dir/?api=1&destination=32.81%2C35'], ['Waze', 'https://waze.com/ul?ll=32.81%2C35&navigate=yes']])
    expect(go({ latitude: null, longitude: null })).toEqual([['Google Maps', at.mapUrl], ['Waze', 'https://waze.com/ul?q=Herzl%205%2C%20Haifa&navigate=yes']])
    expect(go({ latitude: null, longitude: null, addressLine: null, city: null })).toEqual([['Google Maps', at.mapUrl]])
  })
})
