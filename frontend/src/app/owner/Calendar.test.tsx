import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { localToday } from '../../lib/localDate'
import Calendar from './Calendar'

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ language: 'EN' }) }))
vi.mock('../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }))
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
    vi.mocked(api.delete).mockResolvedValue({})
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(api.delete).toHaveBeenCalledWith('/admin/schedule/blocked/b')
  })

  it('books from a half hour, but not one already over', async () => {
    await screen.findByRole('button', { name: /Dentist/ })
    const halves = [...document.querySelectorAll<HTMLButtonElement>('button[tabindex="-1"]')]
    expect(halves.map((b) => b.disabled)).toEqual([true, true, true, true, false, false, false, false, false, false])
    await userEvent.click(halves[5])
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'New Appointment' }))
    expect(screen.getByText('NEW AT 11:30')).toBeInTheDocument()
  })

  it('adds a break from a half hour until the hour that is picked, for that day only', async () => {
    await screen.findByRole('button', { name: /Dentist/ })
    vi.mocked(api.post).mockResolvedValue({ data: [] })
    await userEvent.click(document.querySelectorAll<HTMLButtonElement>('button[tabindex="-1"]')[5])
    const times = within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent).filter((t) => /^\d\d:\d\d$/.test(t!))
    expect(times).toEqual(['11:45', '12:00', '12:15', '12:30', '13:00', '13:30', '14:00'])
    expect(screen.getByRole('button', { name: '12:30' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: '13:00' }))
    await userEvent.click(screen.getByRole('button', { name: /Add a break/ }))
    const hours = { startTime: '11:30', endTime: '13:00' }
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/schedule/blocked', { date: '2026-12-23', ...hours, reason: 'Break' }))
    expect(api.post).toHaveBeenCalledWith('/admin/schedule/blocked/conflicts', { startDate: '2026-12-23', endDate: null, ...hours })
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('jumps to any day and its week from the name of the month', async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'December 2026' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await userEvent.click(screen.getByRole('button', { name: '14 January 2027' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'January 2027' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Jan(uary)? 14/, pressed: true })).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith(expect.stringContaining('startDate=2027-01-10&endDate=2027-01-16'))
  })

  it('opens one date with a double tap, and changes only that date', async () => {
    await screen.findByRole('button', { name: /Dentist/ })
    vi.mocked(api.post).mockResolvedValue({ data: [] })
    vi.mocked(api.put).mockResolvedValue({ data: {} })
    const friday = screen.getByRole('button', { name: /Friday/ })
    await userEvent.click(friday)
    expect(screen.queryByRole('dialog')).toBeNull()
    await userEvent.click(friday)
    expect(screen.getByRole('dialog')).toHaveTextContent('Friday')
    await userEvent.click(screen.getByRole('switch', { name: 'Open' }))
    await userEvent.type(screen.getByLabelText(/Why it's closed/), 'Holiday')
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
    await vi.waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/schedule/dates/2026-12-25', { isOpen: false, reason: 'Holiday' }))
    expect(api.post).toHaveBeenCalledWith('/admin/schedule/presets/conflicts', expect.objectContaining({ startDate: '2026-12-25', endDate: '2026-12-25' }))
  })

  it('does not change a day that is over', async () => {
    await screen.findByRole('button', { name: /Dentist/ })
    await userEvent.dblClick(screen.getByRole('button', { name: /Monday/ }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: /Change this day/ })).toBeNull()
  })
})
