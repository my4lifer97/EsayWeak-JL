import { useState } from 'react'
import { View } from 'react-native'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { dateLocale } from '../lib/dateLocale'
import { t } from '../lib/i18n'
import { B, bdi, Err, H2, Icon, Input, T, useColors, useConfirmDialog, V } from '../kit/ui'

type PublicReview = { id: string; rating: number; comment: string | null; reviewerName: string; createdAt: string; ownerReply: string | null; ownerRepliedAt: string | null }
type OwnReview = { id: string; rating: number; comment: string | null; ownerReply: string | null; ownerRepliedAt: string | null }
type Eligibility = { canReview: boolean; alreadyReviewed: boolean; review: OwnReview | null }
type ReviewPage = { rating: { count: number; average: number }; reviews: { items: PublicReview[]; page: number; pageSize: number; total: number; hasMore: boolean } }

// Five stars to look at, or to choose from with `onChange`.
export function Stars({ value, onChange, s = 16, lang }: { value: number; onChange?: (n: number) => void; s?: number; lang: string }) {
  const C = useColors()
  const star = (n: number) => { const on = n <= Math.round(value); return <Icon key={n} n="star" s={s} fill={on} color={on ? C.star : C.edge} /> }
  if (!onChange) return <View style={{ flexDirection: 'row', gap: 2 }} accessible aria-label={t(lang, 'starsOutOf5').replace('{n}', String(Math.round(value * 10) / 10))}>{[1, 2, 3, 4, 5].map(star)}</View>
  return (
    <V c="flex -ms-2">{[1, 2, 3, 4, 5].map((n) => (
      <B key={n} c="a-ic" role="radio" aria-checked={value === n} label={n === 1 ? t(lang, 'oneStar') : n === 2 ? t(lang, 'twoStars') : t(lang, 'starsN').replace('{n}', String(n))} onPress={() => onChange(n)}>{star(n)}</B>
    ))}</V>
  )
}

export function Reply({ text, lang }: { text: string; lang: string }) {
  const C = useColors()
  return <V c="mt-3 ps-3" s={{ borderStartWidth: 2, borderStartColor: C.rule }}><T c="a-mu text-[13px]">{t(lang, 'ownerReply')}</T><T auto c="a-mu mt-0.5">{text}</T></V>
}

export default function Reviews({ slug, lang, isAuthenticated, openForm }: { slug: string; lang: string; isAuthenticated: boolean; openForm?: boolean }) {
  const queryClient = useQueryClient()
  const [ask, dialog] = useConfirmDialog(lang)
  const list = useInfiniteQuery({
    queryKey: ['business-reviews', slug],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => customerApi.get(`/businesses/${slug}/reviews?page=${pageParam}&pageSize=10`).then((r) => r.data as ReviewPage),
    getNextPageParam: (last) => (last.reviews.hasMore ? last.reviews.page + 1 : undefined),
  })
  const { data: eligibility } = useQuery<Eligibility>({
    queryKey: ['review-eligibility', slug], enabled: isAuthenticated,
    queryFn: () => customerApi.get(`/reviews/eligibility?businessSlug=${slug}`).then((r) => r.data),
  })
  const [editing, setEditing] = useState(false), [rating, setRating] = useState(0), [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [deleteError, setDeleteError] = useState('')
  const pages = list.data?.pages ?? []
  const agg = pages[0]?.rating ?? { count: 0, average: 0 }
  const items = pages.flatMap((p) => p.reviews.items)
  const own = eligibility?.review ?? null
  // Back closes it for good, also when the page opened at the reviews.
  const [dismissed, setDismissed] = useState(false)
  const formOpen = editing || (openForm && !dismissed && !own && eligibility?.canReview)

  function edit(from: OwnReview | null) { setRating(from?.rating ?? 0); setComment(from?.comment ?? ''); setError(''); setEditing(true) }
  function refresh() { for (const key of ['business-reviews', 'review-eligibility', 'business']) void queryClient.invalidateQueries({ queryKey: [key, slug] }) }

  async function submit() {
    if (rating < 1) { setError(t(lang, 'chooseRating')); return }
    setBusy(true); setError('')
    try {
      if (own) await customerApi.patch(`/reviews/${own.id}`, { rating, comment: comment.trim() || null })
      else await customerApi.post('/reviews', { businessSlug: slug, rating, comment: comment.trim() || null })
      setEditing(false)
      refresh()
    } catch (err) { setError(apiError(err) ?? t(lang, 'reviewSubmitError')) } finally { setBusy(false) }
  }
  async function remove() {
    if (!own || !(await ask(t(lang, 'reviewDeleteConfirm'), { yesLabel: t(lang, 'confirmDeleteYes') }))) return
    setBusy(true); setDeleteError('')
    try { await customerApi.delete(`/reviews/${own.id}`); setEditing(false); refresh() } catch (err) { setDeleteError(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }

  return (
    <V c="gap-3.5">
      <V c="flex flex-wrap items-center gap-3">
        <H2>{t(lang, 'reviews')}</H2>
        {agg.count > 0 && <V c="flex items-center gap-1.5"><Stars value={agg.average} lang={lang} /><T c="a-mu">{agg.average.toFixed(1)} · {agg.count} {t(lang, agg.count === 1 ? 'reviewsCountSuffixSingular' : 'reviewsCountSuffix')}</T></V>}
      </V>
      {isAuthenticated && !own && eligibility?.canReview && !formOpen && <B c="a-btn lg" onPress={() => edit(null)}>{t(lang, 'leaveReview')}</B>}
      {isAuthenticated && !own && eligibility && !eligibility.canReview && <T c="a-mu">{t(lang, 'reviewNeedsCompletedVisit')}</T>}

      {own && !editing && (
        <V c="a-ask">
          <T c="a-mu text-[13px] mb-1">{t(lang, 'yourReview')}</T>
          <Stars value={own.rating} lang={lang} />
          {own.comment && <T auto c="text-[15px] mt-2">{own.comment}</T>}
          {own.ownerReply && <Reply text={own.ownerReply} lang={lang} />}
          <V c="flex gap-2 mt-3">
            <B c="a-btn soft flex-1" disabled={busy} onPress={() => edit(own)}>{t(lang, 'editReview')}</B>
            <B c="a-btn danger flex-1" disabled={busy} onPress={() => void remove()}>{t(lang, 'deleteReview')}</B>
          </V>
          <Err>{deleteError}</Err>
        </V>
      )}
      {formOpen && (
        <V c="a-card gap-3">
          <View><T c="a-mu">{t(lang, 'yourRating')}</T><Stars value={rating} onChange={setRating} s={30} lang={lang} /></View>
          <Input multiline value={comment} onChange={setComment} maxLength={1000} s={{ minHeight: 90 }} label={t(lang, 'reviewCommentPlaceholder')} placeholder={t(lang, 'reviewCommentPlaceholder')} />
          <Err>{error}</Err>
          <V c="flex gap-2">
            <B c="a-btn flex-1" disabled={busy} onPress={() => void submit()}>{t(lang, own ? 'saveReview' : 'submitReview')}</B>
            <B c="a-btn soft" disabled={busy} onPress={() => { setEditing(false); setDismissed(true) }}>{t(lang, 'back')}</B>
          </V>
        </V>
      )}

      {items.length === 0 ? <T c="a-mu">{t(lang, 'noReviews')}</T> : items.map((r) => (
        <V key={r.id} c="a-card">
          <V c="flex items-center justify-between gap-2"><T c="flex-1 font-medium">{bdi(r.reviewerName)}</T><T c="a-mu text-[13px] flex-none">{format(parseISO(r.createdAt), 'MMM d, yyyy', { locale: dateLocale(lang) })}</T></V>
          <V c="mt-1"><Stars value={r.rating} lang={lang} /></V>
          {r.comment && <T auto c="text-[15px] mt-2">{r.comment}</T>}
          {r.ownerReply && <Reply text={r.ownerReply} lang={lang} />}
        </V>
      ))}
      {list.hasNextPage && <B c="a-btn soft" disabled={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()}>{t(lang, 'loadMore')}</B>}
      {dialog}
    </V>
  )
}
