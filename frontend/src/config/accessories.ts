import type { Accessory } from '../lib/avatarLook'

/** Which hand holds an accessory: one item per hand. */
export type Hand = 'R' | 'L'

/** One cosmetic accessory of the locker. */
export interface AccessoryInfo {
  id: Accessory
  label: string
  hand?: Hand
  /** Picture in /public/art. */
  art: string
}

/** Every accessory the 3D character can wear. They are cosmetic: never saved, never sent (D70). */
export const ACCESSORIES: readonly AccessoryInfo[] = [
  { id: 'shisha', label: 'Shisha', hand: 'R', art: '/art/shisha.webp' },
  { id: 'cigar', label: 'Cigar', hand: 'R', art: '/art/cigar.webp' },
  { id: 'tea', label: 'Tea glass', hand: 'L', art: '/art/tea.webp' },
  { id: 'misbaha', label: 'Prayer beads', hand: 'L', art: '/art/misbaha.webp' },
  { id: 'sunglasses', label: 'Sunglasses', art: '/art/sunglasses.webp' },
  { id: 'chain', label: 'Gold chain', art: '/art/chain.webp' },
]