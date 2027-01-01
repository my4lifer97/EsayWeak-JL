import { useState } from 'react'
import { useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { ar, he, enUS } from 'date-fns/locale'
import { customerApi } from '../../lib/customerApi'
import { t } from '../../lib/i18n'
import { apiError } from '../../lib/apiError'
import StarRating from './StarRating'
import InlineConfirm from './InlineConfirm'

type PublicReview = {
  id: string; rating: number; comment: string | null; reviewerName: string
  createdAt: string; ownerReply: string | null; ownerRepliedAt: string | null
}
type OwnReview = {
  id: string; rating: number; comment: string | null
  ownerReply: string | null; ownerRepliedAt: string | null
}
type Eligibility = { canReview: boolean; alreadyReviewed: boolean; review: OwnReview | null }
type ReviewPage = {
  rating: { count: number; average: number }
  reviews: { items: PublicReview[]; page: number; pageSize: number; total: number; hasMore: boolean }
}

const PAGE_SIZE = 10

export default function BusinessReviews({
  slug, lang, isAuthenticated, openForm,
}: {
  slug: string; lang: string; isAuthenticated: boolean; openForm?: boolean
}) {
  const queryClient = useQueryClient()
  const locale = lang === 'AR' ? ar : lang === 'HE' ? he : enUS

  const list = useInfiniteQuery({
    queryKey: ['business-reviews', slug],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      customerApi.get(`/businesses/${slug}/reviews?page=${pageParam}&pageSize=${PAGE_SIZE}`).then((r) => r.data as ReviewPage),
    getNextPageParam: (last) => (last.reviews.hasMore ? last.reviews.page + 1 : undefined),
  })

  const { data: eligibility } = useQuery<Eligibility>({
    queryKey: ['review-eligibility', slug],
    queryFn: () => customerApi.get(`/reviews/eligibility?businessSlug=${slug}`).then((r) => r.data),
    enabled: isAuthenticated,
  })

  const [editing, setEditing] = useState(false)
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const pages = list.data?.pages ?? []
  const agg = pages[0]?.rating ?? { count: 0, average: 0 }
  const items = pages.flatMap((p) => p.reviews.items)
  const own = eligibility?.review ?? null
  // Back closes it for good, also when the page opened at #reviews (QA run 7: it stayed open).
  const [dismissed, setDismissed] = useState(false)
  const formOpen = editing || (openForm && !dismissed && !own && eligibility?.canReview)

  function startEdit() {
    setRating(own?.rating ?? 0)
    setComment(own?.comment ?? '')
    setError('')
    setEditing(true)
  }
  function startCreate() {
    setRating(0)
    setComment('')
    setError('')
    setEditing(true)
  }

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ['business-reviews', slug] })
    queryClient.invalidateQueries({ queryKey: ['review-eligibility', slug] })
    queryClient.invalidateQueries({ queryKey: ['business', slug] })
  }

  async function submit() {
    if (rating < 1) { setError(t(lang, 'chooseRating')); return }
    setBusy(true); setError('')
    try {
      if (own) await customerApi.patch(`/reviews/${own.id}`, { rating, comment: comment.trim() || null })
      else await customerApi.post('/reviews', { businessSlug: slug, rating, comment: comment.trim() || null })
      setEditing(false)
      refresh()
    } catch (err: unknown) {
      setError(apiError(err) ?? t(lang, 'reviewSubmitError'))
    } finally { setBusy(false) }
  }

  // Asked on the page (InlineConfirm), not with window.confirm() -- WhatsApp's in-app browser
  // silently blocks native dialogs, which made Delete do nothing there.
  async function remove() {
    if (!own) return
    setBusy(true); setDeleteError('')
    try {
      await customerApi.delete(`/reviews/${own.id}`)
      setEditing(false)
      setConfirmingDelete(false)
      refresh()
    } catch (err) {
      setDeleteError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? t(lang, 'somethingWentWrong'))
    } finally { setBusy(false) }
  }

  return (
    <div className="mt-8">
      <div className="flex items-center gap-3 mb-3">
        <h2 className="text-lg font-bold text-ink">{t(lang, 'reviews')}</h2>
        {agg.count > 0 && (
          <span className="flex items-center gap-1.5 text-sm text-muted">
            <StarRating value={agg.average} size="sm" lang={lang} />
            {agg.average.toFixed(1)} · {agg.count} {t(lang, agg.count === 1 ? 'reviewsCountSuffixSingular' : 'reviewsCountSuffix')}
          </span>
        )}
      </div>

      {isAuthenticated && !own && eligibility?.canReview && !formOpen && (
        <button onClick={startCreate}
          className="w-full bg-coral hover:bg-coral-dark text-on-coral font-semibold py-3 rounded-2xl transition-colors mb-4">
          {t(lang, 'leaveReview')}
        </button>
      )}
      {isAuthenticated && !own && eligibility && !eligibility.canReview && (
        <p className="text-muted text-sm mb-4">{t(lang, 'reviewNeedsCompletedVisit')}</p>
      )}

      {/* The customer's own review (edit/delete) */}
      {own && !editing && (
        <div className="bg-surface border border-coral/30 rounded-2xl p-4 mb-4">
          <div className="text-xs text-muted mb-1">{t(lang, 'yourReview')}</div>
          <StarRating value={own.rating} size="sm" lang={lang} />
          {own.comment && <p className="text-ink text-sm mt-2 wrap-anywhere">{own.comment}</p>}
          {own.ownerReply && (
            <div className="mt-3 border-s-2 border-line ps-3">
              <div className="text-xs text-muted">{t(lang, 'ownerReply')}</div>
              <p className="text-muted text-sm mt-0.5 wrap-anywhere">{own.ownerReply}</p>
            </div>
          )}
          <div className="flex gap-2 mt-3">
            <button onClick={startEdit} disabled={busy}
              className="border border-line text-ink hover:bg-cream text-sm font-medium py-1.5 px-3 rounded-xl transition-colors disabled:opacity-50">
              {t(lang, 'editReview')}
            </button>
            <button onClick={() => { setConfirmingDelete(true); setDeleteError('') }} disabled={busy}
              className="border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-800/50 dark:text-red-400 dark:hover:bg-red-950/40 text-sm font-medium py-1.5 px-3 rounded-xl transition-colors disabled:opacity-50">
              {t(lang, 'deleteReview')}
            </button>
          </div>
          {confirmingDelete && (
            <div className="mt-3">
              <InlineConfirm lang={lang} question={t(lang, 'reviewDeleteConfirm')} busy={busy}
                yesLabel={t(lang, 'confirmDeleteYes')}
                onYes={remove} onNo={() => setConfirmingDelete(false)} />
            </div>
          )}
          {deleteError && <p className="mt-2 text-red-600 dark:text-red-400 text-xs">{deleteError}</p>}
        </div>
      )}

      {formOpen && (
        <div className="bg-surface border border-line rounded-2xl p-4 mb-4 space-y-3">
          <div>
            <div className="text-sm text-muted mb-1">{t(lang, 'yourRating')}</div>
            <StarRating value={rating} onChange={setRating} size="lg" lang={lang} />
          </div>
          <textarea
            value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={1000}
            placeholder={t(lang, 'reviewCommentPlaceholder')}
            className="w-full bg-cream border border-line rounded-xl px-3 py-2 text-ink text-sm placeholder-muted focus:outline-none focus:ring-2 focus:ring-coral"
          />
          {error && <p className="text-red-600 dark:text-red-400 text-xs">{error}</p>}
          <div className="flex gap-2">
            <button onClick={submit} disabled={busy}
              className="flex-1 bg-coral hover:bg-coral-dark disabled:opacity-50 text-on-coral text-sm font-semibold py-2 rounded-xl transition-colors">
              {own ? t(lang, 'saveReview') : t(lang, 'submitReview')}
            </button>
            <button onClick={() => { setEditing(false); setDismissed(true) }} disabled={busy}
              className="border border-line text-muted hover:bg-cream text-sm font-medium py-2 px-4 rounded-xl transition-colors disabled:opacity-50">
              {t(lang, 'back')}
            </button>
          </div>
        </div>
      )}

      {/* Public list */}
      {items.length === 0 ? (
        <p className="text-muted text-sm">{t(lang, 'noReviews')}</p>
      ) : (
        <div className="space-y-3">
          {items.map((r) => (
            <div key={r.id} className="bg-surface border border-line rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink text-sm font-medium min-w-0 wrap-anywhere">{r.reviewerName}</span>
                <span className="text-muted text-xs">{format(parseISO(r.createdAt), 'MMM d, yyyy', { locale })}</span>
              </div>
              <div className="mt-1"><StarRating value={r.rating} size="sm" lang={lang} /></div>
              {r.comment && <p className="text-ink text-sm mt-2 wrap-anywhere">{r.comment}</p>}
              {r.ownerReply && (
                <div className="mt-3 border-s-2 border-line ps-3">
                  <div className="text-xs text-muted">{t(lang, 'ownerReply')}</div>
                  <p className="text-muted text-sm mt-0.5 wrap-anywhere">{r.ownerReply}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {list.hasNextPage && (
        <button onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}
          className="w-full mt-3 border border-line text-ink hover:bg-surface text-sm font-medium py-2 rounded-xl transition-colors disabled:opacity-50">
          {t(lang, 'loadMore')}
        </button>
      )}
    </div>
  )
}
