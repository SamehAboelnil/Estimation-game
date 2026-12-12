import { useEffect, useState } from 'react'
import { UNWIRED_UI } from '../../config/features'
import { UNWIRED_TEXT } from '../../config/unwiredText'

/** How long the sent emote stays above the bar. */
export const EMOTE_SHOW_MS = 1600

interface EmoteBarProps {
  /** Called with the emote id. Nothing is sent from here: the owner decides what a tap does (no relay exists yet). */
  onEmote?: (id: string) => void
}

/** Row of quick emotes. Renders nothing unless the unwired-UI flag is on (D74). */
export function EmoteBar({ onEmote }: EmoteBarProps) {
  const [shown, setShown] = useState<string | null>(null)
  useEffect(() => {
    if (shown === null) return
    const t = setTimeout(() => setShown(null), EMOTE_SHOW_MS)
    return () => clearTimeout(t)
  }, [shown])
  if (!UNWIRED_UI) return null
  return (
    <div data-testid="emote-bar" role="group" aria-label={UNWIRED_TEXT.emoteLabel} className="relative flex items-center gap-1 rounded-full bg-black/45 px-1.5 py-1">
      {shown !== null && <span data-testid="emote-shown" className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-3xl animate-rise">{shown}</span>}
      {UNWIRED_TEXT.emotes.map((e) => (
        <button key={e.id} type="button" data-testid={`emote-${e.id}`} aria-label={e.name} onClick={() => { setShown(e.glyph); onEmote?.(e.id) }}
          className="grid h-11 w-11 place-items-center rounded-full text-xl">{e.glyph}</button>
      ))}
    </div>
  )
}