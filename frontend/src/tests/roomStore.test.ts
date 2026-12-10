import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { FakeTransport } from './fixtures/views'

const mockCreate = vi.fn()
const mockQuickJoin = vi.fn()
const mockStart = vi.fn()
const mockLeave = vi.fn()
const mockJoinRoom = vi.fn()

vi.mock('../lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(message: string, public code: string, public status: number) { super(message) }
  },
  api: {
    rooms: {
      start: (...a: unknown[]) => mockStart(...a),
      create: (...a: unknown[]) => mockCreate(...a),
      quickJoin: (...a: unknown[]) => mockQuickJoin(...a),
      leave: (...a: unknown[]) => mockLeave(...a),
      joinByRoomId: (...a: unknown[]) => mockJoinRoom(...a),
    },
  },
}))

const made = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('../transport/WsTransport', async () => {
  const { FakeTransport: Fake } = await import('./fixtures/views')
  class WsTransport extends Fake {
    constructor(public opts: { baseUrl: string; roomId: string; getToken: () => Promise<string | null> }) {
      super()
      Object.defineProperty(this, 'kind', { value: 'ws' })
      made.list.push(this)
    }
  }
  return { WsTransport }
})

import { useRoomStore, roomPhaseOf, waitForPendingLeave } from '../store/roomStore'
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

  it('enterRoom connects, remembers canStart, and is not the host', () => {
    useRoomStore.getState().enterRoom('club-room', { canStart: true })
    const s = useRoomStore.getState()
    expect(s.phase).toBe('joined')
    expect(s.roomId).toBe('club-room')
    expect(s.canStart).toBe(true)
    expect(s.isHost).toBe(false)
    expect(lastTransport().opts.roomId).toBe('club-room')
    useRoomStore.getState().enterRoom('other', { canStart: false })
    expect(useRoomStore.getState().canStart).toBe(false)
  })

  it('canStart is false by default and true for the creator', async () => {
    expect(useRoomStore.getState().canStart).toBe(false)
    mockCreate.mockResolvedValue(created())
    await useRoomStore.getState().createRoom({ is_private: true, turn_seconds: 15, username: 'Host' })
    expect(useRoomStore.getState().canStart).toBe(true)
  })

  it('startNow posts to the room; GAME_STARTED is fine, NOT_HOST is thrown', async () => {
    const { ApiError } = await import('../lib/api')
    useRoomStore.getState().enterRoom('r1', { canStart: true })
    mockStart.mockResolvedValueOnce({ started: true })
    await useRoomStore.getState().startNow()
    expect(mockStart).toHaveBeenCalledWith('r1', 'tok')
    mockStart.mockRejectedValueOnce(new ApiError('GAME_STARTED', 'GAME_STARTED', 409))
    await expect(useRoomStore.getState().startNow()).resolves.toBeUndefined()
    mockStart.mockRejectedValueOnce(new ApiError('forbidden', 'NOT_HOST', 403))
    await expect(useRoomStore.getState().startNow()).rejects.toMatchObject({ code: 'NOT_HOST' })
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

describe('starter rights survive a refresh and Back to your table', () => {
  beforeEach(() => { sessionStorage.clear(); useRoomStore.getState().reset(); made.list.length = 0 })

  it('enterRoom as starter is remembered; re-entering and resuming keep canStart', () => {
    useRoomStore.getState().enterRoom('club-1', { canStart: true })
    // "Back to your table" does not know who opened it
    useRoomStore.getState().enterRoom('club-1', { canStart: false })
    expect(useRoomStore.getState().canStart).toBe(true)
    // refresh
    useTableStore.getState().disconnect()
    useRoomStore.setState({ phase: 'idle', roomId: null, canStart: false })
    expect(useRoomStore.getState().resumeRoom()).toBe(true)
    expect(useRoomStore.getState().canStart).toBe(true)
  })

  it('other rooms and leaving never grant it', async () => {
    useRoomStore.getState().enterRoom('club-1', { canStart: true })
    useRoomStore.getState().enterRoom('club-2', { canStart: false })
    expect(useRoomStore.getState().canStart).toBe(false)
    useRoomStore.getState().enterRoom('club-1', { canStart: true })
    await useRoomStore.getState().leaveRoom()
    useRoomStore.getState().enterRoom('club-1', { canStart: false })
    expect(useRoomStore.getState().canStart).toBe(false)
  })
})

describe('weekly flag survives a refresh', () => {
  beforeEach(() => { sessionStorage.clear(); useRoomStore.getState().reset(); made.list.length = 0 })

  it('resumeRoom restores weekly for that room only; reset forgets it', () => {
    useRoomStore.getState().enterRoom('w1', { canStart: false, weekly: true })
    useTableStore.getState().disconnect()
    useRoomStore.setState({ phase: 'idle', roomId: null, weekly: false })
    expect(useRoomStore.getState().resumeRoom()).toBe(true)
    expect(useRoomStore.getState().weekly).toBe(true)
    useRoomStore.getState().reset()
    expect(sessionStorage.getItem('weekly_room_id')).toBeNull()
  })
})

describe('leaveRoom and the REST Leave', () => {
  const realToken = useAuthStore.getState().getFreshAccessToken
  beforeEach(() => {
    sessionStorage.clear(); useRoomStore.getState().reset(); made.list.length = 0
    mockLeave.mockReset().mockResolvedValue({ left: true }); mockJoinRoom.mockReset()
    useAuthStore.setState({ accessToken: 'tok', getFreshAccessToken: realToken })
  })

  it('a stored room id with no transport (cancelled search) sends no Leave', async () => {
    sessionStorage.setItem('active_room_id', 'stale')
    await useRoomStore.getState().leaveRoom()
    await Promise.resolve()
    expect(mockLeave).not.toHaveBeenCalled()
  })

  it('an open socket carries the Leave: no REST call', async () => {
    useRoomStore.getState().enterRoom('r1', { canStart: false })
    useTableStore.setState({ status: 'open' })
    await useRoomStore.getState().leaveRoom()
    await new Promise((r) => setTimeout(r, 0))
    expect(mockLeave).not.toHaveBeenCalled()
  })

  it('a socket that is not open falls back to REST', async () => {
    useRoomStore.getState().enterRoom('r1', { canStart: false })
    useTableStore.setState({ status: 'closed' })
    await useRoomStore.getState().leaveRoom()
    await waitForPendingLeave()
    expect(mockLeave).toHaveBeenCalledTimes(1)
    expect(mockLeave.mock.calls[0][0]).toBe('r1')
  })

  it('state is idle at once even if the token never arrives, and entering room B keeps B', async () => {
    useAuthStore.setState({ getFreshAccessToken: () => new Promise<string | null>(() => undefined) })
    useRoomStore.getState().enterRoom('r1', { canStart: false })
    useTableStore.setState({ status: 'closed' })
    await useRoomStore.getState().leaveRoom()
    expect(useRoomStore.getState().phase).toBe('idle')
    expect(sessionStorage.getItem('active_room_id')).toBeNull()
    useRoomStore.getState().enterRoom('r2', { canStart: false })
    await new Promise((r) => setTimeout(r, 10))
    expect(useRoomStore.getState().roomId).toBe('r2')
    expect(sessionStorage.getItem('active_room_id')).toBe('r2')
  })

  it('a join waits for the pending Leave', async () => {
    let release: () => void = () => undefined
    mockLeave.mockReturnValue(new Promise<{ left: boolean }>((r) => { release = () => r({ left: true }) }))
    mockJoinRoom.mockResolvedValue({ room_id: 'r2', slot: 1 })
    useRoomStore.getState().enterRoom('r1', { canStart: false })
    useTableStore.setState({ status: 'closed' })
    await useRoomStore.getState().leaveRoom()
    const join = useRoomStore.getState().joinByRoomId('r2', 'Ann')
    await new Promise((r) => setTimeout(r, 20))
    expect(mockJoinRoom).not.toHaveBeenCalled()
    release()
    await join
    expect(mockJoinRoom).toHaveBeenCalledTimes(1)
    expect(useRoomStore.getState().roomId).toBe('r2')
  })
})
