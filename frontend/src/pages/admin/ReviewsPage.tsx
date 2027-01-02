import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { dateLocale } from '../../lib/dateLocale'
import { api } from '../../lib/api'
import { apiError } from '../../lib/apiError'
import { useAuth } from '../../lib/auth'
import { t } from '../../lib/i18n'
import StarRating from '../../components/customer/StarRating'
import { useConfirmDialog } from '../../components/ConfirmDialog'

type AdminReview = {
  id: string; rating: number; comment: string | null; reviewerName: string; itemName: string | null; itemNameAr: string | null; itemNameHe: string | null
  createdAt: string; updatedAt: string; isHidden: boolean
  ownerReply: string | null; ownerRepliedAt: string | null
}

// The phone app gives its own `empty` view.
export default function ReviewsPage({ empty }: { empty?: ReactNode }) {
  const queryClient = useQueryClient()
  const { language: lang } = useAuth()
  const [replyingId, setReplyingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, confirmDialog] = useConfirmDialog(lang)

  const { data: reviews = [], isLoading } = useQuery<AdminReview[]>({
    queryKey: ['admin-reviews'],
    queryFn: () => api.get('/admin/reviews').then((r) => r.data),
  })

  function startReply(r: AdminReview) {
    setReplyingId(r.id)
    setDraft(r.ownerReply ?? '')
    setError('')
  }

  async function saveReply(id: string) {
    if (!draft.trim()) return
    setBusy(true); setError('')
    try {
      await api.post(`/admin/reviews/${id}/reply`, { reply: draft.trim() })
      setReplyingId(null)
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] })
    } catch (err) { setError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }

  async function deleteReply(id: string) {
    if (!(await ask(t(lang, 'confirmDeleteReply'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo') }))) return
    setBusy(true); setError('')
    try {
      await api.delete(`/admin/reviews/${id}/reply`)
      setReplyingId(null)
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] })
    } catch (err) { setError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }

  return (
    <div>
      {confirmDialog}
      <h1 className="text-2xl font-bold text-ink mb-6">{t(lang, 'reviews')}</h1>

      {isLoading ? (
        <div className="text-muted py-12 text-center">{t(lang, 'loading')}</div>
      ) : reviews.length === 0 ? empty ?? (
        <div className="text-muted py-12 text-center">{t(lang, 'noReviews')}</div>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <div key={r.id} className={`bg-surface border rounded-2xl p-4 ${r.isHidden ? 'border-line opacity-60' : 'border-line'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-ink text-sm font-medium min-w-0 wrap-anywhere">{r.reviewerName}</span>
                  {r.isHidden && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-cream text-muted border border-line">
                      {t(lang, 'reviewHidden')}
                    </span>
                  )}
                </div>
                <span className="text-muted text-xs">{format(parseISO(r.createdAt), 'MMM d, yyyy', { locale: dateLocale(lang) })}</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <StarRating value={r.rating} size="sm" lang={lang} />
                {r.itemName && <span className="text-muted text-xs min-w-0 wrap-anywhere">· {(lang === 'AR' ? r.itemNameAr : lang === 'HE' ? r.itemNameHe : null) || r.itemName}</span>}
              </div>
              {/* Long unbroken text (a URL) wraps instead of widening the page on a phone (QA run 11 PUB-60). */}
              {r.comment && <p className="text-ink text-sm mt-2 wrap-anywhere">{r.comment}</p>}

              {r.ownerReply && replyingId !== r.id && (
                <div className="mt-3 border-s-2 border-line ps-3">
                  <div className="text-xs text-muted">{t(lang, 'ownerReply')}</div>
                  <p className="text-muted text-sm mt-0.5 wrap-anywhere">{r.ownerReply}</p>
                </div>
              )}

              {replyingId === r.id ? (
                <div className="mt-3 space-y-2">
                  <textarea
                    value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={1000}
                    placeholder={t(lang, 'replyPlaceholder')}
                    className="w-full bg-cream border border-line rounded-xl px-3 py-2 text-ink text-sm placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral"
                  />
                  {error && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{error}</p>}
                  <div className="flex gap-2">
                    <button onClick={() => saveReply(r.id)} disabled={busy}
                      className="bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral text-sm font-semibold py-1.5 px-4 rounded-xl transition-colors">
                      {t(lang, 'saveReply')}
                    </button>
                    {r.ownerReply && (
                      <button onClick={() => deleteReply(r.id)} disabled={busy}
                        className="border border-red-200 text-red-600 hover:bg-red-50 text-sm font-medium py-1.5 px-3 rounded-xl transition-colors disabled:opacity-50">
                        {t(lang, 'deleteReply')}
                      </button>
                    )}
                    <button onClick={() => setReplyingId(null)} disabled={busy}
                      className="border border-line text-ink hover:bg-cream text-sm font-medium py-1.5 px-3 rounded-xl transition-colors disabled:opacity-50">
                      {t(lang, 'back')}
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => startReply(r)}
                  className="mt-3 border border-line text-ink hover:bg-cream text-sm font-medium py-1.5 px-3 rounded-xl transition-colors">
                  {r.ownerReply ? t(lang, 'editReply') : t(lang, 'replyToReview')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
