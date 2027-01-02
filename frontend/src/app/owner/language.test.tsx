import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '../../lib/auth'
import { CustomerAuthProvider } from '../../lib/customerAuth'
import { api } from '../../lib/api'
import { SettingsMenu, planLabel } from './Settings'

vi.mock('../../lib/api', async (original) => ({ ...(await original<typeof import('../../lib/api')>()), api: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }))

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
  localStorage.setItem('user', JSON.stringify({ id: 'b', name: 'Shop', email: 'a@example.com', slug: 'shop' }))
  localStorage.setItem('lang', 'EN')
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><AuthProvider><CustomerAuthProvider><SettingsMenu /></CustomerAuthProvider></AuthProvider></MemoryRouter>
  </QueryClientProvider>)
const on = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')

it('changes the language at the tap, before anything has loaded', async () => {
  let answer = (_: unknown) => {}
  vi.mocked(api.get).mockReturnValue(new Promise((r) => { answer = r }) as never)
  vi.mocked(api.patch).mockReturnValue(new Promise(() => {}) as never)
  open()
  fireEvent.click(screen.getByRole('button', { name: 'עברית' }))
  expect(on('עברית')).toBe('true')
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/settings', { language: 'HE' }))
  // The old saved language arriving late doesn't undo the choice.
  answer({ data: { language: 'EN', subscriptionStatus: 'ACTIVE', trialEndsAt: '2026-01-01T00:00:00Z' } })
  await new Promise((r) => setTimeout(r, 20))
  expect(on('עברית')).toBe('true')
})

it('goes back when the server refuses', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: { language: 'EN', subscriptionStatus: 'ACTIVE', trialEndsAt: '2026-01-01T00:00:00Z' } })
  vi.mocked(api.patch).mockRejectedValue(new Error('no'))
  open()
  fireEvent.click(screen.getByRole('button', { name: 'עברית' }))
  await waitFor(() => expect(on('English')).toBe('true'))
})

it('a finished trial reads free for now until subscriptions open', () => {
  const s = { subscriptionStatus: 'TRIAL', trialEndsAt: '2026-01-01T00:00:00Z', paidUntil: null }
  expect(planLabel({ ...s, billing: null } as never, 'EN')).toBe('Free for now ✓')
  expect(planLabel({ ...s, billing: {} } as never, 'EN')).toBe('Your subscription has ended')
})
