import { beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import SettingsPage from './SettingsPage'
import { AuthProvider } from '../../lib/auth'
import { ThemeProvider } from '../../lib/theme'
import { api } from '../../lib/api'

vi.mock('../../lib/api', async (original) => {
  const real = await original<typeof import('../../lib/api')>()
  return { ...real, api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }
})

const settings = {
  name: 'Shop', phone: '', description: '', slug: 'shop', logo: null, language: 'EN', whatsAppNumber: null,
  trialEndsAt: '2099-01-01T00:00:00Z', subscriptionStatus: 'TRIAL', paidUntil: null, ownerEmail: 'a@b.c', isListed: true,
}
const show = (more: object) => {
  vi.mocked(api.get).mockResolvedValue({ data: { ...settings, ...more } })
  const router = createMemoryRouter([{ path: '/', element: <SettingsPage /> }])
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ThemeProvider><AuthProvider><RouterProvider router={router} /></AuthProvider></ThemeProvider></QueryClientProvider>)
}
beforeEach(() => { localStorage.clear(); vi.mocked(api.post).mockReset() })

it('says nothing about a price while subscriptions are not open', async () => {
  show({ billing: null })
  await screen.findByText('Subscribe Now')
  expect(screen.queryByText(/₪/)).toBeNull()
  expect(screen.queryByText('Cancel subscription')).toBeNull()
})

it('shows the price before subscribing', async () => {
  show({ billing: { monthlyAmount: 120, nextChargeAt: null, endsAt: null, paymentFailed: false } })
  await screen.findByText('₪120 a month. Cancel anytime.')
})

it('a paying owner sees the next payment and can cancel after confirming', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: {} })
  show({ subscriptionStatus: 'ACTIVE', billing: { monthlyAmount: 120, nextChargeAt: '2027-03-05T10:00:00Z', endsAt: null, paymentFailed: false } })
  await screen.findByText('₪120 a month. Next payment: 5 Mar 2027')
  expect(screen.queryByText('Subscribe Now')).toBeNull()
  screen.getByText('Cancel subscription').click()
  const dialog = await screen.findByRole('alertdialog')
  expect(api.post).not.toHaveBeenCalled()
  dialog.querySelector('button')!.click()
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/billing/cancel'))
})

it('a cancelled owner sees the last day and can subscribe again', async () => {
  show({ subscriptionStatus: 'ACTIVE', billing: { monthlyAmount: 120, nextChargeAt: null, endsAt: '2027-03-05T10:00:00Z', paymentFailed: false } })
  await screen.findByText('Cancelled. Your business keeps working until 5 Mar 2027.')
  screen.getByText('Subscribe Now')
})

it('an old trial reads free while subscriptions are not open, and ended once they are', async () => {
  show({ trialEndsAt: '2026-01-01T00:00:00Z', billing: null })
  await screen.findByText('Free for now ✓')
  cleanup()
  show({ trialEndsAt: '2026-01-01T00:00:00Z', billing: { monthlyAmount: 120, nextChargeAt: null, endsAt: null, paymentFailed: false } })
  await screen.findByText('Subscription expired — please contact support')
})
