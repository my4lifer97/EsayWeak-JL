import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import BusinessPage from './BusinessPage'
import { STORES } from '../../lib/appLinks'
import { customerApi } from '../../lib/customerApi'
import { useCustomerAuth } from '../../lib/customerAuth'

vi.mock('../../lib/customerApi', () => ({
  customerApi: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}))
vi.mock('../../lib/customerAuth', () => ({ useCustomerAuth: vi.fn() }))
vi.mock('../../components/customer/BusinessReviews', () => ({ default: () => <div>Reviews Section</div> }))
vi.mock('../../components/customer/LanguageSwitcher', () => ({ default: () => null }))

const info = {
  slug: 'joe', name: 'Joe the Barber', description: 'Best fades', logo: null,
  language: 'EN', isRTL: false, activeDays: [1, 2], items: [], isFollowed: false,
  city: 'Haifa', addressLine: '1 Main St', mapUrl: 'https://maps.example/joe',
  ratingCount: 12, ratingAverage: 4.6,
}

function renderPage(at = '/joe') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/:slug" element={<BusinessPage />} />
          <Route path="/login" element={<div>LOGIN PAGE</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(customerApi.get).mockImplementation((url: string) => {
    if (url === '/joe/info') return Promise.resolve({ data: info })
    if (url.startsWith('/customer/appointments')) return Promise.resolve({ data: [] })
    return Promise.reject(new Error(`unexpected url ${url}`))
  })
})

describe('BusinessPage (public storefront)', () => {
  it('renders for an anonymous visitor with rating and location', async () => {
    vi.mocked(useCustomerAuth).mockReturnValue({ isAuthenticated: false, language: 'EN' } as ReturnType<typeof useCustomerAuth>)

    renderPage()

    expect(await screen.findByText('Joe the Barber')).toBeInTheDocument()
    expect(screen.getByText(/1 Main St, Haifa/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View on map' })).toHaveAttribute('href', 'https://maps.example/joe')
    expect(screen.getByText('Reviews Section')).toBeInTheDocument()
  })

  it('sends an anonymous visitor who taps Follow to sign in', async () => {
    vi.mocked(useCustomerAuth).mockReturnValue({ isAuthenticated: false, language: 'EN' } as ReturnType<typeof useCustomerAuth>)

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }))

    expect(await screen.findByText('LOGIN PAGE')).toBeInTheDocument()
    expect(customerApi.post).not.toHaveBeenCalled()
  })

  it('enables the follow button when authenticated', async () => {
    vi.mocked(useCustomerAuth).mockReturnValue({ isAuthenticated: true, language: 'EN' } as ReturnType<typeof useCustomerAuth>)

    renderPage()

    expect(await screen.findByRole('button', { name: 'Follow' })).toBeEnabled()
  })

  it('lists bookable services with their duration and price', async () => {
    vi.mocked(useCustomerAuth).mockReturnValue({ isAuthenticated: false, language: 'EN' } as ReturnType<typeof useCustomerAuth>)
    vi.mocked(customerApi.get).mockImplementation((url: string) => {
      if (url === '/joe/info') return Promise.resolve({
        data: {
          ...info,
          items: [
            { id: '1', nameEn: 'Haircut', nameAr: 'Haircut', nameHe: 'Haircut', durationMinutes: 30, price: 50, isBookable: true },
            { id: '2', nameEn: 'Consultation', nameAr: 'Consultation', nameHe: 'Consultation', durationMinutes: null, price: null, isBookable: false },
          ],
        },
      })
      if (url.startsWith('/customer/appointments')) return Promise.resolve({ data: [] })
      return Promise.reject(new Error(`unexpected url ${url}`))
    })

    renderPage()

    expect(await screen.findByText('Haircut')).toBeInTheDocument()
    expect(screen.getByText('30 min')).toBeInTheDocument()
    expect(screen.getByText('₪50')).toBeInTheDocument()
    expect(screen.getByText('Consultation')).toBeInTheDocument()
  })

  describe('a link shared from the app', () => {
    const posts = [
      { id: 'p1', isVideo: false, url: '/api/uploads/1.jpg', coverUrl: null, caption: 'Fresh fade', createdAt: '2026-12-31T10:00:00Z' },
      { id: 'p2', isVideo: false, url: '/api/uploads/2.jpg', moreUrls: ['/api/uploads/3.jpg', '/api/uploads/4.mp4'], coverUrl: null, caption: null, createdAt: '2026-12-30T10:00:00Z' },
    ]
    const service = { id: 'i', nameEn: 'Cut', nameAr: '', nameHe: '', durationMinutes: 30, price: 50, isBookable: true }
    beforeEach(() => {
      vi.mocked(useCustomerAuth).mockReturnValue({ isAuthenticated: false, language: 'EN' } as ReturnType<typeof useCustomerAuth>)
      vi.mocked(customerApi.get).mockImplementation((url: string) =>
        url === '/joe/info' ? Promise.resolve({ data: { ...info, items: [service], postCount: 2 } })
          : url === '/businesses/joe/posts' ? Promise.resolve({ data: posts }) : Promise.reject(new Error(url)))
    })

    it('opens on that post, with booking under it', async () => {
      renderPage('/joe?post=p1')
      expect(await screen.findByText('Fresh fade')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Book an Appointment' })).toHaveAttribute('href', '/joe/book')
      expect(screen.queryByText('Reviews Section')).not.toBeInTheDocument()
      // Not in the store yet: no link to the app.
      expect(screen.queryByText('Book here in the app')).not.toBeInTheDocument()
    })

    it('shows every photo and video of a post with several', async () => {
      renderPage('/joe?post=p2')
      expect(await screen.findByRole('img', { name: 'Photo (2/3)' })).toBeInTheDocument()
      expect(screen.getByLabelText('Photo (3/3)').tagName).toBe('VIDEO')
    })

    it('links to the app once it is in the store', async () => {
      STORES.ios = 'https://apps.apple.com/app/id1'
      try {
        renderPage('/joe')
        expect(await screen.findByRole('link', { name: 'Book here in the app' })).toHaveAttribute('href', 'https://apps.apple.com/app/id1')
      } finally { STORES.ios = '' }
    })

    it('shows the business when the post was deleted', async () => {
      renderPage('/joe?post=gone')
      expect(await screen.findByText(/no longer here/)).toBeInTheDocument()
      expect(screen.getByText('Joe the Barber')).toBeInTheDocument()
    })
  })
})
