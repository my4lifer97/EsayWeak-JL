import { useEffect, useState } from 'react'
import { Keyboard, ScrollView, View } from 'react-native'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCustomerAuth } from '../lib/customerAuth'
import { Avatar, B, BackBtn, bdi, Icon, Input, LoadFailed, Loading, Quiet, T, useBack, useColors, useEnv, useGo, usePut, useQ, V, type IconName } from '../kit/ui'
import { tr } from '../strings'
import { dots } from '../util'
import { distance, useWhere } from '../where'
import { markFor } from './art'
import { typeLabel, useMyPlaces, useTypes } from './data'
import { recents, remember, search } from './findBusiness'

// The one search for businesses: by name, by city or by kind. A business opens its page; a city, a
// kind or "closest to me" goes back to the list it was opened from (`list`), narrowed down.
export default function Search() {
  const { language: lang } = useCustomerAuth()
  const go = useGo(), q = useQ(), put = usePut(), C = useColors(), { sat, sab } = useEnv()
  const tab = q.list === 'mine' ? 'mine' : 'other'
  const leave = useBack(`/browse?tab=${tab}`)
  const [first] = useState(q.q ?? '')
  const [text, setText] = useState(first), [asked, setAsked] = useState(first)
  const word = text.trim()
  useEffect(() => {
    if (word === asked) return
    const timer = setTimeout(() => { setAsked(word); put({ q: word || undefined }) }, 250)
    return () => clearTimeout(timer)
  }, [word, asked, put])

  const { at } = useWhere()
  const { data: types = [] } = useTypes()
  const { places: mine } = useMyPlaces()
  const [last] = useState(recents)
  const found = useQuery({ queryKey: ['business-search', 'words', lang, asked, at], enabled: asked.length > 1, placeholderData: keepPreviousData, queryFn: () => search({ from: at, query: asked, lang }) })
  // The name of the town they are in, once the phone's location is known.
  const here = useQuery({ queryKey: ['business-search', 'here', lang, at], enabled: !!at, queryFn: () => search({ from: at, lang }).then((r) => r.here) }).data

  // Back to the list underneath, which takes the new choice.
  const list = (more: Record<string, string>) => go(`/browse?${new URLSearchParams({ tab, city: '', type: '', near: '', ...more })}`, true)
  function open(b: { slug: string; name: string }) { remember({ slug: b.slug, name: b.name }); go(`/${b.slug}`) }
  function town(city: string) { remember({ city }); list({ city }) }

  const kinds = word.length > 1 ? types.filter((x) => [x.displayNameHe, x.displayNameAr, x.displayNameEn].some((n) => n?.toLowerCase().includes(word.toLowerCase()))).slice(0, 3) : []
  const rest = mine.filter((p) => !last.some((r) => 'slug' in r && r.slug === p.slug)).slice(0, 6)
  const none = found.data && !found.isPlaceholderData && asked === word && !found.data.items.length && !found.data.places.length && !kinds.length
  const title = (key: 'findRecent' | 'myBiz') => <T role="heading" c="mt-[18px] mb-0.5 text-sm font-semibold text-muted">{tr(lang, key)}</T>
  return (
    <View style={{ flex: 1, backgroundColor: C.surface }}>
      <V c="flex items-center gap-2.5 px-4 pb-2.5" s={{ paddingTop: 12 + sat }}>
        <BackBtn lang={lang} onPress={leave} />
        <V c="a-search flex-1" s={{ backgroundColor: C.up, boxShadow: 'none' }}>
          <Input plain kind="search" autoFocus={!first} c="flex-1 h-[50px]" value={text} onChange={setText} placeholder={tr(lang, 'findWhat')} label={tr(lang, 'findWhat')} onSubmitEditing={() => Keyboard.dismiss()} />
          {text ? <B c="a-ic -me-3" label={tr(lang, 'findClear')} onPress={() => setText('')}><Icon n="x" s={20} /></B> : <Icon n="search" s={20} />}
        </V>
      </V>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 8, paddingHorizontal: 16, paddingBottom: 24 + sab }}>
        {word.length < 2 ? (
          <>
            <Plain icon="target" title={tr(lang, 'closest')} sub={here ? `${tr(lang, 'findHere')}: ${bdi(here.name)}` : at ? undefined : tr(lang, 'findAskS')} onPress={() => list({ near: '1' })} />
            {last.length > 0 && title('findRecent')}
            {last.map((r, i) => ('slug' in r ? <Plain key={r.slug} line={i > 0} icon="clock" title={r.name} onPress={() => open(r)} /> : <Plain key={`/${r.city}`} line={i > 0} icon="clock" title={r.city} sub={tr(lang, 'findTown')} onPress={() => town(r.city)} />))}
            {rest.length > 0 && title('myBiz')}
            {rest.map((p, i) => <B key={p.slug} c={`a-line-row ${i ? 'a-hr' : ''}`} onPress={() => open(p)}><Avatar name={p.name} url={p.logo} s={46} /><T c="flex-1 font-semibold">{bdi(p.name)}</T></B>)}
          </>
        ) : (
          <>
            {found.data?.places.map((p) => <Plain line key={p.name} icon="pin" title={p.name} sub={tr(lang, 'findTown')} onPress={() => town(p.name)} />)}
            {kinds.map((x) => <Plain line key={x.key} icon={markFor(x.key)} title={typeLabel(types, x.key, lang)!} sub={tr(lang, 'kindOf')} onPress={() => list({ type: x.key })} />)}
            {found.data?.items.slice(0, 30).map((b) => (
              <B key={b.business.slug} c="a-line-row a-hr" onPress={() => open(b.business)}>
                <Avatar name={b.business.name} url={b.business.logo} s={46} />
                <V c="flex-1"><T c="font-semibold">{bdi(b.business.name)}</T><T c="a-mu">{dots(typeLabel(types, b.business.businessTypeKey, lang), b.business.city)}</T></V>
                {b.km != null && <T c="a-ac font-semibold text-sm flex-none">{bdi(distance({ km: b.km, approximate: b.approximate }, lang))}</T>}
              </B>
            ))}
            {found.isLoading && <Loading lang={lang} />}
            {found.isLoadingError && <LoadFailed lang={lang} onRetry={() => void found.refetch()} />}
            {none && <Quiet c="py-6">{tr(lang, 'noBusinessesMatch')}</Quiet>}
          </>
        )}
      </ScrollView>
    </View>
  )
}
const Plain = ({ icon, title, sub, onPress, line }: { icon: IconName; title: string; sub?: string; onPress: () => void; line?: boolean }) => (
  <B c={`a-line-row ${line ? 'a-hr' : ''}`} onPress={onPress}><V c="a-sign w-[46px] h-[46px]"><Icon n={icon} s={21} /></V><V c="flex-1"><T c="font-semibold">{bdi(title)}</T>{!!sub && <T c="a-mu">{sub}</T>}</V></B>
)
