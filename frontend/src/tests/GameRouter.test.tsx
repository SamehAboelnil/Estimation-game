import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { GameRouter } from '../components/GameRouter'

// ── mock stores ───────────────────────────────────────────────────────────────

const mockRoomStore = {
  phase: 'waiting' as string,
  inviteCode: null as string | null,
  startCountdown: null as number | null,
  isHost: false,
  showInvitePanel: false,
  setShowInvitePanel: vi.fn(),
  mySlot: 0 as number | null,
  slots: [
    { type: 'Human', user_id: 'u1', username: 'You' },
    { type: 'Human', user_id: 'u2', username: 'Ahmad' },
    { type: 'Human', user_id: 'u3', username: 'Sara' },
    { type: 'Human', user_id: 'u4', username: 'Omar' },
  ],
  roomId: 'room-123',
}

const mockGameStore = {
  uiPhase: 'start' as string,
  dealingSecondsRemaining: 10,
  trumpSuitIdx: null as number | null,
  trumpName: null as string | null,
  winnerBid: null as number | null,
  turnSeconds: 10,
  roundResults: [] as unknown[],
  isOver: false,
  isSaaydeh: false,
  finalResults: null as { scores: number[]; winnerPosition: number } | null,
  playerNames: ['You', 'Ahmad', 'Sara', 'Omar'],
  myPosition: 0,
  myBidPlaced: false,
  bidDisplays: [null, null, null, null] as (null | { type: string })[],
  gameState: null as null | { current_player: number; scores: number[]; tricks_won: number[]; players: unknown[]; round_number: number },
  startNextRound: vi.fn(),
  confirmBid: vi.fn(),
  raiseBid: vi.fn(),
  submitEstimation: vi.fn(),
  setGameState: vi.fn(),
  setOnlineMode: vi.fn(),
}

vi.mock('../store/roomStore', () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useRoomStore: (selector: (s: typeof mockRoomStore) => any) => selector(mockRoomStore),
}))

vi.mock('../store/gameStore', () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useGameStore: (selector: (s: typeof mockGameStore) => any) => selector(mockGameStore),
}))

vi.mock('../store/authStore', () => ({
  useAuthStore: (selector: (s: { accessToken: string | null }) => unknown) =>
    selector({ accessToken: 'test-token' }),
}))

vi.mock('../lib/ws', () => ({
  wsClient: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
    send: vi.fn(),
  },
}))

// Stub motion/react to avoid animation issues in tests
vi.mock('motion/react', () => ({
  motion: {
    div: ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => <div {...rest}>{children}</div>,
  },
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

// ── helpers ───────────────────────────────────────────────────────────────────

function renderRouter() {
  return render(
    <MemoryRouter>
      <div style={{ width: 800, height: 600 }}>
        <GameRouter />
      </div>
    </MemoryRouter>
  )
}

beforeEach(() => {
  mockRoomStore.phase = 'waiting'
  mockRoomStore.inviteCode = null
  mockRoomStore.startCountdown = null
  mockRoomStore.isHost = false
  mockRoomStore.showInvitePanel = false
  mockGameStore.uiPhase = 'start'
  mockGameStore.dealingSecondsRemaining = 10
  mockGameStore.trumpSuitIdx = null
  mockGameStore.trumpName = null
  mockGameStore.winnerBid = null
  mockGameStore.roundResults = []
  mockGameStore.isOver = false
  mockGameStore.isSaaydeh = false
  mockGameStore.finalResults = null
  mockGameStore.myBidPlaced = false
  mockGameStore.gameState = null
})

// ── tests ─────────────────────────────────────────────────────────────────────

describe('GameRouter', () => {
  it('shows_WaitingTable_when_roomPhase_waiting', () => {
    mockRoomStore.phase = 'waiting'
    renderRouter()
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
  })

  it('shows_InviteTable_when_showInvitePanel_true', () => {
    mockRoomStore.phase = 'waiting'
    mockRoomStore.isHost = true
    renderRouter()
    expect(screen.queryByTestId('waiting-table')).toBeNull()
    // InviteTable shows invite friends heading
    expect(screen.getByText('Invite Friends')).toBeTruthy()
  })

  it('shows_DashCallTable_when_gamePhase_dash', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'dash'
    renderRouter()
    expect(screen.getByTestId('dash-call-table')).toBeTruthy()
  })

  it('shows_BiddingTable_when_gamePhase_bidding', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'bidding'
    mockGameStore.myBidPlaced = false
    mockGameStore.gameState = { current_player: 0, scores: [0, 0, 0, 0], tricks_won: [0, 0, 0, 0], players: [{}, {}, {}, {}], round_number: 1 }
    renderRouter()
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
  })

  it('shows_WinnerConfirmModal_over_BiddingTable_when_winnerConfirm', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'winnerConfirm'
    mockGameStore.winnerBid = 5
    renderRouter()
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
    expect(screen.getByTestId('winner-confirm-modal')).toBeTruthy()
  })

  it('shows_EstimationModal_over_BiddingTable_when_estimation', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'estimation'
    mockGameStore.winnerBid = 6
    renderRouter()
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
    expect(screen.getByTestId('estimation-modal')).toBeTruthy()
  })

  it('shows_PlayingTable_when_gamePhase_playing', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'playing'
    renderRouter()
    expect(screen.getByTestId('playing-table')).toBeTruthy()
  })

  it('shows_RoundEndScoreboard_when_gamePhase_roundEnd', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'roundEnd'
    renderRouter()
    expect(screen.getByTestId('round-end-scoreboard')).toBeTruthy()
  })

  it('shows_GameEndScoreboard_when_gamePhase_gameEnd', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'gameEnd'
    mockGameStore.finalResults = { scores: [10, 20, 30, 40], winnerPosition: 3 }
    renderRouter()
    expect(screen.getByTestId('game-end-scoreboard')).toBeTruthy()
  })

  it('shows_CountdownOverlay_over_WaitingTable_when_starting', () => {
    mockRoomStore.phase = 'starting'
    mockRoomStore.startCountdown = 3
    renderRouter()
    expect(screen.getByTestId('waiting-table')).toBeTruthy()
    expect(screen.getByTestId('countdown-overlay')).toBeTruthy()
  })

  it('shows_DealingScreen_over_PlayingTable_when_dealing', () => {
    mockRoomStore.phase = 'in_game'
    mockGameStore.uiPhase = 'dealing'
    mockGameStore.dealingSecondsRemaining = 8
    renderRouter()
    expect(screen.getByTestId('playing-table')).toBeTruthy()
    expect(screen.getByTestId('dealing-screen')).toBeTruthy()
  })
})
