import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CancelOptionsModal from './CancelOptionsModal'
import { api } from '../../lib/api'

vi.mock('../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

function renderModal(waitlistEnabled = true, whatsAppNumber: string | null = '+972500000000') {
  vi.mocked(api.get).mockImplementation((url: string) => Promise.resolve({
    data: url === '/admin/settings' ? { whatsAppNumber } : url === '/admin/appointments/appt-1' ? { date: '2027-03-01', startTime: '10:00', endTime: '10:30' } : [],
  }))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onClose = vi.fn()
  const onDone = vi.fn()
  render(
    <QueryClientProvider client={queryClient}>
      <CancelOptionsModal lang="EN" appointmentId="appt-1" waitlistEnabled={waitlistEnabled} onClose={onClose} onDone={onDone} />
    </QueryClientProvider>
  )
  return { onClose, onDone }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('CancelOptionsModal', () => {
  it('shows the server error instead of failing silently', async () => {
    vi.mocked(api.patch).mockRejectedValue({ response: { data: { error: 'Slot is no longer available' } } })
    const { onDone } = renderModal(true)

    await userEvent.click(screen.getByText('Cancel Only'))

    expect(await screen.findByText('Slot is no longer available')).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('freezing closes the time first, then cancels without a message', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { id: 'block-1' } })
    vi.mocked(api.patch).mockResolvedValue({ data: {} })
    const { onDone } = renderModal(true)

    await userEvent.click(screen.getByText('Freeze the time'))

    expect(api.post).toHaveBeenCalledWith('/admin/schedule/blocked', { date: '2027-03-01', startTime: '10:00', endTime: '10:30', reason: 'Frozen' })
    expect(api.patch).toHaveBeenCalledWith('/admin/appointments/appt-1', { status: 'CANCELLED', notifyWaitlist: false, notifyCustomer: false })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a refused freeze opens the time again', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { id: 'block-1' } })
    vi.mocked(api.delete).mockResolvedValue({ data: {} })
    vi.mocked(api.patch).mockRejectedValue({ response: { data: { error: 'Already cancelled' } } })
    const { onDone } = renderModal(true)

    await userEvent.click(screen.getByText('Freeze the time'))

    expect(await screen.findByText('Already cancelled')).toBeInTheDocument()
    expect(api.delete).toHaveBeenCalledWith('/admin/schedule/blocked/block-1')
    expect(onDone).not.toHaveBeenCalled()
  })

  it('shows all three options when the waitlist is enabled', () => {
    renderModal(true)

    expect(screen.getByText('Offer to Waitlist')).toBeInTheDocument()
    expect(screen.getByText('Cancel Only')).toBeInTheDocument()
    expect(screen.getByText('Replace Customer')).toBeInTheDocument()
  })

  it('hides "Offer to Waitlist" when the waitlist is not enabled for this business', () => {
    renderModal(false)

    expect(screen.queryByText('Offer to Waitlist')).not.toBeInTheDocument()
    expect(screen.getByText('Cancel Only')).toBeInTheDocument()
  })

  it('offering to the waitlist cancels with notifyWaitlist:true', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { ok: true } })
    const { onDone } = renderModal(true)

    await userEvent.click(screen.getByText('Offer to Waitlist'))

    expect(api.patch).toHaveBeenCalledWith('/admin/appointments/appt-1', { status: 'CANCELLED', notifyWaitlist: true, notifyCustomer: true })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('cancelling only cancels with notifyWaitlist:false', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { ok: true } })
    const { onDone } = renderModal(true)

    await userEvent.click(screen.getByText('Cancel Only'))

    expect(api.patch).toHaveBeenCalledWith('/admin/appointments/appt-1', { status: 'CANCELLED', notifyWaitlist: false, notifyCustomer: true })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('replacing the customer submits the new customer to the replace-customer endpoint', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { ok: true } })
    const { onDone } = renderModal(true)

    await userEvent.click(screen.getByText('Replace Customer'))
    await userEvent.click(screen.getByText('New Customer'))
    await userEvent.type(screen.getByPlaceholderText('Customer Name'), 'Sam')
    await userEvent.type(screen.getByPlaceholderText('Family Name'), 'Adams')
    await userEvent.type(screen.getByPlaceholderText('Phone Number'), '+15550001111')
    // The options-list "Replace Customer" button is gone once we're in the replace sub-view --
    // only the confirm button shares that label now, so this is unambiguous.
    await userEvent.click(screen.getByText('Replace Customer'))

    expect(api.patch).toHaveBeenCalledWith('/admin/appointments/appt-1/customer', {
      customerName: 'Sam', customerFamilyName: 'Adams', customerPhone: '+15550001111', notifyCustomer: true,
    })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('unticking "let the customer know" sends notifyCustomer:false', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { ok: true } })
    renderModal(true)

    await userEvent.click(await screen.findByLabelText('Let the customer know'))
    await userEvent.click(screen.getByText('Cancel Only'))

    expect(api.patch).toHaveBeenCalledWith('/admin/appointments/appt-1', { status: 'CANCELLED', notifyWaitlist: false, notifyCustomer: false })
  })

  it('hides the WhatsApp checkbox when the business has no linked number', async () => {
    renderModal(true, null)

    await screen.findByText('Cancel Only')
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByLabelText('Let the customer know')).not.toBeInTheDocument()
  })
})
