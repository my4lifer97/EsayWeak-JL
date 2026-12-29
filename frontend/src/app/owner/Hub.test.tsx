import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { customerApi } from '../../lib/customerApi'
import { useAuth } from '../../lib/auth'
import Hub from './Hub'

vi.mock('../../lib/auth', () => ({ useAuth: vi.fn() }))
vi.mock('../../lib/api', () => ({ api: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() } }))
vi.mock('../../lib/customerApi', () => ({ customerApi: { get: vi.fn() } }))

const settings = { name: 'Happy Paws', description: 'Dogs and cats', logo: '/logo.png', city: 'Haifa', addressLine: null, mapUrl: null, instagram: null, publicWhatsApp: null, latitude: null, longitude: null, phone: '050' }
const post = { id: 'p1', isVideo: false, url: '/a.jpg', coverUrl: null, caption: 'Bath day', createdAt: '2026-01-01T10:00:00Z', pinned: false }
let answers: Record<string, unknown>
const open = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Hub /></QueryClientProvider></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  vi.mocked(useAuth).mockReturnValue({ language: 'EN', user: { name: 'Happy Paws', slug: 'paws' }, updateUserName: vi.fn() } as unknown as ReturnType<typeof useAuth>)
  answers = { '/admin/settings': settings, '/admin/posts': [post], '/admin/items': [{ id: 'i', nameEn: 'Bath', isBookable: true, price: 80, durationMinutes: 30 }], '/admin/schedule': { workingHours: [{ isActive: true }], breaks: [], blockedSlots: [] } }
  vi.mocked(api.get).mockImplementation((url: string) => (url in answers ? Promise.resolve({ data: answers[url] }) : Promise.reject(new Error(url))))
  vi.mocked(api.patch).mockImplementation((url: string, body: unknown) => { if (url === '/admin/settings') answers[url] = { ...settings, ...(body as object) }; return Promise.resolve({}) })
  vi.mocked(customerApi.get).mockRejectedValue(new Error('offline'))
})

describe("the owner's page", () => {
  it('changes one thing on the spot', async () => {
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Instagram: Add' }))
    await userEvent.type(screen.getByLabelText('Instagram name'), 'happy.paws')
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
    expect(api.patch).toHaveBeenCalledWith('/admin/settings', expect.objectContaining({ instagram: 'happy.paws', description: 'Dogs and cats', publicWhatsApp: null }))
    expect(await screen.findByRole('button', { name: 'Instagram: Edit' })).toBeInTheDocument()
  })

  it('edits, pins and deletes a post', async () => {
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Photo: Bath day' }))
    const menu = () => userEvent.click(screen.getByRole('button', { name: 'Change this post' }))
    await menu()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Pin to the top' }))
    expect(api.patch).toHaveBeenLastCalledWith('/admin/posts/p1', { pinned: true })
    await menu()
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit the text' }))
    await userEvent.type(screen.getByRole('textbox'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
    expect(api.patch).toHaveBeenLastCalledWith('/admin/posts/p1', { caption: 'Bath day!' })
    await menu()
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(api.delete).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(api.delete).toHaveBeenCalledWith('/admin/posts/p1')
  })

  it('shows the next missing step, and nothing once the page is ready', async () => {
    answers['/admin/posts'] = []
    const { unmount } = open()
    expect(await screen.findByText('Share your first photo or video')).toBeInTheDocument()
    expect(screen.getByText('5 of 6')).toBeInTheDocument()
    unmount()
    answers['/admin/posts'] = [post]
    open()
    await screen.findByRole('button', { name: 'Photo: Bath day' })
    expect(screen.queryByText('Finish your page')).not.toBeInTheDocument()
  })
})
