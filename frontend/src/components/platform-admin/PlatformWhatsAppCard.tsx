import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { platformAdminApi } from '../../lib/platformAdminApi'
import { apiError } from '../../lib/apiError'
import { useConfirmDialog } from '../ConfirmDialog'

type LinkStatus = { state: 'qr' | 'connecting' | 'connected' | 'disconnected' | 'closing'; qr: string | null; phoneNumber: string | null }

// The platform's own WhatsApp number (backend PlatformWhatsApp): it sends customer login codes
// when the customer didn't sign in from a business page, or that business's bot couldn't send.
export default function PlatformWhatsAppCard() {
  const queryClient = useQueryClient()
  const [linking, setLinking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const qrShown = useRef(false)
  const [ask, confirmDialog] = useConfirmDialog('EN')

  const { data: status, isError } = useQuery<LinkStatus>({
    queryKey: ['platform-whatsapp-status'],
    queryFn: () => platformAdminApi.get('/platform-admin/platform-whatsapp/status').then((r) => r.data),
    refetchInterval: linking ? 2000 : false,
    retry: false,
  })

  useEffect(() => {
    if (!linking) return
    if (status?.state === 'qr') qrShown.current = true
    if (status?.state === 'connected') setLinking(false)
    else if (status?.state === 'disconnected' && qrShown.current) {
      setLinking(false)
      setError('The QR code expired before it was scanned. Click Link for a new one.')
    }
  }, [linking, status?.state])

  async function startLink() {
    setError(''); setBusy(true); qrShown.current = false
    try {
      await platformAdminApi.post('/platform-admin/platform-whatsapp/link')
      setLinking(true)
      queryClient.invalidateQueries({ queryKey: ['platform-whatsapp-status'] })
    } catch (err) {
      setError(apiError(err) ?? 'Could not start linking')
    } finally { setBusy(false) }
  }

  async function unlink() {
    if (!(await ask('Unlink the platform WhatsApp number? Customers signing in from the main website stop getting login codes until it is linked again.', { yesLabel: 'Unlink' }))) return
    setError(''); setBusy(true)
    try {
      await platformAdminApi.delete('/platform-admin/platform-whatsapp/link')
      setLinking(false)
      queryClient.invalidateQueries({ queryKey: ['platform-whatsapp-status'] })
    } catch (err) {
      setError(apiError(err) ?? 'Could not unlink')
    } finally { setBusy(false) }
  }

  const connected = status?.state === 'connected'

  return (
    <section className="bg-surface border border-line rounded-2xl p-5 mb-6">
      {confirmDialog}
      <h2 className="font-semibold mb-1">Platform WhatsApp number</h2>
      <p className="text-muted text-sm mb-3">
        Sends customer login codes when the customer signs in from the main website instead of a
        business page. Scan with the platform phone: WhatsApp → Linked Devices → Link a Device.
      </p>
      {error && <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-4 py-3 mb-3">{error}</div>}
      {isError && !linking ? (
        <p className="text-red-600 text-sm">The WhatsApp service is unreachable right now.</p>
      ) : connected ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-ink font-mono"><bdi dir="ltr">Connected as {status.phoneNumber ?? '?'}</bdi></span>
          <button onClick={unlink} disabled={busy}
            className="bg-red-100 hover:bg-red-200 dark:bg-red-900/40 dark:hover:bg-red-900/60 disabled:opacity-50 text-red-700 dark:text-red-400 font-semibold text-sm px-4 py-2.5 rounded-lg transition-colors">
            {busy ? 'Unlinking...' : 'Unlink'}
          </button>
        </div>
      ) : linking && status?.state === 'qr' && status.qr ? (
        <div className="text-center">
          <img src={status.qr} alt="WhatsApp link QR code" width={220} height={220} className="mx-auto mb-3 rounded-lg bg-white p-2" />
          <p className="text-muted text-sm">Waiting for the phone to scan this code...</p>
        </div>
      ) : linking ? (
        <p className="text-muted text-sm">Connecting...</p>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="text-muted text-sm">Not linked: website logins can't get a code.</span>
          <button onClick={startLink} disabled={busy}
            className="bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-semibold text-sm px-4 py-2.5 rounded-lg transition-colors">
            {busy ? 'Starting...' : 'Link'}
          </button>
        </div>
      )}
    </section>
  )
}
