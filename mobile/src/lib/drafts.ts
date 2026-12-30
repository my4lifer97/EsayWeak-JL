import { useState } from 'react'

// What was typed but not sent, per chat, so leaving the screen doesn't lose it. Forgotten on sign-in and sign-out.
export const drafts = new Map<string, string>()
export const clearDrafts = () => drafts.clear()
export function useDraft(key: string): [string, (v: string) => void] {
  const [text, setText] = useState(() => drafts.get(key) ?? '')
  return [text, (v) => { setText(v); drafts.set(key, v) }]
}
