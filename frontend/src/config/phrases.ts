import type { PhraseId } from '../types/generated/PhraseId'

/** Preset phrase picker entries (D22/D35); the server only carries the ids. */
export const PHRASES: ReadonlyArray<{ id: PhraseId; text: string }> = [
  { id: 'Hello', text: 'Hello' },
  { id: 'GoodLuck', text: 'Good luck' },
  { id: 'WellPlayed', text: 'Well played' },
  { id: 'Thanks', text: 'Thanks' },
  { id: 'Oops', text: 'Oops' },
  { id: 'GoodGame', text: 'Good game' },
]

/** How long a received phrase bubble stays visible (D35). */
export const PHRASE_BUBBLE_MS = 3000

/** Display text for a phrase id. */
export function phraseText(id: PhraseId): string {
  return PHRASES.find((p) => p.id === id)?.text ?? id
}
