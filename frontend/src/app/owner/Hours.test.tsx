import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../../lib/auth'
import { api } from '../../lib/api'
import { CustomerCard, Customers } from './Customers'
import Hours from './Hours'

vi.mock('../../lib/api', async (original) => ({ ...(await original<typeof import('../../lib/api')>()), api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }))

const days = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startTime: '09:00', endTime: '17:00', isActive: dayOfWeek < 5 }))
const breaks = [{ dayOfWeek: 1, startTime: '12:00', endTime: '13:00' }]
const off = (id: string, date: string, reason = 'Trip') => ({ id, date, startTime: null, endTime: null, reason })
const data: Record<string, unknown> = {
  '/admin/schedule': { workingHours: days, breaks, blockedSlots: [off('a', '2098-02-01'), off('b', '2098-02-02'), off('c', '2098-02-05'), off('old', '2020-01-01', 'Over')] },
  '/admin/schedule/presets': [{ id: 'usual', name: 'Default', isDefault: true, createdAt: '', days, breaks }],
  '/admin/schedule/preset-schedule': { schedule: null },
  '/admin/customers': [
    { id: 'c1', name: 'Dana', familyName: 'Levi', phone: '+972501234567', visits: 2, lastVisit: '2026-01-05', nextVisit: null },
    { id: 'c2', name: 'Avi', familyName: 'Bar', phone: '+972521112222', visits: 0, lastVisit: null, nextVisit: null },
  ],
  '/admin/appointments': [],
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
  localStorage.setItem('user', JSON.stringify({ id: 'b', name: 'Shop', email: 'a@example.com', slug: 'shop' }))
  localStorage.setItem('lang', 'EN')
  vi.mocked(api.get).mockImplementation((url: string) => Promise.resolve({ data: data[url] ?? {} }) as never)
  vi.mocked(api.post).mockResolvedValue({ data: [] })
  vi.mocked(api.put).mockResolvedValue({ data: {} })
  vi.mocked(api.delete).mockResolvedValue({ data: {} })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const open = (path: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><AuthProvider><Routes>
      <Route path="/admin/schedule" element={<Hours />} />
      <Route path="/admin/customers" element={<Customers />} />
      <Route path="/admin/customers/:id" element={<CustomerCard />} />
    </Routes></AuthProvider></MemoryRouter>
  </QueryClientProvider>)

it('changes one day and leaves the others alone', async () => {
  open('/admin/schedule')
  fireEvent.click(await screen.findByRole('button', { name: /^Monday/ }))
  fireEvent.click(screen.getByRole('switch', { name: 'Open' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  const [url, body] = vi.mocked(api.put).mock.calls[0] as [string, { name: string; days: typeof days; breaks: typeof breaks }]
  expect(url).toBe('/admin/schedule/presets/usual')
  expect(body.name).toBe('Default')
  expect(body.days.filter((d) => d.isActive).map((d) => d.dayOfWeek)).toEqual([0, 2, 3, 4])
  expect(body.breaks).toEqual(breaks)
})

it('copies a day, with its break, to the open days only', async () => {
  open('/admin/schedule')
  fireEvent.click(await screen.findByRole('button', { name: /^Monday/ }))
  fireEvent.click(screen.getByRole('switch', { name: 'Same hours on all my open days' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  const body = vi.mocked(api.put).mock.calls[0][1] as { days: typeof days; breaks: typeof breaks }
  expect(body.days).toEqual(days)
  expect(body.breaks.map((b) => b.dayOfWeek)).toEqual([0, 1, 2, 3, 4])
})

it('saves nothing when the owner goes back from the bookings warning', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: [{ id: 'x', date: '2098-01-05', startTime: '10:00', endTime: '10:30', customerName: 'Dana', itemName: 'Massage' }] })
  open('/admin/schedule')
  fireEvent.click(await screen.findByRole('button', { name: /^Monday/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Go back' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Go back' })).toBeNull())
  expect(api.put).not.toHaveBeenCalled()
})

it('shows a holiday as one row, hides past ones, and removes all its days', async () => {
  open('/admin/schedule')
  const remove = await screen.findAllByRole('button', { name: /^Remove: / })
  expect(remove).toHaveLength(2)
  expect(screen.queryByText('Over')).toBeNull()
  fireEvent.click(remove[0])
  fireEvent.click(await screen.findByRole('button', { name: 'Remove' }))
  await waitFor(() => expect(vi.mocked(api.delete).mock.calls.map((c) => c[0])).toEqual(['/admin/schedule/blocked/a', '/admin/schedule/blocked/b']))
})

it('finds a customer by a phone typed the local way, and opens them', async () => {
  open('/admin/customers')
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: '050-123' } })
  expect(screen.queryByText('Avi Bar')).toBeNull()
  fireEvent.click(screen.getByText('Dana Levi'))
  expect((await screen.findByRole('link', { name: 'Call' })).getAttribute('href')).toBe('tel:+972501234567')
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/admin/appointments', { params: { filter: 'all', customerId: 'c1', take: 200 } }))
})
