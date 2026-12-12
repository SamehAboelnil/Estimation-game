import { describe, it, expect } from 'vitest'
import { COLORS, COLOR_COUNT, FACES, FACE_COUNT } from '../lib/avatarArt'
import { lookFor } from '../lib/avatarLook'

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

describe('lookFor', () => {
  it('covers every face and colour with plain colours and no accessories', () => {
    for (let face = 0; face < FACE_COUNT; face++) {
      for (let color = 0; color < COLOR_COUNT; color++) {
        const look = lookFor({ face, color })
        for (const c of [look.skin, look.hair, look.outfit, look.scarfColor]) expect(c).toMatch(HEX)
        expect(look.accessories).toEqual([])
      }
    }
  })

  it('is pure: the same choice gives an equal look', () => {
    expect(lookFor({ face: 5, color: 3 })).toEqual(lookFor({ face: 5, color: 3 }))
  })

  it('dresses a ghutra wearer in white and everyone else in the colour accent', () => {
    const ghutra = FACES.findIndex((f) => f.head === 'ghutra')
    const other = FACES.findIndex((f) => f.head !== 'ghutra')
    expect(lookFor({ face: ghutra, color: 4 }).headwear).toBe('ghutra')
    expect(lookFor({ face: ghutra, color: 4 }).outfit).not.toBe(COLORS[4].accent)
    expect(lookFor({ face: other, color: 4 }).outfit).toBe(COLORS[4].accent)
  })

  it('colours the scarf with the accent only for a scarf head', () => {
    const scarf = FACES.findIndex((f) => f.head === 'scarf')
    expect(lookFor({ face: scarf, color: 2 }).scarfColor).toBe(COLORS[2].accent)
    const plain = FACES.findIndex((f) => f.head !== 'scarf')
    expect(lookFor({ face: plain, color: 2 }).scarfColor).not.toBe(COLORS[2].accent)
  })

  it('maps moustaches, beards and bald heads', () => {
    expect(lookFor({ face: FACES.findIndex((f) => f.extra === 'beard'), color: 0 }).facial).toBe('beard')
    expect(lookFor({ face: FACES.findIndex((f) => f.extra === 'mustache'), color: 0 }).facial).toBe('mustache')
    expect(lookFor({ face: FACES.findIndex((f) => f.head === 'bald'), color: 0 }).headwear).toBe('bald')
    expect(lookFor({ face: FACES.findIndex((f) => f.extra === 'glasses' || f.extra === 'none'), color: 0 }).facial).toBe('none')
  })

  it('keeps out-of-range ids inside the tables', () => {
    expect(lookFor({ face: 999, color: -3 }).skin).toMatch(HEX)
  })
})