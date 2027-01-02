import { useEffect, useRef, useState } from 'react'
import { platformAdminApi } from '../../lib/platformAdminApi'
import { useConfirmDialog } from '../ConfirmDialog'
import { BRAND_NAME } from '../../lib/brand'

type Props = {
  businessId: string
  businessName: string
  businessEmail: string
  username: string | null
  initialPassword?: string | null
  onClose: () => void
}

const TEMPLATE_STORAGE_KEY = 'ownerEmailTemplate'
const DEFAULT_TEMPLATE = `Hi,

Here's your ${BRAND_NAME} account information for {{businessName}}:

{{fields}}

Thanks,
${BRAND_NAME}`

function loadTemplate(): string {
  try {
    return localStorage.getItem(TEMPLATE_STORAGE_KEY) || DEFAULT_TEMPLATE
  } catch {
    return DEFAULT_TEMPLATE
  }
}

function buildFields(username: string | null, includeUsername: boolean, password: string | null, includePassword: boolean, whatsAppLink: string | null, includeWhatsAppLink: boolean) {
  const lines: string[] = []
  if (includeUsername && username) lines.push(`Username: ${username}`)
  if (includePassword && password) lines.push(`Password: ${password}`)
  if (includeWhatsAppLink && whatsAppLink) lines.push(`Connect your WhatsApp (open on your phone and scan): ${whatsAppLink}`)
  // The platform admin panel is served from the same frontend as the owner dashboard.
  if ((includeUsername && username) || (includePassword && password)) lines.push(`Sign in at: ${window.location.origin}/admin/login`)
  return lines.length ? lines.join('\n') : '(nothing selected yet)'
}

function applyTemplate(template: string, businessName: string, fields: string) {
  return template.split('{{businessName}}').join(businessName).split('{{fields}}').join(fields)
}

// Lets the admin pick exactly which pieces of an owner's account info to send -- username,
// (freshly generated) password, WhatsApp link, any combination -- preview the exact email text,
// and then choose to send it (via the admin's own Gmail, see IOwnerEmailSender), copy it to send
// by hand, or just read it off screen during a phone call. Reused from both the request-approval
// flow (pre-filled with a fresh username+temp password) and the business detail page (general
// "email the owner" utility, e.g. a password reset or a WhatsApp link on its own).
//
// The surrounding wording (greeting, sign-off) is admin-editable and persisted in localStorage
// (per browser, not synced -- there's only one admin account today, so this is simpler than a
// backend-stored setting) as a template with {{businessName}}/{{fields}} placeholders; the
// per-checkbox field lines are always composed automatically so the preview never silently drops
// a selected item just because the saved template forgot the placeholder.
export default function OwnerEmailComposer({ businessId, businessName, businessEmail, username, initialPassword, onClose }: Props) {
  const [includeUsername, setIncludeUsername] = useState(!!username)
  const [includePassword, setIncludePassword] = useState(!!initialPassword)
  const [includeWhatsAppLink, setIncludeWhatsAppLink] = useState(false)
  const [password, setPassword] = useState(initialPassword ?? null)
  // A password passed in (request approval) is already the account's real one. A generated one is
  // only a proposal until this email is sent, or the admin clicks "Set password now" -- so closing
  // the composer or a failed send never locks the owner out.
  const [passwordApplied, setPasswordApplied] = useState(!!initialPassword)
  const [applyingPassword, setApplyingPassword] = useState(false)
  const [whatsAppLink, setWhatsAppLink] = useState<string | null>(null)
  const [generatingPassword, setGeneratingPassword] = useState(false)
  const [generatingLink, setGeneratingLink] = useState(false)
  const [genError, setGenError] = useState('')

  const [template, setTemplate] = useState(loadTemplate)
  const [editingTemplate, setEditingTemplate] = useState(false)
  const [templateDraft, setTemplateDraft] = useState('')

  const defaultSubject = `Your ${BRAND_NAME} account — ${businessName}`
  const [subject, setSubject] = useState(defaultSubject)
  const initialFields = buildFields(username, !!username, password, !!initialPassword, null, false)
  const [body, setBody] = useState(() => applyTemplate(template, businessName, initialFields))
  // Typed in by hand since the body was last built from the template.
  const [bodyEdited, setBodyEdited] = useState(false)
  // The field lines last put into the body, so a checkbox change can swap just those lines.
  const fieldsInBody = useRef(initialFields)
  const [fieldsOutOfSync, setFieldsOutOfSync] = useState(false)

  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [sent, setSent] = useState(false)
  const [copied, setCopied] = useState(false)
  // Sent or copied at least once.
  const [delivered, setDelivered] = useState(false)
  // The active password was in text that was sent or copied. The server keeps only a hash, so one
  // that never was is gone for good once this closes. Copying with Password unticked, or a template
  // without {{fields}}, used to count as delivered too (QA run 4).
  const [passwordDelivered, setPasswordDelivered] = useState(false)
  const [ask, confirmDialog] = useConfirmDialog('EN')

  // Esc while editing the default template used to close the whole composer and lose the draft.
  async function closeTemplateEditor() {
    if (templateDraft !== template
      && !(await ask('Discard your changes to the default template?', { yesLabel: 'Discard', noLabel: 'Keep editing' }))) return false
    setEditingTemplate(false)
    return true
  }

  async function requestClose() {
    if (editingTemplate && !(await closeTemplateEditor())) return
    if (password && passwordApplied && !passwordDelivered) {
      if (!(await ask("The owner's new password isn't in anything you sent or copied. Once this closes, it can't be shown again. Close anyway?",
        { yesLabel: 'Close anyway', noLabel: 'Keep open' }))) return
    } else if ((bodyEdited || subject !== defaultSubject) && !delivered) {
      if (!(await ask('Discard the changes you made to this email?', { yesLabel: 'Discard', noLabel: 'Keep editing' }))) return
    }
    onClose()
  }

  // A latest-value ref, so the Escape listener below doesn't need re-adding on every keystroke.
  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose
  const closeTemplateEditorRef = useRef(closeTemplateEditor)
  closeTemplateEditorRef.current = closeTemplateEditor
  const editingTemplateRef = useRef(editingTemplate)
  editingTemplateRef.current = editingTemplate
  useEffect(() => {
    // ConfirmDialog catches Escape first (capture phase) while it's open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (editingTemplateRef.current) closeTemplateEditorRef.current()
      else requestCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Only a click that starts and ends on the backdrop closes, not a text selection dragged out of the dialog.
  const pressStartedOnBackdrop = useRef(false)

  // A checkbox or generated value changes only the field lines. An untouched body is rebuilt from
  // the template; an edited one keeps the admin's text and has just the old field lines swapped.
  // If those lines were edited too, the body is left alone and a notice offers a rebuild.
  useEffect(() => {
    const fields = buildFields(username, includeUsername, password, includePassword, whatsAppLink, includeWhatsAppLink)
    if (fields === fieldsInBody.current) return
    if (!bodyEdited) {
      setBody(applyTemplate(template, businessName, fields))
    } else if (body.includes(fieldsInBody.current)) {
      setBody(body.replace(fieldsInBody.current, () => fields))
    } else {
      setFieldsOutOfSync(true)
      return
    }
    fieldsInBody.current = fields
    setFieldsOutOfSync(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeUsername, includePassword, includeWhatsAppLink, password, whatsAppLink])

  function rebuildBody(fromTemplate = template) {
    const fields = buildFields(username, includeUsername, password, includePassword, whatsAppLink, includeWhatsAppLink)
    setBody(applyTemplate(fromTemplate, businessName, fields))
    fieldsInBody.current = fields
    setBodyEdited(false)
    setFieldsOutOfSync(false)
  }

  function startEditingTemplate() {
    setTemplateDraft(template)
    setEditingTemplate(true)
  }

  function saveTemplate() {
    setTemplate(templateDraft)
    rebuildBody(templateDraft)
    try {
      localStorage.setItem(TEMPLATE_STORAGE_KEY, templateDraft)
    } catch { /* private-mode/blocked storage -- template still applies for this session */ }
    setEditingTemplate(false)
  }

  function resetTemplateToOriginal() {
    setTemplateDraft(DEFAULT_TEMPLATE)
  }

  async function generatePassword() {
    setGenError(''); setGeneratingPassword(true)
    try {
      const { data } = await platformAdminApi.post(`/platform-admin/businesses/${businessId}/generate-temp-password`)
      setPassword(data.tempPassword)
      setPasswordApplied(false)
      setIncludePassword(true)
    } catch {
      setGenError('Could not generate a password')
    } finally {
      setGeneratingPassword(false)
    }
  }

  // True once the password is the owner's real one.
  async function applyPasswordNow(question = "Change the owner's password now? Their current password stops working and they're signed out everywhere.",
    yesLabel = 'Set password'): Promise<boolean> {
    if (!password) return false
    if (!(await ask(question, { yesLabel }))) return false
    setGenError(''); setApplyingPassword(true)
    try {
      await platformAdminApi.post(`/platform-admin/businesses/${businessId}/reset-password`, { temporary: true, newPassword: password, silent: true })
      setPasswordApplied(true)
      return true
    } catch {
      setGenError('Could not set the password')
      return false
    } finally {
      setApplyingPassword(false)
    }
  }

  async function generateWhatsAppLink() {
    setGenError(''); setGeneratingLink(true)
    try {
      const { data } = await platformAdminApi.post(`/platform-admin/businesses/${businessId}/whatsapp/link-token`)
      setWhatsAppLink(data.url)
      setIncludeWhatsAppLink(true)
    } catch {
      setGenError('Could not generate a WhatsApp link')
    } finally {
      setGeneratingLink(false)
    }
  }

  async function send() {
    setSendError(''); setSending(true)
    try {
      // The server applies the password only after the email actually goes out.
      const newTempPassword = password && !passwordApplied && includePassword ? password : undefined
      await platformAdminApi.post(`/platform-admin/businesses/${businessId}/email`, { subject, body, newTempPassword })
      if (newTempPassword) setPasswordApplied(true)
      setSent(true)
      setDelivered(true)
      if (password && body.includes(password)) setPasswordDelivered(true)
    } catch (err: unknown) {
      const resp = (err as { response?: { data?: { error?: string } } })?.response
      setSendError(resp?.data?.error ?? 'Could not send the email')
    } finally {
      setSending(false)
    }
  }

  async function copyToClipboard() {
    const text = `Subject: ${subject}\n\n${body}`
    const hasPassword = !!password && text.includes(password)
    // Send refuses a new password the body doesn't show; copying used to set it anyway (QA run 4).
    if (password && includePassword && !passwordApplied && !hasPassword) {
      setGenError("The password isn't in the email text. Put the account details back in the body (Reset body to the template, or {{fields}} in the template) before copying.")
      return
    }
    // A generated password only becomes real on Send or "Set password now". Copied before that,
    // the owner got a password that didn't work (QA run 3), so copying sets it first.
    if (password && includePassword && !passwordApplied
      && !(await applyPasswordNow("The temporary password in this email isn't active yet. Set it as the owner's password now and copy? Their current password stops working and they're signed out everywhere.",
        'Set password and copy'))) return
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // After the dialog and the reset call the browser may no longer count this as a click.
      setGenError(password && includePassword
        ? "Couldn't copy. The password is set now: click Copy to Clipboard again or copy the text below by hand."
        : "Couldn't copy. Click Copy to Clipboard again or copy the text below by hand.")
      return
    }
    setCopied(true)
    setDelivered(true)
    if (hasPassword) setPasswordDelivered(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-start justify-center p-4 overflow-y-auto z-50"
      onMouseDown={(e) => { pressStartedOnBackdrop.current = e.target === e.currentTarget }}
      onClick={(e) => { if (pressStartedOnBackdrop.current && e.target === e.currentTarget) requestClose() }}>
      <div className="bg-surface border border-line rounded-2xl p-6 w-full max-w-xl my-8">
        <div className="flex items-start justify-between mb-1">
          <h2 className="text-lg font-bold">Email the owner</h2>
          <button onClick={requestClose} aria-label="Close" className="text-muted hover:text-ink text-2xl leading-none -mt-1">✕</button>
        </div>
        <p className="text-muted text-sm mb-4">{businessEmail}</p>

        {genError && <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-3 py-2 mb-3">{genError}</div>}

        <div className="space-y-2 mb-4">
          {username && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={includeUsername} onChange={(e) => setIncludeUsername(e.target.checked)} />
              Username <code className="text-muted">{username}</code>
            </label>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includePassword} disabled={!password} onChange={(e) => setIncludePassword(e.target.checked)} />
            {password ? <>Password <code className="text-muted">{password}</code></> : 'Password'}
            {!password && (
              <button type="button" onClick={generatePassword} disabled={generatingPassword}
                className="text-coral-dark hover:underline text-xs disabled:opacity-50">
                {generatingPassword ? 'Generating…' : 'Generate new temporary password'}
              </button>
            )}
          </label>
          {password && !passwordApplied && (
            <div className="ms-6 text-xs text-muted">
              Not active yet — it becomes the owner's password when you click Send Email.
              Copying it or reading it out instead?{' '}
              <button type="button" onClick={() => applyPasswordNow()} disabled={applyingPassword}
                className="text-coral-dark hover:underline disabled:opacity-50">
                {applyingPassword ? 'Setting…' : 'Set password now'}
              </button>
            </div>
          )}
          {password && passwordApplied && !initialPassword && (
            <div className="ms-6 text-xs text-green-700 dark:text-green-400">Active — this is now the owner's password.</div>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includeWhatsAppLink} disabled={!whatsAppLink} onChange={(e) => setIncludeWhatsAppLink(e.target.checked)} />
            {whatsAppLink ? <>WhatsApp connection link <code className="text-muted text-xs">{whatsAppLink}</code></> : 'WhatsApp connection link'}
            {!whatsAppLink && (
              <button type="button" onClick={generateWhatsAppLink} disabled={generatingLink}
                className="text-coral-dark hover:underline text-xs disabled:opacity-50">
                {generatingLink ? 'Generating…' : 'Generate link'}
              </button>
            )}
          </label>
        </div>

        {editingTemplate ? (
          <div className="space-y-2 mb-4 border border-line rounded-lg p-3 bg-cream">
            <label className="block text-xs text-muted">
              Default template — use <code>{'{{businessName}}'}</code> and <code>{'{{fields}}'}</code> as placeholders; {'{{fields}}'} is always replaced with whatever's checked above.
            </label>
            <textarea value={templateDraft} onChange={(e) => setTemplateDraft(e.target.value)} rows={7}
              className="w-full bg-surface border border-line rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-coral resize-y" />
            <div className="flex gap-2">
              <button type="button" onClick={saveTemplate}
                className="bg-coral hover:bg-coral-dark text-on-coral font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors">
                Save as default
              </button>
              <button type="button" onClick={() => setEditingTemplate(false)}
                className="border border-line text-ink hover:bg-surface font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors">
                Cancel
              </button>
              <button type="button" onClick={resetTemplateToOriginal}
                className="text-muted hover:text-ink text-xs ms-auto">
                Reset to original
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2 mb-4">
            <div className="flex items-center justify-between">
              <label className="block text-xs text-muted">Subject</label>
              <button type="button" onClick={startEditingTemplate} className="text-coral-dark hover:underline text-xs">
                Edit default template
              </button>
            </div>
            <input value={subject} onChange={(e) => setSubject(e.target.value)}
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-coral" />
            <label className="block text-xs text-muted">Body (editable — this is exactly what will be sent)</label>
            <textarea value={body} onChange={(e) => { setBody(e.target.value); setBodyEdited(true) }} rows={8}
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-coral resize-y" />
            {fieldsOutOfSync && (
              <p className="text-xs text-yellow-700 dark:text-yellow-400">
                You edited the account details in the body, so the checkboxes above didn't change it.{' '}
                <button type="button" onClick={() => rebuildBody()} className="text-coral-dark hover:underline">
                  Rebuild the body
                </button>{' '}(drops your edits)
              </p>
            )}
            {bodyEdited && !fieldsOutOfSync && (
              <button type="button" onClick={() => rebuildBody()} className="text-muted hover:text-ink text-xs">
                Reset body to the template
              </button>
            )}
          </div>
        )}

        {sendError && <div className="bg-red-50 border border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800/50 dark:text-red-400 text-sm rounded-lg px-3 py-2 mb-3">{sendError}</div>}
        {sent && <div className="bg-green-50 border border-green-200 text-green-700 dark:bg-green-950/40 dark:border-green-800/50 dark:text-green-400 text-sm rounded-lg px-3 py-2 mb-3">Sent ✓</div>}

        <div className="flex gap-2">
          <button onClick={send} disabled={sending || editingTemplate}
            className="flex-1 bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral font-semibold text-sm py-2.5 rounded-lg transition-colors">
            {sending ? 'Sending…' : 'Send Email'}
          </button>
          <button onClick={copyToClipboard} disabled={editingTemplate}
            className="flex-1 border border-line text-ink hover:bg-cream disabled:opacity-50 font-semibold text-sm py-2.5 rounded-lg transition-colors">
            {copied ? 'Copied!' : 'Copy to Clipboard'}
          </button>
        </div>
        <p className="text-muted text-xs mt-2">
          Or just read the text above during a phone call — nothing here is sent until you click Send.
        </p>
      </div>
      {confirmDialog}
    </div>
  )
}
