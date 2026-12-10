import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { FakeTransport } from './fixtures/views'

const mockCreate = vi.fn()
const mockQuickJoin = vi.fn()

vi.mock('../lib/api', () => ({
  api: {
    rooms: {
      create: (...a: unknown[]) => mockCreate(...a),
      quickJoin: (...a: unknown[]) => mockQuickJoin(...a),
      leave: vi.fn().mockResolvedValue({ left: true }),
    },
  },
}))

const made = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('../transport/WsTransport', async () => {
  const { FakeTransport: Fake } = await import('./fixtures/views')
  class WsTransport extends Fake {
    constructor(public opts: { baseUrl: string; roomId: string; getToken: () => Promise<string | null> }) {
      super()
      made.list.push(this)
    }
  }
  return { WsTransport }
})

import { useRoomStore, roomPhaseOf } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import { useAuthStore } from '../store/authStore'
import { makeRoom } from './fixtures/views'

type Made = FakeTransport & { opts: { roomId: string; getToken: () => Promise<string | null> } }
const lastTransport = () => made.list[made.list.length - 1] as Made

const created = (over: Record<string, unknown> = {}) => ({
  room_id: 'abc-123', invite_code: 'XYZ-456', turn_seconds: 15, is_private: true, status: 'waiting', slot: 0, ...over,
})

describe('roomStore', () => {
  beforeEach(() => {
    useRoomStore.getState().reset()
    mockCreate.mockReset()
    mockQuickJoin.mockReset()
    made.list.length = 0
    useAuthStore.setState({ accessToken: 'tok' })
  })

  it('navigateToCreateGame sets phase to create_game', () => {
    useRoomStore.getState().navigateToCreateGame()
    expect(useRoomStore.getState().phase).toBe('create_game')
  })

  it('createRoom stores REST fields and connects tableStore through a WsTransport', async () => {
    mockCreate.mockResolvedValue(created())
    await useRoomStore.getState().createRoom({ is_private: true, turn_seconds: 15, username: 'Host' })
    const s = useRoomStore.getState()
    expect(s.phase).toBe('joined')
    expect(s.roomId).toBe('abc-123')
    expect(s.inviteCode).toBe('XYZ-456')
    expect(s.turnSeconds).toBe(15)
    expect(s.isHost).toBe(true)
    expect(made.list).toHaveLength(1)
    expect(lastTransport().opts.roomId).toBe('abc-123')
    expect(await lastTransport().opts.getToken()).toBe('tok')
    expect(lastTransport().opened).toBe(true)
    expect(useTableStore.getState().transport).toBe(lastTransport())
  })

  it('createRoom failure sets errorMessage, keeps the phase and connects nothing', async () => {
    mockCreate.mockRejectedValue(new Error('server down'))
    useRoomStore.getState().navigateToCreateGame()
    await expect(
      useRoomStore.getState().createRoom({ is_private: false, turn_seconds: 10, username: 'Host' }),
    ).rejects.toThrow('server down')
    expect(useRoomStore.getState().errorMessage).toBe('server down')
    expect(useRoomStore.getState().phase).toBe('create_game')
    expect(made.list).toHaveLength(0)
  })

  it('quickJoin success connects; failure goes to the error phase', async () => {
    mockQuickJoin.mockResolvedValueOnce({ room_id: 'q1', slot: 2, invite_code: null })
    await useRoomStore.getState().quickJoin('Ann')
    expect(useRoomStore.getState().phase).toBe('joined')
    expect(useRoomStore.getState().mySlot).toBe(2)
    expect(lastTransport().opts.roomId).toBe('q1')

    useRoomStore.getState().reset()
    mockQuickJoin.mockRejectedValueOnce(new Error('nope'))
    await useRoomStore.getState().quickJoin('Ann')
    expect(useRoomStore.getState().phase).toBe('error')
    expect(useRoomStore.getState().errorMessage).toBe('nope')
  })

  it('roomPhaseOf derives waiting/starting/in_game from the server room status', () => {
    expect(roomPhaseOf('joined', null)).toBe('waiting')
    expect(roomPhaseOf('joined', 'Waiting')).toBe('waiting')
    expect(roomPhaseOf('joined', 'Starting')).toBe('starting')
    expect(roomPhaseOf('joined', 'InProgress')).toBe('in_game')
    expect(roomPhaseOf('joined', 'Finished')).toBe('in_game')
    expect(roomPhaseOf('searching', 'InProgress')).toBe('searching')
    expect(roomPhaseOf('error', null)).toBe('error')
  })

  it('leaveRoom sends Leave, drops the transport and returns to idle', async () => {
    mockCreate.mockResolvedValue(created())
    await useRoomStore.getState().createRoom({ is_private: true, turn_seconds: 10, username: 'Host' })
    const t = lastTransport()
    useTableStore.getState().ingest({ type: 'RoomState', payload: makeRoom('Waiting') })
    await useRoomStore.getState().leaveRoom()
    expect(t.sent).toEqual([{ type: 'Leave' }])
    expect(t.closed).toBe(true)
    expect(useRoomStore.getState().phase).toBe('idle')
    expect(useTableStore.getState().room).toBeNull()
  })
})

describe('resume after a page refresh (#12)', () => {
  beforeEach(() => {
    sessionStorage.clear()
    useRoomStore.getState().reset()
    useAuthStore.setState({ accessToken: 'tok-9' })
    made.list.length = 0
  })

  it('remembers the room on connect and reconnects to it once, with the current token', async () => {
    mockCreate.mockResolvedValue(created())
    await useRoomStore.getState().createRoom({ is_private: false, turn_seconds: 10, username: 'Ann' })
    expect(sessionStorage.getItem('active_room_id')).toBe('abc-123')

    // Simulate the reload: transport and room store are gone, sessionStorage survives.
    useTableStore.getState().disconnect()
    useRoomStore.setState({ phase: 'idle', roomId: null })
    made.list.length = 0
    expect(useRoomStore.getState().resumeRoom()).toBe(true)
    expect(made.list).toHaveLength(1)
    expect(lastTransport().opts.roomId).toBe('abc-123')
    expect(await lastTransport().opts.getToken()).toBe('tok-9')
    // A second call (StrictMode) finds a transport and does nothing.
    expect(useRoomStore.getState().resumeRoom()).toBe(false)
    expect(made.list).toHaveLength(1)
  })

  it('has nothing to resume without a remembered room, and leaving forgets it', async () => {
    expect(useRoomStore.getState().resumeRoom()).toBe(false)
    mockCreate.mockResolvedValue(created())
    await useRoomStore.getState().createRoom({ is_private: false, turn_seconds: 10, username: 'Ann' })
    await useRoomStore.getState().leaveRoom()
    expect(sessionStorage.getItem('active_room_id')).toBeNull()
  })
})
