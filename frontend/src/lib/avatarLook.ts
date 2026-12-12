import { COLORS, COLOR_COUNT, DARK, FACES, FACE_COUNT, SKIN, clampId, type AvatarChoice } from './avatarArt'

/** What the head wears; `bald` draws no hair at all. */
export type Headwear = 'none' | 'ghutra' | 'scarf' | 'cap' | 'bald'
/** Moustache or beard. */
export type FacialHair = 'none' | 'mustache' | 'beard'
/** Cosmetic extras (D70). They are never saved or sent; the saved avatar is only face and colour. */
export type Accessory = 'shisha' | 'cigar' | 'sunglasses' | 'chain' | 'misbaha' | 'tea'

/** Everything the 3D character needs to be drawn: plain colours and flags. */
export interface AvatarLook {
  skin: string
  hair: string
  outfit: string
  headwear: Headwear
  scarfColor: string
  facial: FacialHair
  accessories: Accessory[]
}

const WHITE = '#f4f4f5'

/**
 * The 3D look of a saved avatar choice. Pure: the same face (0-23) and colour (0-11) that the 2D portrait draws,
 * so the same choice reads as the same person in either rendering (D70). Accessories are always empty.
 */
export function lookFor(avatar: AvatarChoice): AvatarLook {
  const spec = FACES[clampId(avatar.face, FACE_COUNT)]
  const col = COLORS[clampId(avatar.color, COLOR_COUNT)]
  const headwear: Headwear =
    spec.head === 'ghutra' || spec.head === 'scarf' || spec.head === 'cap' || spec.head === 'bald' ? spec.head : 'none'
  return {
    skin: SKIN[spec.skin],
    hair: spec.hair ?? DARK,
    // The 2D art dresses a ghutra wearer in white and everyone else in the colour's accent.
    outfit: spec.head === 'ghutra' ? WHITE : col.accent,
    headwear,
    scarfColor: spec.head === 'scarf' ? col.accent : WHITE,
    facial: spec.extra === 'mustache' || spec.extra === 'beard' ? spec.extra : 'none',
    accessories: [],
  }
}