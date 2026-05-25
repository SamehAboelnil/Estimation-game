/**
 * WaitingRoomScreen — host-view tests.
 *
 * Uses the REAL roomStore (Zustand), seeded with setState before each test.
 * The WS client is mocked so we can capture the subscribe callback and push
 * fake server messages into it, exercising the full render → WS → store → re-render path.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { useRoomStore } from '../store/roomStore'
import WaitingRoomScreen from '../components/rooms/WaitingRoomScreen'
import type { WsMessage } from '../types/ws'

// ── Mock userStore so useUserStore(sel) receives a fake accessToken ───────────

vi.mock('../store/userStore', () => ({
  useUserStore: (sel: (s: unknown) => unknown) =>
    sel({ accessToken: 'mock-token', user: { username: 'Host' } }),
}))

// ── Mock wsClient — capture the subscribe callback so tests can push msgs ─────

type WsHandler = (msg: WsMessage) => void

// vi.hoisted ensures this ref is available when the mock factory runs (even at module init time)
const capturedRef = vi.hoisted(() => ({ current: null as WsHandler | null }))

vi.mock('../lib/ws', () => ({
  wsClient: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    subscribe: vi.fn((cb: WsHandler) => {
      capturedRef.current = cb
      return vi.fn() // returns the unsubscribe fn
    }),
  },
}))

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Seed the store so WaitingRoomScreen renders in the 'waiting' state for a host. */
function seedHostWaiting(overrides: Record<string, unknown> = {}) {
  useRoomStore.setState({
    phase: 'waiting',
    roomId: 'room-test-123',
    mySlot: 0,
    isHost: true,
    inviteCode: null,
    slots: [
      { type: 'Human', user_id: 'uid-host', username: 'Host' },
      { type: 'Empty' },
      { type: 'Empty' },
      { type: 'Empty' },
    ],
    startCountdown: null,
    ...overrides,
  })
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('WaitingRoomScreen — host view', () => {
  beforeEach(() => {
    useRoomStore.getState().reset()
    capturedRef.current = null
  })

  // ── Rendering ──────────────────────────────────────────────────────────────

  it('shows WAITING ROOM title when phase is waiting', () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)
    expect(screen.getByText('WAITING ROOM')).toBeTruthy()
  })

  it('shows 1 / 4 players joined on initial host render', () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)
    expect(screen.getByText(/1 \/ 4 players joined/)).toBeTruthy()
  })

  it('shows YOU · HOST label in slot 0', () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)
    expect(screen.getByText('YOU · HOST')).toBeTruthy()
  })

  it('shows 3 WAITING placeholders for empty slots', () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)
    const waitingLabels = screen.getAllByText('WAITING')
    expect(waitingLabels.length).toBe(3)
  })

  it('shows LEAVE ROOM button when waiting', () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)
    expect(screen.getByText('LEAVE ROOM')).toBeTruthy()
  })

  // ── Invite code ────────────────────────────────────────────────────────────

  it('shows invite code section for private room', () => {
    seedHostWaiting({ inviteCode: 'K7X-92M' })
    render(<WaitingRoomScreen />)
    expect(screen.getByText('K7X-92M')).toBeTruthy()
    expect(screen.getByText(/SHARE THIS CODE WITH FRIENDS/i)).toBeTruthy()
  })

  it('hides invite code section for public room', () => {
    seedHostWaiting({ inviteCode: null })
    render(<WaitingRoomScreen />)
    expect(screen.queryByText(/SHARE THIS CODE/i)).toBeNull()
  })

  it('copy button shows check mark after click', async () => {
    // jsdom does not implement clipboard — provide a no-op mock.
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })

    seedHostWaiting({ inviteCode: 'ABC-123' })
    render(<WaitingRoomScreen />)

    fireEvent.click(screen.getByRole('button', { name: /📋/ }))
    await waitFor(() => expect(screen.getByText('✓')).toBeTruthy())
  })

  // ── WS events → UI updates ─────────────────────────────────────────────────

  it('slot fills when PlayerJoinedRoom message arrives', async () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)

    expect(screen.getAllByText('WAITING').length).toBe(3)

    act(() => {
      capturedRef.current!({
        type: 'PlayerJoinedRoom',
        payload: { room_id: 'room-test-123', slot: 1, user_id: 'uid-2', username: 'Player2' },
      } as WsMessage)
    })

    await waitFor(() => {
      expect(screen.getByText('Player2')).toBeTruthy()
    })
    // Now 2 / 4 players
    expect(screen.getByText(/2 \/ 4 players joined/)).toBeTruthy()
  })

  it('slot empties when PlayerLeftRoom message arrives', async () => {
    seedHostWaiting({
      slots: [
        { type: 'Human', user_id: 'uid-host', username: 'Host' },
        { type: 'Human', user_id: 'uid-2', username: 'Player2' },
        { type: 'Empty' },
        { type: 'Empty' },
      ],
    })
    render(<WaitingRoomScreen />)

    expect(screen.getByText('Player2')).toBeTruthy()

    act(() => {
      capturedRef.current!({
        type: 'PlayerLeftRoom',
        payload: { room_id: 'room-test-123', slot: 1 },
      } as WsMessage)
    })

    await waitFor(() => {
      expect(screen.queryByText('Player2')).toBeNull()
    })
  })

  it('transitions to GAME STARTING when RoomStarting message arrives', async () => {
    seedHostWaiting({
      slots: [
        { type: 'Human', user_id: 'u1', username: 'P1' },
        { type: 'Human', user_id: 'u2', username: 'P2' },
        { type: 'Human', user_id: 'u3', username: 'P3' },
        { type: 'Human', user_id: 'u4', username: 'P4' },
      ],
    })
    render(<WaitingRoomScreen />)

    act(() => {
      capturedRef.current!({
        type: 'RoomStarting',
        payload: { room_id: 'room-test-123', countdown_seconds: 3 },
      } as WsMessage)
    })

    await waitFor(() => {
      expect(screen.getByText('GAME STARTING')).toBeTruthy()
    })
    expect(screen.getByText(/Starting in/)).toBeTruthy()
    // LEAVE ROOM is hidden during countdown
    expect(screen.queryByText('LEAVE ROOM')).toBeNull()
  })

  it('updates all 4 slots when RoomState message arrives', async () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)

    act(() => {
      capturedRef.current!({
        type: 'RoomState',
        payload: {
          room_id: 'room-test-123',
          status: 'Waiting',
          invite_code: null,
          slots: [
            { type: 'Human', user_id: 'u1', username: 'Alice' },
            { type: 'Human', user_id: 'u2', username: 'Bob' },
            { type: 'Human', user_id: 'u3', username: 'Carol' },
            { type: 'Empty' },
          ],
        },
      } as WsMessage)
    })

    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeTruthy()
      expect(screen.getByText('Bob')).toBeTruthy()
      expect(screen.getByText('Carol')).toBeTruthy()
    })
    expect(screen.getByText(/3 \/ 4 players joined/)).toBeTruthy()
  })

  // ── Leave button ───────────────────────────────────────────────────────────

  it('LEAVE ROOM button calls setShowExitConfirm(true)', () => {
    seedHostWaiting()
    render(<WaitingRoomScreen />)

    fireEvent.click(screen.getByText('LEAVE ROOM'))
    expect(useRoomStore.getState().showExitConfirm).toBe(true)
  })
})
