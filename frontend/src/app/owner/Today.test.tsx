import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '../../lib/auth'
import { CustomerAuthProvider } from '../../lib/customerAuth'
import { api } from '../../lib/api'
import Today from './Today'

vi.mock('../../lib/api', async (original) => ({ ...(await original<typeof import('../../lib/api')>()), api: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }))

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
  localStorage.setItem('user', JSON.stringify({ id: 'b', name: 'danale', email: 'a@example.com', slug: 'shop' }))
  localStorage.setItem('lang', 'EN')
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

function open(settings: object) {
  vi.mocked(api.get).mockImplementation(((url: string) => Promise.resolve({ data: url === '/admin/settings' ? { name: 'danale', ...settings } : url === '/admin/schedule' ? { workingHours: [], breaks: [], blockedSlots: [] } : [] })) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><AuthProvider><CustomerAuthProvider><Today /></CustomerAuthProvider></AuthProvider></MemoryRouter>
    </QueryClientProvider>)
}

it('greets the person by their own name', async () => {
  open({ ownerFirstName: 'Dana', ownerFamilyName: 'Levi' })
  expect(await screen.findByText('Dana Levi')).toBeInTheDocument()
  expect(screen.queryByText('danale')).toBeNull()
})

it('keeps the business name for an account opened without one', async () => {
  open({})
  expect(await screen.findByText('danale')).toBeInTheDocument()
})
