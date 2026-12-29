import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AxiosInstance } from 'axios'
import { useAuth } from '../lib/auth'
import { useCustomerAuth } from '../lib/customerAuth'
import Login from './customer/Login'
import Chat, { type ChatMessage } from './shared/Chat'
import { CustomerOnly, OwnerOnly } from './shell'
import Start from './Start'
import { APP } from './strings'

vi.mock('../lib/auth', () => ({ useAuth: vi.fn() }))
vi.mock('../lib/customerAuth', () => ({ useCustomerAuth: vi.fn() }))

const setOwnerLang = vi.fn(), requestOtp = vi.fn(), verifyOtp = vi.fn()
function signedIn({ customer = false, owner = false, mustChangePassword = false } = {}) {
  vi.mocked(useCustomerAuth).mockReturnValue({ language: 'EN', isAuthenticated: customer, setLanguage: vi.fn(), requestOtp, verifyOtp } as unknown as ReturnType<typeof useCustomerAuth>)
  vi.mocked(useAuth).mockReturnValue({ language: 'EN', isAuthenticated: owner, user: owner ? { mustChangePassword } : null, setLang: setOwnerLang } as unknown as ReturnType<typeof useAuth>)
}

function open(path: string) {
  const router = createMemoryRouter([
    { path: '/', element: <Start /> },
    { path: '/login', element: <Login /> },
    { element: <CustomerOnly />, children: [{ path: '/account/home', element: <p>CUSTOMER HOME</p> }, { path: '/account/bookings', element: <p>BOOKINGS</p> }] },
    { path: '/admin/login', element: <p>OWNER LOGIN</p> },
    { path: '/admin/set-password', element: <p>SET PASSWORD</p> },
    { element: <OwnerOnly />, children: [{ path: '/admin/dashboard', element: <p>OWNER HOME</p> }] },
  ], { initialEntries: [path] })
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); signedIn() })

describe('first page', () => {
  it('sends a customer and an owner to their own sign-in', async () => {
    const router = open('/')
    await userEvent.click(screen.getByRole('button', { name: /I am a customer/ }))
    expect(router.state.location.pathname).toBe('/login')
    await router.navigate('/')
    await userEvent.click(await screen.findByRole('button', { name: /I own a business/ }))
    expect(await screen.findByText('OWNER LOGIN')).toBeInTheDocument()
    expect(setOwnerLang).toHaveBeenLastCalledWith('EN')
  })

  it('opens the side used last when both are signed in', () => {
    signedIn({ customer: true, owner: true })
    localStorage.setItem('appSide', 'owner')
    open('/')
    expect(screen.getByText('OWNER HOME')).toBeInTheDocument()
  })
})

describe('guards', () => {
  it('asks a signed-out customer to sign in, then returns', () => {
    const router = open('/account/bookings')
    expect(router.state.location.pathname + router.state.location.search).toBe('/login?next=%2Faccount%2Fbookings')
  })

  it('holds an owner on a new password until it is set', () => {
    signedIn({ owner: true, mustChangePassword: true })
    open('/admin/dashboard')
    expect(screen.getByText('SET PASSWORD')).toBeInTheDocument()
  })
})

describe('customer sign-in', () => {
  it('asks a new customer for their name on the code step', async () => {
    requestOtp.mockResolvedValue({ isNewCustomer: true, channel: 'sms' })
    verifyOtp.mockResolvedValue(undefined)
    open('/login')
    await userEvent.type(screen.getByLabelText('Phone Number'), '0501234567')
    await userEvent.click(screen.getByRole('button', { name: 'Send Code' }))
    // Arabic digits are typed as they are on an Arabic keyboard.
    await userEvent.type(await screen.findByRole('textbox', { name: /code/i }), '١٢٣٤٥٦')
    const verify = screen.getByRole('button', { name: /Verify/ })
    expect(verify).toBeDisabled()
    await userEvent.type(screen.getByLabelText('First Name'), 'Dana')
    await userEvent.type(screen.getByLabelText('Family Name'), 'Levi')
    await userEvent.click(verify)
    expect(verifyOtp).toHaveBeenCalledWith('0501234567', '123456', 'Dana', 'Levi')
    await waitFor(() => expect(localStorage.getItem('appSide')).toBe('customer'))
  })

  it('says so when the code could not be sent', async () => {
    requestOtp.mockRejectedValue({ response: { status: 429 } })
    open('/login')
    await userEvent.type(screen.getByLabelText('Phone Number'), '0501234567')
    await userEvent.click(screen.getByRole('button', { name: 'Send Code' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})

describe('chat', () => {
  const message = (over: Partial<ChatMessage>): ChatMessage => ({ id: '1', fromOwner: true, text: 'Hello', isRead: true, createdAt: new Date().toISOString(), attachment: null, ...over })
  function openChat(http: { get: unknown; post: unknown }, onDraft = vi.fn(), draft = '', side: 'customer' | 'owner' = 'customer') {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Chat http={http as AxiosInstance} base="/customer/chats/joe" files="/customer/chats/attachments" side={side} name="Dana" lang="EN" draft={draft} onDraft={onDraft} />
      <Routes><Route path="/joe/book" element={<p>Booking screen</p>} /><Route path="*" element={null} /></Routes>
    </QueryClientProvider></MemoryRouter>)
    return onDraft
  }

  it('marks what the other side wrote as read', async () => {
    const post = vi.fn().mockResolvedValue({})
    openChat({ get: vi.fn().mockResolvedValue({ data: { messages: [message({ isRead: false })], hasOlder: false, talk: 'open' } }), post })
    expect(await screen.findByText('Hello')).toBeInTheDocument()
    await waitFor(() => expect(post).toHaveBeenCalledWith('/customer/chats/joe/read'))
  })

  it('has no way to ask where the owner switched talking off', async () => {
    openChat({ get: vi.fn().mockResolvedValue({ data: { messages: [message({})], hasOlder: false, talk: 'none', mayAsk: false } }), post: vi.fn() })
    expect(await screen.findByText(/doesn't take messages/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask to talk to the business' })).not.toBeInTheDocument()
  })

  it('sends the draft and empties the box', async () => {
    const post = vi.fn().mockResolvedValue({})
    const onDraft = openChat({ get: vi.fn().mockResolvedValue({ data: { messages: [], hasOlder: false, talk: 'open' } }), post }, vi.fn(), 'I am late')
    await userEvent.click(await screen.findByRole('button', { name: 'Send' }))
    expect(post).toHaveBeenCalledWith('/customer/chats/joe/messages', { text: 'I am late' })
    await waitFor(() => expect(onDraft).toHaveBeenCalledWith(''))
  })

  it('shows what is about talking, and leaves what happened to a booking to Notifications', async () => {
    const booked = { kind: 'booked', title: 'You are booked', appointmentId: 'a1', actions: ['move' as const, 'cancel' as const], url: null, over: false }
    const ended = { kind: 'talkEnded', title: 'Chat ended', appointmentId: null, actions: ['book' as const], url: '/joe/book', over: false }
    const post = vi.fn()
    openChat({ get: vi.fn().mockResolvedValue({ data: { messages: [message({ text: 'Ask again any time', notice: ended }), message({ id: '2', text: 'Cut at 17:00', notice: booked, isRead: false })], hasOlder: false, talk: 'none' } }), post })
    expect(await screen.findByText('Ask again any time')).toBeInTheDocument()
    expect(screen.queryByText('Cut at 17:00')).toBeNull()
    expect(post).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Book' }))
    expect(screen.getByText('Booking screen')).toBeInTheDocument()
  })

  it('opens a booking link inside the app and leaves other sites to the browser', async () => {
    const text = 'Haircut: https://torlink.esayweek.co.il/joe/book?itemId=1. Map: https://evil.example/torlink.esayweek.co.il'
    openChat({ get: vi.fn().mockResolvedValue({ data: { messages: [message({ text })], hasOlder: false, talk: 'open' } }), post: vi.fn() })
    expect(await screen.findByRole('link', { name: /evil/ })).toHaveAttribute('target', '_blank')
    const link = screen.getByRole('link', { name: 'https://torlink.esayweek.co.il/joe/book?itemId=1' })
    expect(link).toHaveAttribute('href', '/joe/book?itemId=1')
    await userEvent.click(link)
    expect(await screen.findByText('Booking screen')).toBeInTheDocument()
  })

  const closed = (talk: string) => vi.fn().mockResolvedValue({ data: { messages: [], hasOlder: false, talk } })

  it('lets a customer only ask to talk while the chat is closed', async () => {
    const post = vi.fn().mockResolvedValue({})
    openChat({ get: closed('none'), post })
    await userEvent.click(await screen.findByRole('button', { name: 'Ask to talk to the business' }))
    expect(post).toHaveBeenCalledWith('/customer/chats/joe/talk')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'On my way' })).not.toBeInTheDocument()
  })

  it('lets the customer take the request back', async () => {
    const post = vi.fn().mockResolvedValue({})
    openChat({ get: closed('asked'), post })
    expect(await screen.findByText(/opens once Dana approves/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the request' }))
    expect(post).toHaveBeenCalledWith('/customer/chats/joe/talk/end')
  })

  it.each([['Approve', true], ['Not now', false]])('lets the owner answer a request: %s', async (button, approve) => {
    const post = vi.fn().mockResolvedValue({})
    openChat({ get: closed('asked'), post }, vi.fn(), '', 'owner')
    expect(await screen.findByText('Dana wants to talk to you')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: button }))
    expect(post).toHaveBeenCalledWith('/customer/chats/joe/talk', { approve })
  })

  it('keeps the draft when sending fails', async () => {
    const onDraft = openChat({ get: vi.fn().mockResolvedValue({ data: { messages: [], hasOlder: false, talk: 'open' } }), post: vi.fn().mockRejectedValue(new Error('offline')) }, vi.fn(), 'I am late')
    await userEvent.click(await screen.findByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
    expect(onDraft).not.toHaveBeenCalled()
  })
})

it('has every app text in all three languages', () => {
  for (const [key, texts] of Object.entries(APP)) {
    expect(texts, key).toHaveLength(3)
    expect(texts.every((text) => text.trim()), key).toBe(true)
  }
})
