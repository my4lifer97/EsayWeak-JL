import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SupportPage from './SupportPage'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'

vi.mock('../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}))
vi.mock('../../lib/auth', () => ({
  useAuth: vi.fn(),
}))

const ticket = {
  id: 't1', reference: 'ABC123', category: 'WhatsAppBot', subject: 'Bot is silent', status: 'Open',
  createdAt: '2026-11-14T10:00:00Z', updatedAt: '2026-11-14T11:00:00Z',
  messages: [
    { id: 'm1', fromAdmin: false, text: 'No answers today', createdAt: '2026-11-14T10:00:00Z' },
    { id: 'm2', fromAdmin: true, text: 'Please re-link the number', createdAt: '2026-11-14T11:00:00Z' },
  ],
}

function mockGet(tickets: unknown[]) {
  vi.mocked(api.get).mockImplementation((url: string) =>
    Promise.resolve({ data: url.endsWith('/contact') ? { email: 'help@example.com', phone: null } : tickets }) as never)
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queryClient}><SupportPage /></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useAuth).mockReturnValue({ language: 'EN' } as ReturnType<typeof useAuth>)
})

describe('SupportPage', () => {
  it('shows the support email and no phone row when none is set', async () => {
    mockGet([])
    renderPage()
    expect(await screen.findByText('help@example.com')).toBeInTheDocument()
    expect(screen.queryByText(/Phone:/)).not.toBeInTheDocument()
    expect(screen.getByText('No tickets yet.')).toBeInTheDocument()
  })

  it('asks for a category before sending', async () => {
    mockGet([])
    renderPage()
    await userEvent.type(await screen.findByLabelText('Subject'), 'Help')
    await userEvent.type(screen.getByLabelText('What happened?'), 'Something broke')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findAllByText('Choose a category')).not.toHaveLength(0)
    expect(api.post).not.toHaveBeenCalled()
  })

  it('opens a ticket with the chosen category', async () => {
    mockGet([])
    vi.mocked(api.post).mockResolvedValue({ data: ticket })
    renderPage()
    await userEvent.selectOptions(await screen.findByLabelText('Category'), 'WhatsAppBot')
    await userEvent.type(screen.getByLabelText('Subject'), ' Bot is silent ')
    await userEvent.type(screen.getByLabelText('What happened?'), 'No answers today')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/support/tickets',
      { category: 'WhatsAppBot', subject: 'Bot is silent', message: 'No answers today' }))
    expect(await screen.findByText('Ticket sent. We will get back to you soon.')).toBeInTheDocument()
  })

  it("shows support's note in an opened ticket and sends a reply", async () => {
    mockGet([ticket])
    vi.mocked(api.post).mockResolvedValue({ data: ticket })
    renderPage()
    await userEvent.click(await screen.findByText('Bot is silent'))
    expect(screen.getByText('Please re-link the number')).toBeInTheDocument()
    await userEvent.type(screen.getByPlaceholderText('Write a reply…'), 'Done, thanks')
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/support/tickets/t1/messages', { text: 'Done, thanks' }))
  })
})
