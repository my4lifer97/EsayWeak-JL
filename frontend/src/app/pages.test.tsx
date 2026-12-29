import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { api } from '../lib/api'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { openInItsApp } from '../lib/native'
import Business from './customer/Business'
import NearYou from './customer/NearYou'
import Book from './customer/Book'
import Quick from './customer/Quick'
import { Find, Home } from './customer/Tabs'
import Notifications from './shared/Notifications'
import { LangPill } from './ui'

vi.mock('../lib/customerAuth', () => ({ useCustomerAuth: vi.fn() }))
vi.mock('../lib/auth', () => ({ useAuth: () => ({ language: 'EN' }) }))
vi.mock('../lib/api', async (real) => ({ ...(await real<object>()), api: { get: vi.fn(), post: vi.fn() } }))
vi.mock('../components/admin/CancelOptionsModal', () => ({ default: ({ appointmentId }: { appointmentId: string }) => <p>DECIDE {appointmentId}</p> }))
vi.mock('../lib/customerApi', () => ({ customerApi: { get: vi.fn(), post: vi.fn() } }))
vi.mock('../lib/native', async (real) => ({ ...(await real<object>()), openInItsApp: vi.fn() }))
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
    { path: '/account/quick', element: <Quick /> }, { path: '/:slug', element: <Business /> }, { path: '/:slug/book', element: <Book /> },
    { path: '/browse', element: <Find /> }, { path: '/account/notifications', element: <Notifications side="customer" /> }, { path: '/admin/notifications', element: <Notifications side="owner" /> }, { path: '/account/bookings/:id', element: <p>BOOKING</p> },
    { path: '/account/home', element: <Home /> }, { path: '/account/search', element: <p>SEARCH</p> },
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
    // The last business is open already; another one opens with a tap and closes it.
    expect(await screen.findByRole('button', { name: /Strong Studio/ })).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(screen.getByRole('button', { name: /Happy Paws/ }))
    expect(screen.getByRole('button', { name: /Strong Studio/ })).toHaveAttribute('aria-expanded', 'false')
    const services = await screen.findAllByRole('button', { name: /30 min/ })
    expect(services[0]).toHaveTextContent('Dog walk')
    expect(services[0]).toHaveTextContent('Last time')
    await userEvent.click(services[0])
    expect(router.state.location.pathname + router.state.location.search).toBe('/paws/book?itemId=walk')
  })

  it('starts with the business I booked with last, whatever day the booking is on', async () => {
    answers['/customer/appointments?filter=all'] = [
      visit('v1', 'COMPLETED', '2026-01-05', { createdAt: '2026-01-01T10:00:00Z' }),
      visit('v2', 'CONFIRMED', '2036-01-06', { businessSlug: 'gym', businessName: 'Strong Studio', createdAt: '2026-01-02T10:00:00Z' }),
      visit('v3', 'CONFIRMED', '2036-01-09', { businessSlug: 'lens', businessName: 'Bright Lens', createdAt: '2026-01-03T10:00:00Z' }),
      visit('v4', 'CANCELLED', '2036-01-09', { createdAt: '2026-01-04T10:00:00Z' }),
    ]
    open('/account/quick')
    await screen.findByRole('button', { name: /Bright Lens/ })
    const rows = screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'))
    expect(rows.map((b) => b.querySelector('b')?.textContent)).toEqual(['Bright Lens', 'Strong Studio', 'Happy Paws'])
    expect(rows.map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false'])
    await userEvent.click(rows[0])
    expect(rows[0]).toHaveAttribute('aria-expanded', 'false')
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
    expect(openInItsApp).toHaveBeenCalledWith('https://wa.me/972500000001')
    await userEvent.click(screen.getByRole('button', { name: 'Instagram' }))
    expect(openInItsApp).toHaveBeenLastCalledWith('https://www.instagram.com/happy.paws/')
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

describe('home', () => {
  it('has my next booking first, and what is new from businesses I follow', async () => {
    answers['/customer/appointments?filter=all'] = [visit('n0', 'CANCELLATION_PENDING', '2036-01-05', { item: item('nails', 'Nail trim') }), visit('n1', 'CONFIRMED', '2036-01-06')]
    answers['/customer/feed'] = [{ id: 'p1', isVideo: false, url: '/x.jpg', coverUrl: null, caption: 'Bath day', createdAt: '2026-01-01T10:00:00Z', businessSlug: 'paws', businessName: 'Happy Paws', logo: null }]
    const router = open('/account/home')
    const next = await screen.findByRole('heading', { name: 'Your next booking' })
    expect(next.compareDocumentPosition(screen.getByRole('button', { name: /Quick book/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // The one they asked to cancel is not it.
    expect(screen.queryByText('Nail trim')).not.toBeInTheDocument()
    expect(screen.getByText('Dog walk')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Happy Paws: Bath day' }))
    expect(router.state.location.pathname).toBe('/paws')
    // The post itself is open.
    expect(await screen.findByRole('dialog', { name: 'Happy Paws' })).toBeInTheDocument()
  })
})

describe('booking', () => {
  const iso = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }

  it('opens on the first day with a free time, and the ticket opens the booking', async () => {
    answers['/paws/info'] = { ...paws, openDates: [iso(1), iso(2), iso(3)] }
    answers['/customer/appointments?filter=upcoming'] = []
    const slot = (available: boolean) => ({ slots: [{ start: '10:00', end: '10:30', available }] })
    answers[`/paws/availability/full?date=${iso(1)}&itemId=bath`] = slot(false)
    answers[`/paws/availability/full?date=${iso(2)}&itemId=bath`] = { slots: [], isBlocked: true }
    answers[`/paws/availability/full?date=${iso(3)}&itemId=bath`] = slot(true)
    vi.mocked(customerApi.post).mockResolvedValue({ data: { appointmentId: 'new1' } })
    vi.mocked(useCustomerAuth).mockReturnValue({ language: 'EN', isAuthenticated: true, user: { name: 'Adam', familyName: 'Cohen', phone: '1' } } as unknown as ReturnType<typeof useCustomerAuth>)
    const router = open('/paws/book?itemId=bath')
    await userEvent.click(await screen.findByRole('button', { name: '10:00' }))
    expect(screen.getByText('This is the first day with free times')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Appointment' }))
    expect(customerApi.post).toHaveBeenCalledWith('/paws/appointments', expect.objectContaining({ date: iso(3), startTime: '10:00' }))
    await screen.findByRole('status')
    await userEvent.click(screen.getByRole('button', { name: /Happy Paws/ }))
    expect(router.state.location.pathname).toBe('/account/bookings/new1')
  })
})

describe('businesses', () => {
  const card = (slug: string, name: string) => ({ slug, name, city: null, logo: null, businessTypeKey: null, ratingCount: 0, followerCount: 0 })

  it('opens on the ones I follow, the last one I booked with first', async () => {
    answers['/businesses/followed'] = [card('lens', 'Bright Lens'), card('paws', 'Happy Paws'), card('gym', 'Strong Studio')]
    open('/browse')
    await screen.findByText('Bright Lens')
    expect(screen.getAllByText(/Happy Paws|Bright Lens|Strong Studio/).map((x) => x.textContent)).toEqual(['Strong Studio', 'Happy Paws', 'Bright Lens'])
  })

  it('narrows mine down like the others, by kind and city', async () => {
    answers['/business-types'] = [{ id: '1', key: 'pets', displayNameEn: 'Pets' }, { id: '2', key: 'photography', displayNameEn: 'Photography' }, { id: '3', key: 'law', displayNameEn: 'Law' }]
    answers['/businesses/followed'] = [{ ...card('lens', 'Bright Lens'), businessTypeKey: 'photography' }, { ...card('paws', 'Happy Paws'), businessTypeKey: 'pets' }]
    vi.mocked(customerApi.post).mockResolvedValue({ data: { items: [{ business: card('lens', 'Bright Lens'), lat: 32.8, lng: 35, approximate: true, km: null }], places: [], here: null } })
    const router = open('/browse')
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Kind of business' }), await screen.findByRole('option', { name: 'Pets' }))
    expect(screen.getByText('Happy Paws')).toBeInTheDocument()
    expect(screen.queryByText('Bright Lens')).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Law' })).not.toBeInTheDocument() // none of mine
    expect(router.state.location.search).toBe('?tab=mine&type=pets')
    expect(screen.queryByText('Top rated')).not.toBeInTheDocument()
    await act(() => router.navigate('/browse?tab=mine&city=Haifa'))
    expect(await screen.findByText('Bright Lens')).toBeInTheDocument()
    expect(screen.queryByText('Happy Paws')).not.toBeInTheDocument()
    expect(customerApi.post).toHaveBeenCalledWith('/businesses/map', expect.objectContaining({ mine: true, city: 'Haifa' }))
    await userEvent.click(screen.getByRole('button', { name: 'Show all cities' }))
    expect(await screen.findByText('Happy Paws')).toBeInTheDocument()
  })

  it('has the others one tap away, by kind or closest first', async () => {
    answers['/business-types'] = [{ id: '1', key: 'pets', displayNameEn: 'Pets' }, { id: '2', key: 'law', displayNameEn: 'Law' }]
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 32.8, longitude: 35 } } as GeolocationPosition) } })
    vi.mocked(customerApi.post).mockResolvedValue({ data: [
      { business: { ...card('paws', 'Happy Paws'), businessTypeKey: 'pets' }, km: 2, approximate: false }, { business: card('gym', 'Strong Studio'), km: 3, approximate: false }] })
    answers['/businesses/followed'] = [card('lens', 'Bright Lens')]
    answers['/businesses/search'] = { items: [card('lens', 'Bright Lens'), card('spa', 'Calm Spa')] }
    const router = open('/browse')
    await userEvent.click(await screen.findByRole('button', { name: 'Other businesses' }))
    expect(await screen.findByText('Calm Spa')).toBeInTheDocument()
    expect(screen.queryByText('Bright Lens')).not.toBeInTheDocument()
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Kind of business' }), await screen.findByRole('option', { name: 'Pets' }))
    await userEvent.click(screen.getByRole('button', { name: 'Closest to me' }))
    expect(await screen.findByText('2 km')).toBeInTheDocument()
    expect(screen.queryByText('Strong Studio')).not.toBeInTheDocument()
    expect(customerApi.post).toHaveBeenCalledWith('/businesses/near', { lat: 32.8, lng: 35, businessTypeKey: 'pets' })
    expect(router.state.location.search).toBe('?tab=other&type=pets&near=1')
  })

  it('has one search, for a name and a city', async () => {
    const router = open('/browse?city=Haifa')
    await userEvent.click(await screen.findByRole('button', { name: 'Haifa' }))
    expect(await screen.findByText('SEARCH')).toBeInTheDocument()
    expect(router.state.location.search).toBe('?list=other')
  })
})

describe('notifications', () => {
  const note = (id: string, over = {}) => ({ id, chatId: 'paws', name: 'Happy Paws', logo: null, kind: 'ownerMoved', title: 'Booking moved', text: 'Now at 12:00', createdAt: '2026-01-01T10:00:00Z', isNew: false, appointmentId: 'v1', url: null, over: false, ...over })

  it('shows the new ones first, marks them read and opens the booking', async () => {
    answers['/customer/notifications'] = [note('a', { isNew: true }), note('b', { title: 'You are booked' })]
    vi.mocked(customerApi.post).mockResolvedValue({ data: {} })
    const router = open('/account/notifications')
    expect((await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent)).toEqual(['New', 'Earlier'])
    expect(customerApi.post).toHaveBeenCalledWith('/customer/notifications/read')
    await userEvent.click(screen.getByRole('button', { name: /Booking moved/ }))
    expect(router.state.location.pathname).toBe('/account/bookings/v1')
  })

  it('answers a reminder and opens a freed time on the spot', async () => {
    answers['/customer/notifications'] = [note('a', { title: 'You are booked tomorrow', actions: ['coming', 'move', 'cancel'] }), note('b', { kind: 'slotOpen', appointmentId: null, url: '/browse', actions: ['take'] })]
    vi.mocked(customerApi.post).mockResolvedValue({ data: {} })
    const router = open('/account/notifications')
    await userEvent.click(await screen.findByRole('button', { name: "I'm coming" }))
    expect(customerApi.post).toHaveBeenCalledWith('/customer/appointments/v1/attendance')
    // The sheets the booking's own page has, without leaving this one.
    await userEvent.click(await screen.findByRole('button', { name: 'Move' }))
    expect(await screen.findByRole('dialog', { name: 'Reschedule' })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel booking' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, cancel it' }))
    await waitFor(() => expect(customerApi.post).toHaveBeenCalledWith('/customer/appointments/v1/cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.state.location.pathname).toBe('/account/notifications')
    await userEvent.click(await screen.findByRole('button', { name: 'Book this time' }))
    expect(router.state.location.pathname).toBe('/browse')
  })

  it('lets the owner answer a request to cancel without leaving the list', async () => {
    vi.mocked(api.get).mockImplementation(((url: string) => Promise.resolve({ data: url === '/admin/app-notifications' ? [note('a', { kind: 'cancelAsked', title: 'Asks to cancel', actions: ['decide'] })] : {} })) as never)
    vi.mocked(api.post).mockResolvedValue({ data: {} })
    const router = open('/admin/notifications')
    await userEvent.click(await screen.findByRole('button', { name: 'Decide' }))
    expect(await screen.findByText('DECIDE v1')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/admin/notifications')
  })

  it('is empty with a server that has no such list yet', async () => {
    open('/account/notifications')
    expect(await screen.findByText('No notifications yet')).toBeInTheDocument()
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
  expect(screen.getByRole('menu').closest('header')).toBeNull()
  expect(screen.getByRole('menuitemradio', { checked: true })).toHaveTextContent('English')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Language' }))
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'עברית' }))
  expect(onChange).toHaveBeenCalledWith('HE')
  expect(screen.queryByRole('menu')).toBeNull()
})
