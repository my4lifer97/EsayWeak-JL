import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ContactCode from '../../components/admin/ContactCode'
import { api } from '../../lib/api'

vi.mock('../../lib/api', async (original) => ({ ...(await original<typeof import('../../lib/api')>()), api: { post: vi.fn() } }))

const field = (value: string) => <ContactCode app lang="EN" kind="phone" value={value} known={['+972501110001', null]} />

it('asks nothing for a number that is already saved, however it is written', () => {
  const { container } = render(field('050-111-0001'))
  expect(container).toBeEmptyDOMElement()
})

it('sends a code to a new number and checks it at the sixth digit', async () => {
  vi.mocked(api.post).mockResolvedValueOnce({ data: { channel: 'sms' } }).mockRejectedValueOnce({ response: { data: { error: 'Invalid or expired code' } } }).mockResolvedValueOnce({ data: {} })
  const { rerender } = render(field('0502220002'))
  fireEvent.click(screen.getByRole('button', { name: 'Send Code' }))
  const input = await screen.findByLabelText('Enter the 6-digit code')
  expect(api.post).toHaveBeenCalledWith('/admin/contact-codes', { phone: '0502220002' })

  fireEvent.change(input, { target: { value: '111111' } })
  expect(await screen.findByText('Invalid or expired code')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Enter the 6-digit code'), { target: { value: '٢٢٢٢٢٢' } })
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Confirmed'))
  expect(api.post).toHaveBeenLastCalledWith('/admin/contact-codes/verify', { phone: '0502220002', code: '222222' })

  // Another number starts over.
  rerender(field('0503330003'))
  expect(screen.getByRole('button', { name: 'Send Code' })).toBeInTheDocument()
})
