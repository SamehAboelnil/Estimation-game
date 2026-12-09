// Filters view.legal_actions only. Never decides legality (D8, AD36).
import type { Action } from '../types/generated/Action'
import type { Card } from '../types/generated/Card'
import type { PlayerView } from '../types/generated/PlayerView'

type OfType<T extends Action['type']> = Extract<Action, { type: T }>

/** Stable key for a card. */
export function cardKey(c: Card): string {
  return `${c.suit}:${c.rank}`
}

/** Legal Call actions keyed `${num}:${trump}`. */
export function callGrid(view: PlayerView): Map<string, OfType<'Call'>> {
  const grid = new Map<string, OfType<'Call'>>()
  for (const a of view.legal_actions) {
    if (a.type === 'Call') grid.set(`${a.payload.call.num}:${a.payload.call.trump}`, a)
  }
  return grid
}

/** The legal Pass action, if any. */
export function passAction(view: PlayerView): OfType<'Pass'> | undefined {
  return view.legal_actions.find((a): a is OfType<'Pass'> => a.type === 'Pass')
}

/** Legal Dash decisions. */
export function dashChoices(view: PlayerView): { dash?: Action; continue?: Action } {
  const out: { dash?: Action; continue?: Action } = {}
  for (const a of view.legal_actions) {
    if (a.type === 'DashDecision') {
      if (a.payload.dash) out.dash = a
      else out.continue = a
    }
  }
  return out
}

/** Legal Confirm and Raise actions for the auction leader. */
export function confirmChoices(view: PlayerView): { confirm?: OfType<'Confirm'>; raises: OfType<'Raise'>[] } {
  const raises: OfType<'Raise'>[] = []
  let confirm: OfType<'Confirm'> | undefined
  for (const a of view.legal_actions) {
    if (a.type === 'Confirm') confirm = a
    else if (a.type === 'Raise') raises.push(a)
  }
  return confirm ? { confirm, raises } : { raises }
}

/** Legal Estimate actions; `superCalls` are those naming a new trump. */
export function estimateChoices(view: PlayerView): { options: OfType<'Estimate'>[]; superCalls: OfType<'Estimate'>[] } {
  const options: OfType<'Estimate'>[] = []
  const superCalls: OfType<'Estimate'>[] = []
  for (const a of view.legal_actions) {
    if (a.type !== 'Estimate') continue
    if (a.payload.super_trump === null) options.push(a)
    else superCalls.push(a)
  }
  return { options, superCalls }
}

/** Keys of cards the viewer may play now. */
export function playableKeys(view: PlayerView): Set<string> {
  const keys = new Set<string>()
  for (const a of view.legal_actions) {
    if (a.type === 'Play') keys.add(cardKey(a.payload.card))
  }
  return keys
}
