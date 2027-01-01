import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Platform, ScrollView, View } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { Image } from 'expo-image'
import { Refused, whereAmI } from '../where'
import { B, Icon, Input, ltr, Menu, Sheet, T, toast, useColors, useConfirmDialog, V, type At } from '../kit/ui'
import { tr } from '../strings'
import { choose, MAX_AT_ONCE, type Picked } from './files'
import { Audio, bareName, clock, CONTACT, Contacts, fileSize, kindOf, placeText, vcard, voiceName } from './media'

// AppChatMedia on the server.
const MB = 1024 * 1024
const tooBig = (f: Picked) => (f.size ?? 0) > (f.video ? 25 : 16) * MB

export type Outgoing = { file: Picked; caption?: string }
type Sender = {
  lang: string; name: string
  // Sends one after another and answers with what was not sent.
  sendFiles: (files: Outgoing[]) => Promise<Outgoing[]>
  sendText: (text: string) => Promise<boolean>
}

// The button beside the message box opens a menu of everything that can be sent.
export function useAttach({ lang, name, sendFiles, sendText }: Sender): [(at: At) => void, ReactNode, boolean] {
  const [at, setAt] = useState<At | null>(null), [files, setFiles] = useState<Picked[] | null>(null), [words, setWords] = useState('')
  const [ask, question] = useConfirmDialog(lang), [getting, setGetting] = useState(false)
  const pick = (from: 'camera' | 'photos' | 'files') => later(async () => {
    // Big photos and videos take a few seconds to be made ready after the phone's window has closed.
    setGetting(true)
    const got = await choose(from, lang, { videos: true, chat: true }).finally(() => setGetting(false))
    const good = got.filter((f) => !tooBig(f))
    if (good.length < got.length) toast(tr(lang, 'bigFile'))
    if (good.length) { setWords(''); setFiles(good) }
  })
  // After the menu is gone: the phone won't open its window over one that is closing.
  function later(run: () => Promise<void>) { return () => { setTimeout(() => { run().catch(() => toast(tr(lang, 'loadFail'))) }, 60) } }

  async function send() {
    const all = (files ?? []).map((file, i) => ({ file, caption: i === 0 ? words.trim() : undefined }))
    setFiles(null)
    const left = await sendFiles(all)
    // What did not go comes back, to be tried again.
    if (left.length) { setWords(left[0].caption ?? ''); setFiles(left.map((x) => x.file)) }
  }
  async function place() {
    if (!(await ask(`${tr(lang, 'atPlace')}\n${tr(lang, 'placeAsk').replace('{name}', name)}`, { yesLabel: tr(lang, 'placeSend'), noLabel: tr(lang, 'cancel'), danger: false }))) return
    try { await sendText(placeText(await whereAmI(true))) } catch (err) { toast(tr(lang, err instanceof Refused ? 'placeRefused' : 'nearOff')) }
  }
  async function contact() {
    if (Platform.OS === 'android' && !(await Contacts!.requestPermissionsAsync()).granted) { toast(tr(lang, 'noContacts')); return }
    const got = await Contacts!.presentContactPickerAsync()
    if (!got) return
    const phones = [...new Set((got.phoneNumbers ?? []).map((x) => x.number?.trim()).filter((x): x is string => !!x))].slice(0, 5)
    if (!phones.length) { toast(tr(lang, 'contactNoNum')); return }
    const who = (got.name || [got.firstName, got.lastName].filter(Boolean).join(' ') || got.company || phones[0]).replace(/\s+/g, ' ').slice(0, 100)
    const words = [who, ...phones].join('\n')
    if (!(await ask([tr(lang, 'atContact'), words].join('\n'), { yesLabel: tr(lang, 'sendT'), noLabel: tr(lang, 'cancel'), danger: false }))) return
    const card = new File(Paths.cache, 'contact.vcf')
    card.create({ overwrite: true })
    card.write(vcard(who, phones))
    await sendFiles([{ file: { uri: card.uri, name: 'contact.vcf', type: CONTACT }, caption: words }])
  }

  return [setAt, <>
    {at && <Menu at={at} label={tr(lang, 'sendFile')} onClose={() => setAt(null)} items={[
      { icon: 'doc', title: tr(lang, 'atDoc'), sub: 'PDF, Word, Excel', onClick: pick('files') },
      { icon: 'photo', title: tr(lang, 'atPhotos'), onClick: pick('photos') },
      { icon: 'cam', title: tr(lang, 'atCamera'), onClick: pick('camera') },
      { icon: 'pin', title: tr(lang, 'atPlace'), onClick: later(place) },
      ...(Contacts ? [{ icon: 'user' as const, title: tr(lang, 'atContact'), onClick: later(contact) }] : []),
    ]} />}
    {question}
    {files && (
      <Sheet title={tr(lang, 'sendT')} onClose={() => setFiles(null)} foot={<B c="a-btn lg" onPress={() => void send()}>{files.length > 1 ? tr(lang, 'sendAll').replace('{n}', String(files.length)) : tr(lang, 'sendT')}</B>}>
        <Chosen files={files} lang={lang} onRemove={(i) => { const rest = files.filter((_, at) => at !== i); setFiles(rest.length ? rest : null) }} />
        <Input value={words} onChange={setWords} multiline label={tr(lang, 'addWords')} placeholder={tr(lang, 'addWords')} maxLength={1000} s={{ maxHeight: 120 }} />
      </Sheet>
    )}
  </>, getting]
}

function Chosen({ files, lang, onRemove }: { files: Picked[]; lang: string; onRemove: (i: number) => void }) {
  const C = useColors()
  const one = files.length === 1
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      {files.slice(0, MAX_AT_ONCE).map((f, i) => (
        <View key={f.uri + i} style={{ borderRadius: 16, overflow: 'hidden', backgroundColor: C.up }}>
          {f.type.startsWith('image/')
            ? <Image source={f.uri} accessibilityLabel={tr(lang, 'photoW')} contentFit="cover" style={{ width: one ? 200 : 120, height: one ? 200 : 120 }} />
            : <V c="items-center justify-center gap-2 p-3" s={{ width: one ? 240 : 150, height: 120 }}><Icon n={f.video ? 'play' : 'doc'} s={28} c="a-ac" /><T auto numberOfLines={2} c="text-sm text-center">{f.video ? tr(lang, 'videoW') : bareName(f.name)}</T><T c="a-mu text-center">{ltr([!f.video && kindOf(f.name), f.size && fileSize(f.size)].filter(Boolean).join(' · '))}</T></V>}
          {!one && <B c="a-shade" label={tr(lang, 'removeW')} onPress={() => onRemove(i)} s={{ position: 'absolute', top: 6, end: 6, width: 32, height: 32 }}><Icon n="x" s={16} /></B>}
        </View>
      ))}
    </ScrollView>
  )
}

export const canRecord = !!Audio
const LONGEST = 300 // seconds

// Takes the place of the message box while a voice message is recorded.
export function Recorder({ lang, onDone }: { lang: string; onDone: (file: Picked | null) => void }) {
  const { useAudioRecorder, useAudioRecorderState, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } = Audio!
  const C = useColors()
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000 })
  const state = useAudioRecorderState(recorder, 250)
  const [ready, setReady] = useState(false), length = useRef(0), over = useRef(false), done = useRef(onDone)
  useEffect(() => { done.current = onDone })
  useEffect(() => { if (state.durationMillis > 0) length.current = state.durationMillis / 1000 }, [state.durationMillis])
  useEffect(() => {
    let left = false
    async function start() {
      if (!(await requestRecordingPermissionsAsync()).granted) { toast(tr(lang, 'noMic')); done.current(null); return }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      if (left) return
      recorder.record({ forDuration: LONGEST })
      setReady(true)
    }
    start().catch(() => { if (!left) { toast(tr(lang, 'noMic')); done.current(null) } })
    // Back to the loudspeaker: while recording is allowed an iPhone plays sound in the earpiece.
    return () => { left = true; void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one recording for as long as this is shown
  }, [])
  async function finish(send: boolean) {
    if (over.current) return
    over.current = true
    try { await recorder.stop() } catch { /* it had stopped by itself */ }
    const web = Platform.OS === 'web'
    // A tap by mistake is no message.
    onDone(send && recorder.uri && length.current >= 0.7 ? { uri: recorder.uri, name: voiceName(length.current, web ? 'weba' : 'm4a'), type: web ? 'audio/webm' : 'audio/mp4' } : null)
  }
  return (
    <V c="flex items-center gap-2">
      <B c="a-ic" s={{ width: 52, height: 52 }} label={tr(lang, 'recDrop')} onPress={() => void finish(false)}><Icon n="trash" c="a-red" /></B>
      <V c="flex-1 flex items-center gap-3 px-4" role="status" s={{ minHeight: 52, borderRadius: 16, backgroundColor: C.up }}>
        <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: C.red, opacity: Math.floor(state.durationMillis / 500) % 2 ? 0.35 : 1 }} />
        <T c="flex-1">{tr(lang, 'recording')}</T><T c="font-medium">{ltr(clock(state.durationMillis / 1000 || length.current))}</T>
      </V>
      <B c="a-ic accent" s={{ width: 52, height: 52, opacity: ready ? 1 : 0.45 }} disabled={!ready} label={tr(lang, 'chatsSend')} onPress={() => void finish(true)}><Icon n="send" flip /></B>
    </V>
  )
}
