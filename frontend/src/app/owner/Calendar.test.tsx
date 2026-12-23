import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { localToday } from '../../lib/localDate'
import Calendar from './Calendar'

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ language: 'EN' }) }))
vi.mock('../../lib/api', () => ({ api: { get: vi.fn() } }))
vi.mock('../../components/admin/NewAppointmentModal', () => ({ default: ({ defaultTime }: { defaultTime?: string }) => <p>NEW AT {defaultTime}</p> }))

const every = (over: object) => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, ...over }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 11, 10) })
  vi.mocked(api.get).mockImplementation((url: string) => {
    const data = url === '/admin/schedule' ? {
      workingHours: every({ startTime: '09:00', endTime: '14:00', isActive: true }), breaks: [],
      blockedSlots: [{ id: 'b', date: localToday(), startTime: '13:00', endTime: '14:00', reason: 'Dentist' }],
    } : url.endsWith('preset-schedule') ? { schedule: null } : []
    return Promise.resolve({ data }) as ReturnType<typeof api.get>
  })
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Calendar /></MemoryRouter></QueryClientProvider>)
  return () => vi.useRealTimers()
})

describe('owner calendar', () => {
  it('explains a blocked time when it is tapped', async () => {
    await userEvent.click(await screen.findByRole('button', { name: /Dentist/ }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Dentist')
    expect(screen.getByRole('button', { name: 'Edit in Schedule' })).toBeInTheDocument()
  })

  it('books from a half hour, but not one already over', async () => {
    await screen.findByRole('button', { name: /Dentist/ })
    const halves = [...document.querySelectorAll<HTMLButtonElement>('button[tabindex="-1"]')]
    expect(halves.map((b) => b.disabled)).toEqual([true, true, true, true, false, false, false, false, false, false])
    await userEvent.click(halves[5])
    expect(screen.getByText('NEW AT 11:30')).toBeInTheDocument()
  })
})
