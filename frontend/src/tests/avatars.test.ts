import { describe, it, expect, beforeEach } from 'vitest'
import { FACE_COUNT, COLOR_COUNT, COLORS } from '../lib/avatarArt'
import { avatarUrl, avatarUrlFor, botAvatarUrl, defaultAvatarFor, isAvatarChoice, SAMEH_AVATAR_URL, DEFAULT_AVATAR_URL } from '../lib/avatars'
import { GUEST_AVATAR_KEY, loadGuestAvatar, saveGuestAvatar } from '../lib/guestAvatar'

describe('avatar art', () => {
  it('24 faces give 24 different pictures on one colour; 12 colours give 12 on one face', () => {
    const faces = new Set(Array.from({ length: FACE_COUNT }, (_, face) => avatarUrl({ face, color: 0 })))
    const colours = new Set(Array.from({ length: COLOR_COUNT }, (_, color) => avatarUrl({ face: 0, color })))
    expect(faces.size).toBe(24)
    expect(colours.size).toBe(12)
    expect(COLORS).toHaveLength(COLOR_COUNT)
  })

  it('the same choice gives the same picture (cached)', () => {
    expect(avatarUrl({ face: 4, color: 9 })).toBe(avatarUrl({ face: 4, color: 9 }))
  })

  it('three bots and SamehTheBot all differ; no bot is the person default', () => {
    const all = [botAvatarUrl(1), botAvatarUrl(2), botAvatarUrl(3), SAMEH_AVATAR_URL]
    expect(new Set(all).size).toBe(4)
    expect(botAvatarUrl(2)).toBe(botAvatarUrl(2))
    expect(all).not.toContain(DEFAULT_AVATAR_URL)
  })

  it('SamehTheBot is gold with a spade and never a crown', () => {
    const svg = decodeURIComponent(SAMEH_AVATAR_URL.replace('data:image/svg+xml;utf8,', ''))
    expect(svg).toContain('#facc15')
    expect(svg).toContain('M48 25c-4 4-7 6-7 8.5') // the spade path
    expect(svg).not.toMatch(/crown/i)
  })

  it('every picture is a self-contained SVG data URI (no network)', () => {
    for (const u of [avatarUrl({ face: 23, color: 11 }), botAvatarUrl(0), SAMEH_AVATAR_URL]) {
      expect(u.startsWith('data:image/svg+xml')).toBe(true)
      expect(decodeURIComponent(u)).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
    }
  })

  it('a damaged choice still draws something', () => {
    expect(avatarUrl({ face: 99, color: -1 })).toBe(avatarUrl({ face: 99, color: -1 }))
  })
})

describe('avatarUrlFor and the default', () => {
  it('maps seats: empty neutral, bot by seat, Sameh, human by id', () => {
    expect(avatarUrlFor('Empty', 0)).toBe(DEFAULT_AVATAR_URL)
    expect(avatarUrlFor(undefined, 0)).toBe(DEFAULT_AVATAR_URL)
    expect(avatarUrlFor('Bot', 2)).toBe(botAvatarUrl(2))
    expect(avatarUrlFor('SamehTheBot', 3)).toBe(SAMEH_AVATAR_URL)
    const id = '0a0b0c0d-0000-0000-0000-000000000000'
    const human = { Human: { user_id: id, username: 'Ann', connected: true, avatar: { face: 99, color: 0 } } }
    // out of range: the id-based default is drawn instead
    expect(avatarUrlFor(human, 0)).toBe(avatarUrl(defaultAvatarFor(id)))
  })

  it('uses the avatar the snapshot carries when there is one', () => {
    const human = { Human: { user_id: 'x', username: 'Ann', connected: true, avatar: { face: 7, color: 2 } } }
    expect(avatarUrlFor(human, 0)).toBe(avatarUrl({ face: 7, color: 2 }))
  })

  it('the default follows the server rule: first byte mod 24, second byte mod 12', () => {
    expect(defaultAvatarFor('ff0a0000-0000-0000-0000-000000000000')).toEqual({ face: 255 % 24, color: 10 % 12 })
    expect(defaultAvatarFor('not-an-id')).toEqual({ face: 0, color: 0 })
  })

  it('isAvatarChoice is strict: ids in range, no other keys', () => {
    expect(isAvatarChoice({ face: 23, color: 11 })).toBe(true)
    for (const bad of [{ face: 24, color: 0 }, { face: 0, color: 12 }, { face: 1.5, color: 0 }, { face: 0, color: 0, url: 'x' }, { face: 0 }, null, 'x']) {
      expect(isAvatarChoice(bad)).toBe(false)
    }
  })
})

describe('guest avatar', () => {
  beforeEach(() => localStorage.clear())

  it('a guest choice survives a reload (stored under guest_avatar)', () => {
    expect(loadGuestAvatar()).toBeNull()
    saveGuestAvatar({ face: 9, color: 4 })
    expect(JSON.parse(localStorage.getItem(GUEST_AVATAR_KEY) ?? 'null')).toEqual({ face: 9, color: 4 })
    expect(loadGuestAvatar()).toEqual({ face: 9, color: 4 })
  })

  it('damaged or out-of-range storage is ignored', () => {
    localStorage.setItem(GUEST_AVATAR_KEY, '{nope')
    expect(loadGuestAvatar()).toBeNull()
    localStorage.setItem(GUEST_AVATAR_KEY, JSON.stringify({ face: 40, color: 1 }))
    expect(loadGuestAvatar()).toBeNull()
  })
})
