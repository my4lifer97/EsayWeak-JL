import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { apiError } from '../lib/apiError'
import { customerApi } from '../lib/customerApi'
import { useCustomerAuth } from '../lib/customerAuth'
import { Avatar, B, bdi, Icon, Input, LoadFailed, Loading, Menu, Quiet, Sheet, T, toast, useConfirmDialog, useGo, V, type At } from '../kit/ui'
import { patchPost, type Post } from '../customer/data'
import { useBlock } from '../owner/parts'
import { tr } from '../strings'
import { messageTime } from '../util'
import { Lean, readsRtl } from './Lean'

// accountId and blocked come only to the owner.
type Comment = { id: string; name: string; fromBusiness: boolean; text: string; createdAt: string; mine: boolean; accountId?: string | null; blocked?: boolean }
type Page = { open: boolean; items: Comment[]; hasMore: boolean }

// What people wrote under a post, newest first, with a place to write. The owner answers here too, and
// deletes a comment or blocks the one who wrote it. `low`: under a post that is open over the whole screen. `write`: with the keyboard.
export default function Comments({ post, slug, logo, lang, own, low, write, onClose }: { post: Post; slug: string; logo?: string | null; lang: string; own?: boolean; low?: boolean; write?: boolean; onClose: () => void }) {
  const client = useQueryClient(), go = useGo(), { isAuthenticated } = useCustomerAuth()
  const http = own ? api : customerApi, key = ['comments', own ? 'owner' : 'customer', post.id]
  const list = useInfiniteQuery({
    queryKey: key, initialPageParam: '', staleTime: 0,
    queryFn: ({ pageParam }) => http.get<Page>(`${own ? '/admin' : ''}/posts/${post.id}/comments${pageParam && `?before=${encodeURIComponent(pageParam)}`}`).then((r) => r.data),
    getNextPageParam: (last) => (last.hasMore ? last.items.at(-1)?.createdAt : undefined),
  })
  const setBlocked = useBlock(lang)
  const [ask, dialog] = useConfirmDialog(lang)
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [more, setMore] = useState<{ at: At; c: Comment } | null>(null)
  const open = list.data?.pages[0].open ?? false, rows = list.data?.pages.flatMap((p) => p.items) ?? []

  async function run(work: () => Promise<unknown>, by = 0) {
    setBusy(true)
    try {
      await work()
      if (by) patchPost(client, post.id, (p) => ({ commentCount: Math.max(0, (p.commentCount ?? 0) + by) }))
      await client.invalidateQueries({ queryKey: key })
      return true
    } catch (err) { toast(apiError(err) ?? tr(lang, 'somethingWentWrong')); return false } finally { setBusy(false) }
  }
  async function send() {
    if (busy || !text.trim()) return
    if (await run(() => http.post(`${own ? '/admin' : '/customer'}/posts/${post.id}/comments`, { text }), 1)) setText('')
  }
  async function close() {
    if (busy) return
    if (text.trim() && !(await ask(tr(lang, 'unsavedChangesLeave'), { yesLabel: tr(lang, 'unsavedChangesLeaveYes'), noLabel: tr(lang, 'unsavedChangesStay') }))) return
    onClose()
  }
  const foot = !list.data ? undefined
    : !open ? <T c="a-mu text-center" role="status">{tr(lang, own ? 'cmShutO' : 'cmShut')}</T>
    : !own && !isAuthenticated ? <B c="a-btn lg" onPress={() => go(`/login?next=${encodeURIComponent(`/${slug}`)}`)}>{tr(lang, 'cmLogin')}</B>
    : (
      <V c="flex items-end gap-2">
        <Input multiline autoFocus={write} c="flex-1" value={text} onChange={setText} label={tr(lang, 'cmWrite')} placeholder={tr(lang, 'cmWrite')} maxLength={500} s={{ minHeight: 52, maxHeight: 110 }} />
        <B c="a-ic accent" s={{ width: 52, height: 52, opacity: busy || !text.trim() ? 0.45 : 1 }} disabled={busy || !text.trim()} label={tr(lang, 'cmSend')} onPress={() => void send()}><Icon n="send" flip /></B>
      </V>
    )
  return (
    <>
      <Sheet low={low} title={tr(lang, 'cmT')} onClose={() => void close()} foot={foot}>
        {list.isLoading ? <Loading lang={lang} /> : !list.data ? <LoadFailed lang={lang} onRetry={() => void list.refetch()} /> : rows.length === 0 ? (open ? <Quiet>{tr(lang, 'cmNone')}</Quiet> : null) : rows.map((c) => {
          const row = (words: ReactNode) => (
            <V c="flex items-start gap-3">
              <Avatar name={c.name} url={c.fromBusiness ? logo : null} s={38} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <V c="flex items-center gap-2"><T c="font-semibold text-[15px]">{bdi(c.name)}</T><T c="a-mu text-[13px] flex-none">{bdi(messageTime(c.createdAt, lang))}</T></V>
                {words}
              </View>
              {(c.mine || own) && <B c="a-ic -me-3" label={tr(lang, 'cmMore')} disabled={busy} onPress={(at) => setMore({ at, c })}><Icon n="more" s={20} /></B>}
            </V>
          )
          const words = <T auto c="text-[15px] leading-snug mt-0.5">{c.text}</T>
          return c.fromBusiness ? <Lean key={c.id}>{row(<Lean rtl={readsRtl(c.text)}>{words}</Lean>)}</Lean> : <View key={c.id}>{row(words)}</View>
        })}
        {list.hasNextPage && <B c="a-btn soft" disabled={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()}>{tr(lang, 'loadMore')}</B>}
      </Sheet>
      {more && <Menu at={more.at} label={tr(lang, 'cmMore')} onClose={() => setMore(null)} items={[
        { icon: 'trash', title: tr(lang, 'cmDel'), danger: true, onClick: () => void run(() => http.delete(`${own ? '/admin' : '/customer'}/comments/${more.c.id}`), -1) },
        ...(more.c.accountId ? [{ icon: 'block' as const, title: tr(lang, more.c.blocked ? 'unblock' : 'block'), sub: more.c.blocked ? undefined : tr(lang, 'cmBlockS'), onClick: () => void run(() => setBlocked(more.c.accountId!, !more.c.blocked)) }] : []),
      ]} />}
      {dialog}
    </>
  )
}
