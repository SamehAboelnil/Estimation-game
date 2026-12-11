import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { REMEMBERED_ROOM_KEY, REMEMBERED_ROOM_MAX_MS, adoptRememberedRoom, rememberedRoomId, useRoomStore } from '../store/roomStore'
import { useAuthStore } from '../store/authStore'
import { useTableStore } from '../store/tableStore'
import { resumeAudio } from '../lib/sounds'
import { vi } from 'vitest'

const put = (o: object): void => localStorage.setItem(REMEMBERED_ROOM_KEY, JSON.stringify(o))

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
})
afterEach(() => {
  useAuthStore.setState({ user: null })
  vi.unstubAllGlobals()
})

describe('remembered room (MOBILE1 P2)', () => {
  it('is offered only for the same user, when this tab has none, and under 2 h old', () => {
    const now = 1_000_000_000
    put({ roomId: 'r1', userId: 'u1', at: now - 1000 })
    expect(rememberedRoomId('u1', now)).toBe('r1')
    expect(rememberedRoomId('u2', now)).toBeNull()
    expect(rememberedRoomId(undefined, now)).toBeNull()
    put({ roomId: 'r1', userId: 'u1', at: now - REMEMBERED_ROOM_MAX_MS })
    expect(rememberedRoomId('u1', now)).toBeNull()
    put({ roomId: 'r1', userId: 'u1', at: now - 1000 })
    sessionStorage.setItem('active_room_id', 'other')
    expect(rememberedRoomId('u1', now)).toBeNull()
  })

  it('ignores damaged records', () => {
    localStorage.setItem(REMEMBERED_ROOM_KEY, '{nope')
    expect(rememberedRoomId('u1')).toBeNull()
    put({ roomId: 5, userId: 'u1', at: Date.now() })
    expect(rememberedRoomId('u1')).toBeNull()
  })

  it('adopting makes it this tab\'s room; Leave and NOT_IN_ROOM clear it', async () => {
    useAuthStore.setState({ user: { id: 'u1', username: 'n' } as never })
    put({ roomId: 'r9', userId: 'u1', at: Date.now() })
    expect(adoptRememberedRoom('u1')).toBe('r9')
    expect(sessionStorage.getItem('active_room_id')).toBe('r9')
    await useRoomStore.getState().leaveRoom()
    expect(localStorage.getItem(REMEMBERED_ROOM_KEY)).toBeNull()

    put({ roomId: 'r9', userId: 'u1', at: Date.now() })
    sessionStorage.setItem('active_room_id', 'r9')
    useTableStore.setState({ error: { code: 'NOT_IN_ROOM', message: 'x' } as never })
    expect(localStorage.getItem(REMEMBERED_ROOM_KEY)).toBeNull()
    useTableStore.setState({ error: null })
  })

  it('NOT_IN_ROOM for another room keeps this record', () => {
    put({ roomId: 'r2', userId: 'u1', at: Date.now() })
    sessionStorage.setItem('active_room_id', 'r1')
    useTableStore.setState({ error: { code: 'NOT_IN_ROOM', message: 'x' } as never })
    expect(localStorage.getItem(REMEMBERED_ROOM_KEY)).not.toBeNull()
    useTableStore.setState({ error: null })
  })

  it('reset with no active room keeps the record; leaving r1 keeps r2\'s', async () => {
    useAuthStore.setState({ user: { id: 'u1', username: 'n' } as never })
    put({ roomId: 'r2', userId: 'u1', at: Date.now() })
    useRoomStore.getState().reset()
    expect(localStorage.getItem(REMEMBERED_ROOM_KEY)).not.toBeNull()
    sessionStorage.setItem('active_room_id', 'r1')
    await useRoomStore.getState().leaveRoom()
    expect(JSON.parse(localStorage.getItem(REMEMBERED_ROOM_KEY) ?? '{}').roomId).toBe('r2')
  })

  it('a weekly record survives adopt: resumeRoom gives weekly', () => {
    useAuthStore.setState({ user: { id: 'u1', username: 'n' } as never })
    put({ roomId: 'w1', userId: 'u1', at: Date.now(), weekly: true })
    expect(adoptRememberedRoom('u1')).toBe('w1')
    expect(JSON.parse(localStorage.getItem(REMEMBERED_ROOM_KEY) ?? '{}').weekly).toBe(true)
    useTableStore.setState({ transport: null })
    expect(useRoomStore.getState().resumeRoom()).toBe(true)
    expect(useRoomStore.getState().weekly).toBe(true)
    useRoomStore.getState().reset()
  })
})

describe('resumeAudio', () => {
  it('resumes a context in any state but running (iOS "interrupted")', () => {
    const resume = vi.fn(() => Promise.resolve())
    class Ctx { state = 'interrupted'; resume = resume }
    vi.stubGlobal('AudioContext', Ctx)
    resumeAudio()
    expect(resume).toHaveBeenCalledTimes(1)
  })
})
