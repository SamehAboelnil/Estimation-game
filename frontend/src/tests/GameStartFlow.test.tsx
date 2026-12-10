/**
 * Integration test: "Start Game" button flow.
 *
 * Uses the REAL roomStore (Zustand) — only the external API call is mocked.
 * Verifies that clicking "Start Game" in CreateGameScreen:
 *   1. Calls POST /rooms with the correct options.
 *   2. Transitions the room store to the joined phase (waiting derived from RoomState).
 *   3. Stores the room_id, invite_code, and turn_seconds from the API response.
 *
 * This mirrors what the app does at runtime: once phase becomes 'waiting',
 * App.tsx renders WaitingRoomScreen — i.e., the game room is live.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useRoomStore } from '../store/roomStore'
import CreateGameScreen from '../components/screens/CreateGameScreen'

// ── Mock only the external API call ──────────────────────────────────────────

const mockCreate = vi.fn()

vi.mock('../lib/api', () => ({
  api: {
    rooms: {
      create: (...args: unknown[]) => mockCreate(...args),
    },
  },
}))

vi.mock('../transport/WsTransport', () => ({ WsTransport: class { open() {} close() {} send() {} onMessage() { return () => {} } onStatus() { return () => {} } } }))
vi.mock('../store/authStore', () => {
  const state = { user: { username: 'Player1' }, accessToken: 'test-token', getFreshAccessToken: () => Promise.resolve('test-token') }
  const useAuthStore = (sel: (s: typeof state) => unknown) => sel(state)
  useAuthStore.getState = () => state
  return { useAuthStore }
})

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Renders CreateGameScreen after navigating the store to create_game phase. */
function renderCreateGameScreen() {
  useRoomStore.getState().navigateToCreateGame()
  return render(
    <CreateGameScreen onBack={vi.fn()} />,
  )
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GameStartFlow integration', () => {
  beforeEach(() => {
    useRoomStore.getState().reset()
    mockCreate.mockReset()
  })

  it('Start Game creates a public room and transitions store to waiting phase', async () => {
    mockCreate.mockResolvedValue({
      room_id: 'room-abc-123',
      invite_code: null,
      is_private: false,
      turn_seconds: 10,
      status: 'waiting',
      slot: 0,
    })

    renderCreateGameScreen()
    fireEvent.click(screen.getByText(/START GAME/))

    await waitFor(() => {
      expect(useRoomStore.getState().phase).toBe('joined')
    })

    const state = useRoomStore.getState()
    expect(state.roomId).toBe('room-abc-123')
    expect(state.isHost).toBe(true)
    expect(state.inviteCode).toBeNull()
    expect(state.turnSeconds).toBe(10)
  })

  it('Start Game creates a private room and stores invite code', async () => {
    mockCreate.mockResolvedValue({
      room_id: 'room-private-456',
      invite_code: 'ABC-123',
      is_private: true,
      turn_seconds: 15,
      status: 'waiting',
      slot: 0,
    })

    renderCreateGameScreen()

    // Toggle to Private
    fireEvent.click(screen.getByTestId('visibility-toggle'))

    // Change time to 15s
    fireEvent.click(screen.getByTestId('time-increase'))
    expect(screen.getByTestId('time-value').textContent).toContain('15')

    fireEvent.click(screen.getByText(/START GAME/))

    await waitFor(() => {
      expect(useRoomStore.getState().phase).toBe('joined')
    })

    const state = useRoomStore.getState()
    expect(state.roomId).toBe('room-private-456')
    expect(state.inviteCode).toBe('ABC-123')
    expect(state.turnSeconds).toBe(15)
    expect(state.isHost).toBe(true)

    // createRoom must have been called with is_private:true and turn_seconds:15
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ is_private: true, turn_seconds: 15 }),
      'test-token',
    )
  })

  it('API failure shows error and phase stays at create_game', async () => {
    mockCreate.mockRejectedValue(new Error('server unavailable'))

    renderCreateGameScreen()
    expect(useRoomStore.getState().phase).toBe('create_game')

    fireEvent.click(screen.getByText(/START GAME/))

    await waitFor(() => {
      expect(screen.getByText(/Failed to create room/)).toBeTruthy()
    })

    // Phase must NOT change — user stays on CreateGameScreen
    expect(useRoomStore.getState().phase).toBe('create_game')
    // Store records the error for debugging
    expect(useRoomStore.getState().errorMessage).toBe('server unavailable')
  })

  it('phase is idle before navigating, create_game during setup, waiting after game created', async () => {
    mockCreate.mockResolvedValue({
      room_id: 'room-xyz',
      invite_code: null,
      is_private: false,
      turn_seconds: 10,
      status: 'waiting',
      slot: 0,
    })

    // Confirm clean slate
    expect(useRoomStore.getState().phase).toBe('idle')

    useRoomStore.getState().navigateToCreateGame()
    expect(useRoomStore.getState().phase).toBe('create_game')

    render(<CreateGameScreen onBack={vi.fn()} />)
    fireEvent.click(screen.getByText(/START GAME/))

    await waitFor(() => {
      expect(useRoomStore.getState().phase).toBe('joined')
    })
  })
})
