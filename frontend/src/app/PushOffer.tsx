import { useState } from 'react'
import Icon from './icons'
import { declinePush, disablePush, enablePush, pushAvailable, usePushState } from './push'
import { tr } from './strings'
import { Row, Toggle, toast } from './ui'
import type { Side } from './util'

function useSwitch(side: Side, lang: string) {
  const [busy, setBusy] = useState(false)
  async function turn(on: boolean) {
    setBusy(true)
    if (!on) await disablePush(side)
    else {
      const result = await enablePush(side, lang)
      toast(tr(lang, result === 'on' ? 'pushOn' : result === 'denied' ? 'pushDenied' : 'pushFailed'))
      // Said no to the phone's question: don't keep offering it.
      if (result === 'denied') declinePush(side)
    }
    setBusy(false)
  }
  return { busy, turn }
}

// The switch in Profile and in the owner's Notifications settings.
export function PushSwitch({ side, lang }: { side: Side; lang: string }) {
  const state = usePushState(side)
  const { busy, turn } = useSwitch(side, lang)
  if (!pushAvailable()) return null
  return (
    <div className="a-rows">
      <Row icon="bell" title={tr(lang, 'pushT')} sub={tr(lang, side === 'owner' ? 'pushO' : 'pushC')}
        end={<Toggle label={tr(lang, 'pushT')} on={state === 'on'} disabled={busy} onChange={(on) => void turn(on)} />} />
    </div>
  )
}

// Offered once, where it is already useful: says what it is for before the phone asks.
export function PushOffer({ side, lang }: { side: Side; lang: string }) {
  const state = usePushState(side)
  const { busy, turn } = useSwitch(side, lang)
  if (!pushAvailable() || state) return null
  return (
    <div className="a-card">
      <div className="flex items-start gap-3"><Icon n="bell" className="a-ac mt-0.5" /><span><span className="block font-medium">{tr(lang, 'pushT')}</span><span className="block a-mu mt-0.5">{tr(lang, side === 'owner' ? 'pushO' : 'pushC')}</span></span></div>
      <div className="flex gap-2 mt-3">
        <button type="button" className="a-btn flex-1" disabled={busy} onClick={() => void turn(true)}>{tr(lang, 'pushYes')}</button>
        <button type="button" className="a-btn soft flex-1" disabled={busy} onClick={() => declinePush(side)}>{tr(lang, 'pushNo')}</button>
      </div>
    </div>
  )
}
