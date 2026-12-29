import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { AuthProvider } from '../../lib/auth'
import { api } from '../../lib/api'
import { OwnerChats } from './Chats'
import { ChatSettings } from './Settings'

vi.mock('../../lib/api', async (original) => ({ ...(await original<typeof import('../../lib/api')>()), api: { get: vi.fn(), patch: vi.fn() } }))

it('saves who may talk and the private WhatsApp number', async () => {
  localStorage.setItem('token', 't')
  localStorage.setItem('user', JSON.stringify({ id: 'b', name: 'Shop', email: 'a@example.com', slug: 'shop' }))
  localStorage.setItem('lang', 'EN')
  vi.mocked(api.get).mockResolvedValue({ data: { name: 'Shop', language: 'EN', chatbotInquiryEnabled: false, inquiryNotifyViaWhatsApp: false, inquiryWhatsAppNumber: null, inquiryNotifyViaEmail: false, inquiryEmail: null } })
  vi.mocked(api.patch).mockResolvedValue({ data: {} })
  const router = createMemoryRouter([{ path: '/', element: <AuthProvider><ChatSettings /></AuthProvider> }])
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>)

  // While talking is off there is nothing to be told about.
  const talk = await screen.findByRole('switch', { name: 'Customers can ask to talk to me' })
  expect(screen.queryByRole('switch', { name: 'Notify me via WhatsApp' })).toBeNull()
  fireEvent.click(talk)
  fireEvent.click(screen.getByRole('switch', { name: 'Notify me via WhatsApp' }))
  fireEvent.change(screen.getByLabelText('My private WhatsApp number'), { target: { value: '0501234567' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/settings', expect.objectContaining({ chatbotInquiryEnabled: true, inquiryNotifyViaWhatsApp: true, inquiryWhatsAppNumber: '0501234567' })))
})

it('offers to turn talking on where the chats are', async () => {
  localStorage.setItem('token', 't')
  localStorage.setItem('user', JSON.stringify({ id: 'b', name: 'Shop', email: 'a@example.com', slug: 'shop' }))
  localStorage.setItem('lang', 'EN')
  let on = false
  vi.mocked(api.get).mockImplementation(async (url: string) => ({ data: url === '/admin/settings' ? { name: 'Shop', language: 'EN', chatbotInquiryEnabled: on } : [] }))
  vi.mocked(api.patch).mockReset().mockImplementation(async () => { on = true; return { data: {} } })
  const router = createMemoryRouter([{ path: '/', element: <AuthProvider><OwnerChats /></AuthProvider> }])
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/settings', expect.objectContaining({ chatbotInquiryEnabled: true })))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull())
})
