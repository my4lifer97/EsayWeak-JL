import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { customerApi } from '../lib/customerApi'
import { forgetPush, openTappedPush } from './push'
import { PushOffer } from './PushOffer'

const phone = vi.hoisted(() => {
  const listeners = new Map<string, (v: unknown) => void>()
  return {
    listeners,
    permission: 'granted',
    requestPermissions: vi.fn(async () => ({ receive: phone.permission })),
    register: vi.fn(async () => { queueMicrotask(() => listeners.get('registration')?.({ value: 'phone-1' })) }),
    addListener: vi.fn(async (name: string, fn: (v: unknown) => void) => { listeners.set(name, fn); return { remove: async () => { listeners.delete(name) } } }),
    createChannel: vi.fn(async () => {}),
  }
}) as { listeners: Map<string, (v: unknown) => void>; permission: string } & Record<'requestPermissions' | 'register' | 'addListener' | 'createChannel', ReturnType<typeof vi.fn>>
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: phone }))
vi.mock('../lib/native', () => ({ isNativeApp: () => true }))

const post = vi.spyOn(customerApi, 'post')
beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  vi.stubEnv('VITE_PUSH', '1')
  phone.permission = 'granted'
  post.mockResolvedValue({})
})

it('offers nothing in a build without Firebase', () => {
  vi.stubEnv('VITE_PUSH', '')
  const { container } = render(<PushOffer side="customer" lang="EN" />)
  expect(container).toBeEmptyDOMElement()
})

it('asks the phone only after "Turn on", then registers it, and forgets it on sign-out', async () => {
  const { container } = render(<PushOffer side="customer" lang="EN" />)
  expect(phone.requestPermissions).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Turn on' }))
  await waitFor(() => expect(container).toBeEmptyDOMElement())
  expect(post).toHaveBeenCalledWith('/customer/push-devices', { token: 'phone-1', language: 'EN' })

  await act(() => forgetPush('customer'))
  expect(post).toHaveBeenLastCalledWith('/customer/push-devices/remove', { token: 'phone-1' }, expect.anything())
  expect(localStorage.getItem('push:customer')).toBeNull()
})

it('stops offering after "Not now" or a refusal', async () => {
  phone.permission = 'denied'
  const { container } = render(<PushOffer side="customer" lang="EN" />)
  await userEvent.click(screen.getByRole('button', { name: 'Turn on' }))
  await waitFor(() => expect(container).toBeEmptyDOMElement())
  expect(phone.register).not.toHaveBeenCalled()
})

it('opens the tapped notification, only inside the app', async () => {
  const navigate = vi.fn()
  await openTappedPush(navigate)
  const tap = (url: unknown) => phone.listeners.get('pushNotificationActionPerformed')!({ notification: { data: { url } } })
  tap('/account/chats/joe'); tap('//evil.example'); tap('https://evil.example'); tap(undefined)
  expect(navigate.mock.calls).toEqual([['/account/chats/joe']])
})
