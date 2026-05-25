import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── api mock ──────────────────────────────────────────────────────────────────

const mockCreate = vi.fn()

vi.mock('../lib/api', () => ({
  api: {
    rooms: {
      create: (...args: unknown[]) => mockCreate(...args),
    },
  },
}))

vi.mock('../lib/ws', () => ({
  wsClient: { connect: vi.fn(), disconnect: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
}))

// Import after mocks are set up
import { useRoomStore } from '../store/roomStore'

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('roomStore', () => {
  beforeEach(() => {
    useRoomStore.getState().reset()
    mockCreate.mockReset()
  })

  it('navigateToCreateGame sets phase to create_game', () => {
    useRoomStore.getState().navigateToCreateGame()
    expect(useRoomStore.getState().phase).toBe('create_game')
  })

  it('createRoom stores room_id, invite_code, turn_seconds from API response', async () => {
    mockCreate.mockResolvedValue({
      room_id: 'abc-123',
      invite_code: 'XYZ-456',
      turn_seconds: 15,
      is_private: true,
      status: 'waiting',
      slot: 0,
    })

    await useRoomStore.getState().createRoom({
      is_private: true,
      turn_seconds: 15,
      username: 'Host',
    })

    const state = useRoomStore.getState()
    expect(state.phase).toBe('waiting')
    expect(state.roomId).toBe('abc-123')
    expect(state.inviteCode).toBe('XYZ-456')
    expect(state.turnSeconds).toBe(15)
    expect(state.isHost).toBe(true)
  })

  it('phase transitions: idle → create_game → waiting on success', async () => {
    mockCreate.mockResolvedValue({
      room_id: 'room-1',
      invite_code: null,
      turn_seconds: 10,
      is_private: false,
      status: 'waiting',
      slot: 0,
    })

    expect(useRoomStore.getState().phase).toBe('idle')
    useRoomStore.getState().navigateToCreateGame()
    expect(useRoomStore.getState().phase).toBe('create_game')

    await useRoomStore.getState().createRoom({
      is_private: false,
      turn_seconds: 10,
      username: 'Host',
    })
    expect(useRoomStore.getState().phase).toBe('waiting')
  })

  it('createRoom throws and sets errorMessage on API failure, phase unchanged', async () => {
    mockCreate.mockRejectedValue(new Error('server down'))

    // Start from create_game phase (as it would be in real usage)
    useRoomStore.getState().navigateToCreateGame()
    expect(useRoomStore.getState().phase).toBe('create_game')

    await expect(
      useRoomStore.getState().createRoom({ is_private: false, turn_seconds: 10, username: 'Host' }),
    ).rejects.toThrow('server down')

    expect(useRoomStore.getState().errorMessage).toBe('server down')
    // Phase must remain create_game — CreateGameScreen stays visible
    expect(useRoomStore.getState().phase).toBe('create_game')
  })
})
