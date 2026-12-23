import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import DeleteAccountPage from './DeleteAccountPage'
import { useCustomerAuth } from '../../lib/customerAuth'
import { customerApi } from '../../lib/customerApi'

vi.mock('../../lib/customerAuth', () => ({ useCustomerAuth: vi.fn() }))
vi.mock('../../lib/customerApi', () => ({ customerApi: { delete: vi.fn() } }))
vi.mock('../../components/customer/CustomerAccountNav', () => ({ default: () => null }))

function mockAuth(overrides: Partial<ReturnType<typeof useCustomerAuth>> = {}) {
  vi.mocked(useCustomerAuth).mockReturnValue({
    language: 'EN',
    isAuthenticated: true,
    logout: vi.fn(),
    ...overrides,
  } as ReturnType<typeof useCustomerAuth>)
}

function renderPage() {
  return render(<MemoryRouter><DeleteAccountPage /></MemoryRouter>)
}

describe('DeleteAccountPage', () => {
  beforeEach(() => { vi.mocked(customerApi.delete).mockReset() })

  it('asks a signed-out visitor to sign in first, coming back here', () => {
    mockAuth({ isAuthenticated: false })
    renderPage()

    const link = screen.getByRole('link', { name: 'Sign in to delete your account' })
    expect(link).toHaveAttribute('href', '/login?next=/account/delete')
    expect(screen.queryByRole('button', { name: 'Delete my account' })).not.toBeInTheDocument()
  })

  it('deletes only after the confirmation, then signs out', async () => {
    const logout = vi.fn()
    mockAuth({ logout })
    vi.mocked(customerApi.delete).mockResolvedValue({ status: 204 })
    renderPage()

    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    expect(customerApi.delete).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }))

    await waitFor(() => expect(screen.getByText('Your account was deleted.')).toBeInTheDocument())
    expect(customerApi.delete).toHaveBeenCalledWith('/customer/account')
    expect(logout).toHaveBeenCalled()
  })

  it('keeps the account when the customer says no', async () => {
    mockAuth()
    renderPage()

    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    await userEvent.click(screen.getByRole('button', { name: 'No, keep it' }))

    expect(customerApi.delete).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeInTheDocument()
  })

  it('shows the server error and stays signed in when deleting fails', async () => {
    const logout = vi.fn()
    mockAuth({ logout })
    vi.mocked(customerApi.delete).mockRejectedValue(Object.assign(new Error('Request failed'),
      { response: { status: 403, data: { error: "This can't be done while logged in as the customer." } } }))
    renderPage()

    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("This can't be done while logged in as the customer.")
    expect(logout).not.toHaveBeenCalled()
  })
})
