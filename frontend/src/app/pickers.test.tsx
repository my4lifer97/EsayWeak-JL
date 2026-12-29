import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Pickers from './Pickers'
import { ToastHost } from './ui'

Element.prototype.scrollIntoView = vi.fn()

function Page() {
  const [v, setV] = useState({ day: '2026-12-26', time: '', city: '' })
  return (
    <>
      <ToastHost />
      <form>
        <label>Name<input required aria-label="Name" /></label>
        <label htmlFor="day">Day</label>
        <input id="day" type="date" min="2026-12-20" value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} />
        <input aria-label="From" type="time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} />
        <select aria-label="City" value={v.city} onChange={(e) => setV({ ...v, city: e.target.value })}>
          <option value="">All cities</option><option value="h">Haifa</option><option value="n" disabled>Nazareth</option>
        </select>
        <button>Send</button>
      </form>
      <p>{v.day} {v.time} {v.city}</p>
      <Pickers lang="EN" />
    </>
  )
}

describe("the app's own windows", () => {
  it('picks a date, and not one before the first allowed day', async () => {
    render(<Page />)
    await userEvent.click(screen.getByLabelText('Day'))
    const sheet = within(screen.getByRole('dialog', { name: 'Day' }))
    expect(sheet.getByRole('button', { name: '19 December 2026' })).toBeDisabled()
    expect(sheet.getByRole('button', { name: 'Previous month' })).toBeDisabled()
    await userEvent.click(sheet.getByRole('button', { name: 'Next month' }))
    await userEvent.click(sheet.getByRole('button', { name: '3 January 2027' }))
    expect(screen.getByText('2027-01-03')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('picks any minute of the day', async () => {
    render(<Page />)
    await userEvent.click(screen.getByLabelText('From'))
    const sheet = within(screen.getByRole('dialog', { name: 'From' }))
    await userEvent.click(within(sheet.getByRole('group', { name: 'Hour' })).getByText('00'))
    await userEvent.click(sheet.getByRole('button', { name: 'One minute earlier' }))
    await userEvent.click(sheet.getByRole('button', { name: 'Done' }))
    expect(screen.getByText('2026-12-26 23:59')).toBeInTheDocument()
  })

  it('picks from a list, and Escape leaves it as it was', async () => {
    render(<Page />)
    await userEvent.click(screen.getByLabelText('City'))
    expect(screen.getByRole('menuitemradio', { name: 'Nazareth' })).toBeDisabled()
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Haifa' }))
    expect(screen.getByLabelText('City')).toHaveValue('h')
    await userEvent.click(screen.getByLabelText('City'))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByLabelText('City')).toHaveValue('h')
  })

  it('says which field is missing in its own words', async () => {
    render(<Page />)
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByRole('status')).toHaveTextContent('Please fill in: Name')
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true')
  })
})
