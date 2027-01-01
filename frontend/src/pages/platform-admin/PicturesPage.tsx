import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { platformAdminApi } from '../../lib/platformAdminApi'
import { apiError } from '../../lib/apiError'
import { imageTooLarge } from '../../lib/imageFile'
import { mediaUrl } from '../../lib/media'
import { useConfirmDialog } from '../../components/ConfirmDialog'
import ThemeToggle from '../../components/ThemeToggle'

type Picture = { id: string; url: string }
const KEY = ['platform-admin-ready-pictures']

// Pictures every business can choose for its services in the app, beside the ones drawn in the app itself.
export default function PlatformAdminPicturesPage() {
  const queryClient = useQueryClient()
  const [ask, confirmDialog] = useConfirmDialog('EN')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { data: pictures, isError } = useQuery<Picture[]>({ queryKey: KEY, queryFn: () => platformAdminApi.get('/platform-admin/ready-pictures').then((r) => r.data) })

  async function add(files: File[]) {
    setBusy(true); setError('')
    const failed: string[] = []
    for (const file of files) {
      if (imageTooLarge(file)) { failed.push(`${file.name}: the image is over 5MB.`); continue }
      const form = new FormData()
      form.append('file', file)
      try { await platformAdminApi.post('/platform-admin/ready-pictures', form) } catch (err) { failed.push(`${file.name}: ${apiError(err) ?? 'upload failed'}`) }
    }
    setError(failed.join('\n'))
    await queryClient.invalidateQueries({ queryKey: KEY })
    setBusy(false)
  }
  async function remove(id: string) {
    if (!(await ask('Remove this picture from the gallery? Services that already use it keep it.', { yesLabel: 'Remove', noLabel: 'Keep' }))) return
    setError('')
    try { await platformAdminApi.delete(`/platform-admin/ready-pictures/${id}`) } catch (err) { setError(apiError(err) ?? 'Could not remove the picture') }
    await queryClient.invalidateQueries({ queryKey: KEY })
  }

  return (
    <div className="min-h-screen bg-cream text-ink p-6">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <Link to="/platform-admin" className="text-muted hover:text-ink text-sm inline-block">← Back</Link>
          <ThemeToggle />
        </div>
        <h1 className="text-xl font-bold mb-1">Ready pictures</h1>
        <p className="text-muted text-sm mb-4">Business owners can choose these for their services in the app, in addition to the drawn ones that come with it.</p>
        <label className={`inline-block text-sm px-4 py-2 rounded-lg bg-coral text-on-coral font-semibold focus-within:ring-2 ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
          {busy ? 'Uploading…' : 'Add pictures'}
          <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy}
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void add(files) }} />
        </label>
        {error && <p role="alert" className="text-sm text-red-600 mt-3 whitespace-pre-line wrap-anywhere">{error}</p>}
        {isError ? <p className="text-muted text-sm py-8">Could not load the pictures.</p>
          : !pictures ? <p className="text-muted text-sm py-8">Loading…</p>
          : pictures.length === 0 ? <p className="text-muted text-sm py-8">No pictures added yet.</p>
          : (
            <ul className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-3 mt-6">
              {pictures.map((p, i) => (
                <li key={p.id}>
                  <img src={mediaUrl(p.url)} alt={`Ready picture ${i + 1}`} className="w-full aspect-square object-cover rounded-xl border border-line" />
                  <button type="button" onClick={() => void remove(p.id)} aria-label={`Remove picture ${i + 1}`} className="text-muted hover:text-ink text-xs mt-1 py-1">Remove</button>
                </li>
              ))}
            </ul>
          )}
        {confirmDialog}
      </div>
    </div>
  )
}
