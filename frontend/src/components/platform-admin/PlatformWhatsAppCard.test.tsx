import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PlatformWhatsAppCard from './PlatformWhatsAppCard'
import { platformAdminApi } from '../../lib/platformAdminApi'

vi.mock('../../lib/platformAdminApi', () => ({
  platformAdminApi: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}))

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><PlatformWhatsAppCard /></QueryClientProvider>)
}

beforeEach(() => vi.clearAllMocks())

describe('PlatformWhatsAppCard', () => {
  it('shows the linked number', async () => {
    vi.mocked(platformAdminApi.get).mockResolvedValue({ data: { state: 'connected', qr: null, phoneNumber: '+972501234567' } })
    renderCard()
    expect(await screen.findByText('Connected as +972501234567')).toBeInTheDocument()
  })

  it('starts linking and shows the QR code', async () => {
    vi.mocked(platformAdminApi.get)
      .mockResolvedValueOnce({ data: { state: 'disconnected', qr: null, phoneNumber: null } })
      .mockResolvedValue({ data: { state: 'qr', qr: 'data:image/png;base64,x', phoneNumber: null } })
    vi.mocked(platformAdminApi.post).mockResolvedValue({ data: {} })
    renderCard()

    await userEvent.click(await screen.findByRole('button', { name: 'Link' }))

    expect(platformAdminApi.post).toHaveBeenCalledWith('/platform-admin/platform-whatsapp/link')
    await waitFor(() => expect(screen.getByAltText('WhatsApp link QR code')).toBeInTheDocument())
  })
})
