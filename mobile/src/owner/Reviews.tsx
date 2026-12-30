import { useState } from 'react'
import { View } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { useAuth } from '../lib/auth'
import { dateLocale } from '../lib/dateLocale'
import { t } from '../lib/i18n'
import { Area, B, Badge, Body, Head, Icon, LoadFailed, Loading, Nothing, Screen, Sheet, T, toast, useConfirmDialog, V } from '../kit/ui'
import { useShare } from '../kit/pickers'
import { Reply, Stars } from '../customer/Reviews'
import { tr } from '../strings'
import { useSettings } from './data'
import { websiteUrl } from './parts'

type Review = {
  id: string; rating: number; comment: string | null; reviewerName: string; itemName: string | null; itemNameAr: string | null; itemNameHe: string | null
  createdAt: string; updatedAt: string; isHidden: boolean; ownerReply: string | null; ownerRepliedAt: string | null
}

export default function Reviews() {
  const client = useQueryClient()
  const { user, language: lang } = useAuth()
  const { data: s } = useSettings()
  const [share, shareMenu] = useShare(lang)
  const [ask, dialog] = useConfirmDialog(lang)
  const [at, setAt] = useState<Review | null>(null), [draft, setDraft] = useState(''), [busy, setBusy] = useState(false)
  const { data: reviews = [], isLoading, isLoadingError, refetch } = useQuery<Review[]>({ queryKey: ['admin-reviews'], queryFn: () => api.get('/admin/reviews').then((r) => r.data) })
  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    try { await work(); setAt(null); await client.invalidateQueries({ queryKey: ['admin-reviews'] }) } catch (err) { toast(apiError(err) ?? t(lang, 'somethingWentWrong')) } finally { setBusy(false) }
  }
  async function remove(r: Review) {
    if (await ask(t(lang, 'confirmDeleteReply'), { yesLabel: t(lang, 'confirmDeleteYes'), noLabel: t(lang, 'confirmCancelNo') })) await run(() => api.delete(`/admin/reviews/${r.id}/reply`))
  }
  return (
    <Screen head={<Head lang={lang} back="/admin/business" title={t(lang, 'reviews')} />}>
      <Body>
        {isLoading ? <Loading lang={lang} /> : isLoadingError ? <LoadFailed lang={lang} onRetry={() => void refetch()} />
          : reviews.length === 0 ? <Nothing icon="star" title={t(lang, 'noReviews')} sub={tr(lang, 'revNoneS')} action={<B c="a-btn" onPress={(el) => share(el, websiteUrl(user?.slug), s?.name ?? '')}><Icon n="share" s={18} />{tr(lang, 'sharePage')}</B>} />
          : reviews.map((r) => {
            const item = (lang === 'AR' ? r.itemNameAr : lang === 'HE' ? r.itemNameHe : null) || r.itemName
            return (
              <V key={r.id} c="a-card" s={{ opacity: r.isHidden ? 0.6 : 1 }}>
                <V c="flex items-center gap-2"><T c="flex-1 font-semibold">{r.reviewerName}</T>{r.isHidden && <Badge>{t(lang, 'reviewHidden')}</Badge>}<T c="a-mu text-[13px]">{format(parseISO(r.createdAt), 'd MMM yyyy', { locale: dateLocale(lang) })}</T></V>
                <V c="flex flex-wrap items-center gap-2 mt-1"><Stars value={r.rating} lang={lang} />{item && <T c="a-mu">{item}</T>}</V>
                {r.comment && <T auto c="text-[15px] mt-2">{r.comment}</T>}
                {r.ownerReply && <Reply text={r.ownerReply} lang={lang} />}
                <V c="flex mt-3"><B c="a-btn soft" onPress={() => { setDraft(r.ownerReply ?? ''); setAt(r) }}>{t(lang, r.ownerReply ? 'editReply' : 'replyToReview')}</B></V>
              </V>
            )
          })}
      </Body>
      {at && (
        <Sheet title={t(lang, at.ownerReply ? 'editReply' : 'replyToReview')} onClose={() => { if (!busy) setAt(null) }}>
          {at.comment && <T auto c="a-mu">{at.comment}</T>}
          <Area label={t(lang, 'replyPlaceholder')} autoFocus value={draft} maxLength={1000} onChange={setDraft} />
          <B c="a-btn lg" disabled={busy || !draft.trim()} onPress={() => void run(() => api.post(`/admin/reviews/${at.id}/reply`, { reply: draft.trim() }))}>{t(lang, 'saveReply')}</B>
          {at.ownerReply && <B c="a-btn soft a-red" disabled={busy} onPress={() => void remove(at)}>{t(lang, 'deleteReply')}</B>}
        </Sheet>
      )}
      <View>{shareMenu}{dialog}</View>
    </Screen>
  )
}
