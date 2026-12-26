import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { openExternal } from '../lib/native'
import Business from './customer/Business'
import NearYou from './customer/NearYou'
import Quick from './customer/Quick'
import { LangPill } from './ui'

vi.mock('../lib/customerAuth', () => ({ useCustomerAuth: vi.fn() }))
vi.mock('../lib/customerApi', () => ({ customerApi: { get: vi.fn(), post: vi.fn() } }))
vi.mock('../lib/native', async (real) => ({ ...(await real<object>()), openExternal: vi.fn() }))
vi.mock('../components/customer/BusinessReviews', () => ({ default: () => <p>REVIEWS</p> }))

const item = (id: string, nameEn: string) => ({ id, nameEn, nameAr: '', nameHe: '', durationMinutes: 30, price: 50, isBookable: true, photoMode: 'None', galleryPhotos: [] })
const paws = {
  slug: 'paws', name: 'Happy Paws', description: 'Dogs and cats', logo: null, items: [item('bath', 'Bath'), item('walk', 'Dog walk')], activeDays: [1], isFollowed: false,
  city: 'Haifa', addressLine: null, mapUrl: null, ratingCount: 0, ratingAverage: 0, followerCount: 3, postCount: 1, instagram: 'happy.paws', publicWhatsApp: '+972500000001',
}
const visit = (id: string, status: string, date: string, over = {}) => ({ id, status, date, startTime: '10:00', businessSlug: 'paws', businessName: 'Happy Paws', item: item('walk', 'Dog walk'), ...over })
let answers: Record<string, unknown>

function open(path: string) {
  const router = createMemoryRouter([
    { path: '/account/quick', element: <Quick /> }, { path: '/:slug', element: <Business /> }, { path: '/:slug/book', element: <p>TIMES</p> },
    { path: '/near/you', element: <NearYou lang="EN" /> },
  ], { initialEntries: [path] })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  vi.mocked(useCustomerAuth).mockReturnValue({ language: 'EN', isAuthenticated: true } as unknown as ReturnType<typeof useCustomerAuth>)
  answers = {
    '/customer/appointments?filter=all': [visit('v1', 'COMPLETED', '2026-01-05'), visit('v2', 'COMPLETED', '2026-01-06', { businessSlug: 'gym', businessName: 'Strong Studio' })],
    '/businesses/followed': [], '/business-types': [], '/paws/info': paws,
    '/businesses/paws/posts': [{ id: 'p1', isVideo: true, url: '/api/uploads/v.mp4', coverUrl: '/api/uploads/v.jpg', caption: 'Bath day', createdAt: '2026-01-01T10:00:00Z' }],
    '/businesses/search': { items: [{ slug: 'lens', name: 'Bright Lens', city: 'Acre', logo: null }] },
    '/businesses/cities': ['Haifa'],
  }
  vi.mocked(customerApi.get).mockImplementation((url: string) => (url in answers ? Promise.resolve({ data: answers[url] }) : Promise.reject({ response: { status: 404 } })))
})

describe('quick book', () => {
  it('goes from my place to the service I had last time to its times', async () => {
    const router = open('/account/quick')
    await userEvent.click(await screen.findByRole('button', { name: /Happy Paws/ }))
    const services = await screen.findAllByRole('button', { name: /30 min/ })
    expect(services[0]).toHaveTextContent('Dog walk')
    expect(services[0]).toHaveTextContent('Last time')
    await userEvent.click(services[0])
    expect(router.state.location.pathname + router.state.location.search).toBe('/paws/book?itemId=walk')
  })

  it('finds a business that is not mine yet', async () => {
    open('/account/quick')
    await userEvent.type(screen.getByRole('searchbox'), 'bright')
    expect(await screen.findByRole('button', { name: /Bright Lens/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Happy Paws/ })).not.toBeInTheDocument()
  })
})

describe('business page', () => {
  it('opens on the posts and plays one', async () => {
    open('/paws')
    await userEvent.click(await screen.findByRole('button', { name: 'Video: Bath day' }))
    const view = screen.getByRole('dialog', { name: 'Happy Paws' })
    expect(within(view).getByText('Bath day')).toBeInTheDocument()
    await userEvent.click(within(view).getByRole('button', { name: 'Back' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('has WhatsApp and Instagram only when the owner gave them', async () => {
    open('/paws')
    await userEvent.click(await screen.findByRole('button', { name: 'WhatsApp' }))
    expect(openExternal).toHaveBeenCalledWith('https://wa.me/972500000001')
    await userEvent.click(screen.getByRole('button', { name: 'Instagram' }))
    expect(openExternal).toHaveBeenLastCalledWith('https://www.instagram.com/happy.paws/')
  })

  it('shows only my visits to this business', async () => {
    open('/paws?tab=visits')
    expect(await screen.findByRole('button', { name: /Book again: Dog walk/ })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('opens the reviews from a review link', async () => {
    open('/paws#reviews')
    expect(await screen.findByText('REVIEWS')).toBeInTheDocument()
  })

  // The app can reach a phone before the server is updated.
  it('works with a server that has no posts yet', async () => {
    answers['/paws/info'] = { ...paws, postCount: undefined, instagram: undefined, publicWhatsApp: undefined }
    open('/paws')
    expect(await screen.findByRole('tab', { name: 'Services', selected: true })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Posts' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'WhatsApp' })).not.toBeInTheDocument()
  })
})

describe('near you', () => {
  function location(answer: 'here' | 'refused') {
    const getCurrentPosition = vi.fn((ok: PositionCallback, no: PositionErrorCallback) => (answer === 'here' ? ok({ coords: { latitude: 32.81234, longitude: 34.98765 } } as GeolocationPosition) : no({} as GeolocationPositionError)))
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } })
    return getCurrentPosition
  }

  it('asks for the location only after a tap, and sends a rounded one', async () => {
    const asked = location('here')
    vi.mocked(customerApi.post).mockResolvedValue({ data: [{ business: { ...paws, businessTypeKey: null }, km: 0.42, approximate: false }] })
    open('/near/you')
    expect(asked).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Show places near me' }))
    expect(await screen.findByText('400 m')).toBeInTheDocument()
    expect(customerApi.post).toHaveBeenCalledWith('/businesses/near', { lat: 32.812, lng: 34.988 })
  })

  it('offers the cities when the location is refused', async () => {
    location('refused')
    open('/near/you')
    await userEvent.click(screen.getByRole('button', { name: 'Show places near me' }))
    expect(await screen.findByRole('option', { name: 'Haifa' })).toBeInTheDocument()
  })
})

// Inside the top bar the languages opened under the tabs, where they could not be seen or tapped.
it('opens the languages outside the bar the button is in', async () => {
  const onChange = vi.fn()
  render(<div className="a-app"><header className="a-hello"><LangPill value="EN" onChange={onChange} /></header></div>)
  await userEvent.click(screen.getByRole('button', { name: 'Language' }))
  expect(screen.getByRole('dialog').closest('header')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'עברית' }))
  expect(onChange).toHaveBeenCalledWith('HE')
})
