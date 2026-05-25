import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { GameController } from '../components/GameController'

// ── mock stores ───────────────────────────────────────────────────────────────

const mockRoomStore = {
  phase: 'waiting' as string,
  inviteCode: null as string | null,
}

const mockGameStore = {
  uiPhase: 'start' as string,
  bidDisplays: [null, null, null, null],
  gameState: null,
  submitPass: vi.fn().mockResolvedValue(undefined),
  submitBid: vi.fn().mockResolvedValue(undefined),
  setDashDecision: vi.fn(),
  beginDashPhase: vi.fn(),
}

vi.mock('../store/roomStore', () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useRoomStore: (selector: (s: typeof mockRoomStore) => any) => selector(mockRoomStore),
}))

vi.mock('../store/gameStore', () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useGameStore: (selector: (s: typeof mockGameStore) => any) => selector(mockGameStore),
}))

// ── helpers ───────────────────────────────────────────────────────────────────

function renderController() {
  return render(
    <MemoryRouter>
      <div style={{ width: 800, height: 600 }}>
        <GameController />
      </div>
    </MemoryRouter>
  )
}

beforeEach(() => {
  mockRoomStore.phase = 'waiting'
  mockGameStore.uiPhase = 'start'
})

// ── tests ─────────────────────────────────────────────────────────────────────

describe('GameController', () => {
  it('renders WaitingTable when roomPhase is waiting', () => {
    mockRoomStore.phase = 'waiting'
    renderController()
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
  })

  it('renders WaitingTable when roomPhase is starting', () => {
    mockRoomStore.phase = 'starting'
    renderController()
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
  })

  it('renders DashCallTable when roomPhase is in_game and uiPhase is dash', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'dash'
    renderController()
    expect(screen.getByTestId('dash-call-table')).toBeTruthy()
  })

  it('renders BiddingTable when roomPhase is in_game and uiPhase is bidding', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'bidding'
    renderController()
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
  })

  it('renders BiddingTable when uiPhase is winnerConfirm', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'winnerConfirm'
    renderController()
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
  })

  it('renders BiddingTable when uiPhase is estimation', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'estimation'
    renderController()
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
  })

  it('renders PlayingTable when roomPhase is in_game and uiPhase is playing', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'playing'
    renderController()
    expect(screen.getByTestId('playing-table')).toBeTruthy()
  })

  it('falls back to GameTable when roomPhase is in_game and uiPhase is dealing', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'dealing'
    renderController()
    expect(screen.queryByTestId('waiting-table')).toBeNull()
    expect(screen.queryByTestId('dash-call-table')).toBeNull()
    expect(screen.queryByTestId('bidding-table')).toBeNull()
    expect(screen.queryByTestId('playing-table')).toBeNull()
  })

  it('falls back to GameTable when roomPhase is in_game and uiPhase is roundEnd', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'roundEnd'
    renderController()
    expect(screen.queryByTestId('waiting-table')).toBeNull()
    expect(screen.queryByTestId('dash-call-table')).toBeNull()
  })

  it('renders GameTable as fallback when roomPhase is not recognized', () => {
    mockRoomStore.phase = 'error'
    renderController()
    expect(screen.queryByTestId('waiting-table')).toBeNull()
    expect(screen.queryByTestId('dash-call-table')).toBeNull()
  })

  it('InviteTable is not shown by default in waiting state', () => {
    mockRoomStore.phase = 'waiting'
    renderController()
    expect(screen.queryByText('Invite Friends')).toBeNull()
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
  })
})
