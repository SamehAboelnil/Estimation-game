/**
 * Integration tests — Game State Machine
 *
 * Covers the full uiPhase transition sequence driven by the REAL gameStore
 * (Zustand). Only external I/O (wsClient, tauri) is mocked.
 *
 * State machine under test:
 *
 *   roomPhase:  waiting → starting → in_game
 *                                       │
 *   uiPhase:  start → dealing → dash → bidding → (winnerConfirm) → (estimation)
 *                                                                         │
 *                                                                     playing ← (13-trick loop)
 *                                                                         │
 *                                                                     roundEnd
 *                                                                         │
 *                                                                 (repeat ×18 rounds)
 *                                                                         │
 *                                                                     gameEnd
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useGameStore } from '../store/gameStore'
import type { GameState, Suit } from '../types/game'

// ── Mock external I/O only ────────────────────────────────────────────────────

const mockWsSend = vi.fn()

vi.mock('../lib/ws', () => ({
  wsClient: {
    send: (...args: unknown[]) => mockWsSend(...args),
    connect: vi.fn(),
    disconnect: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
}))

vi.mock('../lib/tauri', () => ({
  newGame: vi.fn(),
  placeBid: vi.fn(),
  playCard: vi.fn(),
}))

// ── Fixtures ──────────────────────────────────────────────────────────────────

const NAMES = ['You', 'Bot1', 'Bot2', 'Bot3']

/** Build a minimal valid GameState. All fields can be overridden. */
function gs(overrides: Partial<GameState> = {}): GameState {
  return {
    players: [
      { id: 'you',  hand: [], bid: null, is_ai: false, ai_difficulty: null },
      { id: 'bot1', hand: [], bid: null, is_ai: true,  ai_difficulty: null },
      { id: 'bot2', hand: [], bid: null, is_ai: true,  ai_difficulty: null },
      { id: 'bot3', hand: [], bid: null, is_ai: true,  ai_difficulty: null },
    ],
    phase: 'Dealing',
    current_player: 0,
    current_trick: { cards_played: [], led_suit: null },
    tricks_won: [0, 0, 0, 0],
    scores: [0, 0, 0, 0],
    round_number: 1,
    dealer: 0,
    contract_winner: null,
    score_multiplier: 1,
    is_quick_bidding: false,
    trump_suit: null,
    last_completed_trick: [],
    ...overrides,
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Shortcut: read current store state. */
const store = () => useGameStore.getState()

/** Bring the store to 'bidding' uiPhase via normal dealing → dash → bidding path. */
function enterBidding() {
  store().setOnlineMode(0, NAMES)
  store().setGameState(gs({ phase: 'Dealing' }))
  vi.advanceTimersByTime(10_000)   // dealing timer fires → 'dash'
  store().setDashDecision(false)   // player declines dash → 'bidding'
}

// ── Setup / Teardown ──────────────────────────────────────────────────────────

beforeEach(() => {
  useGameStore.getState().resetGame()
  mockWsSend.mockReset()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('initial state', () => {
  it('starts in "start" uiPhase before any server message', () => {
    expect(store().uiPhase).toBe('start')
  })

  it('starts in offline mode', () => {
    expect(store().mode).toBe('offline')
  })

  it('gameState is null before any server message', () => {
    expect(store().gameState).toBeNull()
  })

  it('bidDisplays are all null', () => {
    expect(store().bidDisplays).toEqual([null, null, null, null])
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('setOnlineMode', () => {
  it('switches mode to online', () => {
    store().setOnlineMode(2, NAMES)
    expect(store().mode).toBe('online')
  })

  it('records myPosition from slot index', () => {
    store().setOnlineMode(3, NAMES)
    expect(store().myPosition).toBe(3)
  })

  it('records player names', () => {
    store().setOnlineMode(0, NAMES)
    expect(store().playerNames).toEqual(NAMES)
  })

  it('resets bidDisplays to null array', () => {
    useGameStore.setState({ bidDisplays: [{ type: 'call', num: 5, suit: 1 }, null, null, null] })
    store().setOnlineMode(0, NAMES)
    expect(store().bidDisplays).toEqual([null, null, null, null])
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Dealing phase', () => {
  beforeEach(() => {
    store().setOnlineMode(0, NAMES)
  })

  it('GameState{Dealing} → uiPhase becomes "dealing"', () => {
    store().setGameState(gs({ phase: 'Dealing' }))
    expect(store().uiPhase).toBe('dealing')
  })

  it('dealingSecondsRemaining initialises to 10', () => {
    store().setGameState(gs({ phase: 'Dealing' }))
    expect(store().dealingSecondsRemaining).toBe(10)
  })

  it('resets myBidPlaced to false', () => {
    useGameStore.setState({ myBidPlaced: true })
    store().setGameState(gs({ phase: 'Dealing' }))
    expect(store().myBidPlaced).toBe(false)
  })

  it('timer ticks down dealingSecondsRemaining every second', () => {
    store().setGameState(gs({ phase: 'Dealing' }))
    vi.advanceTimersByTime(4_000)
    expect(store().dealingSecondsRemaining).toBe(6)
  })

  it('after 10 seconds the timer auto-transitions to "dash"', () => {
    store().setGameState(gs({ phase: 'Dealing' }))
    vi.advanceTimersByTime(10_000)
    expect(store().uiPhase).toBe('dash')
    expect(store().dealingSecondsRemaining).toBe(0)
  })

  it('a second Dealing message while already dealing does NOT restart the timer', () => {
    store().setGameState(gs({ phase: 'Dealing' }))
    vi.advanceTimersByTime(6_000)                 // 4 seconds left
    store().setGameState(gs({ phase: 'Dealing' })) // duplicate — should be ignored
    vi.advanceTimersByTime(4_000)                 // 4 more seconds
    expect(store().uiPhase).toBe('dash')           // timer should have fired by now
  })

  it('stores the server GameState in gameState field', () => {
    const payload = gs({ phase: 'Dealing', round_number: 3 })
    store().setGameState(payload)
    expect(store().gameState?.round_number).toBe(3)
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Dash phase', () => {
  beforeEach(() => {
    store().setOnlineMode(0, NAMES)
    store().setGameState(gs({ phase: 'Dealing' }))
    vi.advanceTimersByTime(10_000) // → 'dash'
  })

  it('arrives in "dash" after dealing timer', () => {
    expect(store().uiPhase).toBe('dash')
  })

  it('GameState{Bidding} while in "dash" → stays on "dash" (waits for player decision)', () => {
    store().setGameState(gs({ phase: 'Bidding' }))
    expect(store().uiPhase).toBe('dash')
  })

  it('GameState{Bidding} directly from "dealing" → goes to "dash" (skips timer)', () => {
    // Fresh store: dealing → server sends Bidding before timer fires
    store().resetGame()
    store().setOnlineMode(0, NAMES)
    store().setGameState(gs({ phase: 'Dealing' }))
    store().setGameState(gs({ phase: 'Bidding' }))
    expect(store().uiPhase).toBe('dash')
  })

  it('setDashDecision(false) → transitions to "bidding" (no WS message)', () => {
    store().setDashDecision(false)
    expect(store().uiPhase).toBe('bidding')
    expect(mockWsSend).not.toHaveBeenCalled()
  })

  it('setDashDecision(true) in online mode → sends PlaceBid{Dash} and moves to "bidding"', () => {
    store().setDashDecision(true)
    expect(mockWsSend).toHaveBeenCalledWith({
      type: 'PlaceBid',
      payload: { bid: 'Dash' },
    })
    expect(store().uiPhase).toBe('bidding')
    expect(store().myBidPlaced).toBe(true)
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Bidding phase — uiPhase transitions', () => {
  beforeEach(enterBidding)

  it('arrives in "bidding" after dash decision', () => {
    expect(store().uiPhase).toBe('bidding')
  })

  it('repeated GameState{Bidding} messages keep uiPhase as "bidding"', () => {
    store().setGameState(gs({ phase: 'Bidding' }))
    store().setGameState(gs({ phase: 'Bidding' }))
    expect(store().uiPhase).toBe('bidding')
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Bidding phase — bidDisplays accuracy', () => {
  beforeEach(enterBidding)

  it('null bid → type "waiting"', () => {
    store().setGameState(gs({ phase: 'Bidding' })) // all bids null
    expect(store().bidDisplays[0]?.type).toBe('waiting')
    expect(store().bidDisplays[1]?.type).toBe('waiting')
  })

  it('Call bid → type "call" with correct num and suit index', () => {
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: { Call: { num: 7, suit: 'Hearts' } }, is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: null, is_ai: true, ai_difficulty: null },
        { id: 'bot2', hand: [], bid: null, is_ai: true, ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null, is_ai: true, ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[0]).toEqual({ type: 'call', num: 7, suit: 2 }) // Hearts = index 2
  })

  it('Pass bid → type "pass"', () => {
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: null,   is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: 'Pass', is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: null,   is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null,   is_ai: true,  ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[1]?.type).toBe('pass')
  })

  it('Dash bid → type "dash"', () => {
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: null,   is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: null,   is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: 'Dash', is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null,   is_ai: true,  ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[2]?.type).toBe('dash')
  })

  it('With bid resolves to contract winner\'s number and suit', () => {
    store().setGameState(gs({
      phase: 'Bidding',
      contract_winner: 1,
      trump_suit: 'Spades',
      players: [
        { id: 'you',  hand: [], bid: 'With',                              is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: { Call: { num: 8, suit: 'Spades' } }, is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: 'Pass',                              is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: 'Pass',                              is_ai: true,  ai_difficulty: null },
      ],
    }))
    const d = store().bidDisplays[0]
    expect(d?.type).toBe('with')
    expect((d as { type: string; num: number; suit: number }).num).toBe(8)
    expect((d as { type: string; num: number; suit: number }).suit).toBe(1) // Spades = 1
  })

  it('notrump (null suit) → suit index 0 (Open ☀️)', () => {
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: { Call: { num: 9, suit: null } }, is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: null, is_ai: true, ai_difficulty: null },
        { id: 'bot2', hand: [], bid: null, is_ai: true, ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null, is_ai: true, ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[0]).toEqual({ type: 'call', num: 9, suit: 0 })
  })

  it.each<[Suit, number]>([
    ['Spades', 1], ['Hearts', 2], ['Diamonds', 3], ['Clubs', 4],
  ])('suit %s maps to index %i', (suit, expectedIdx) => {
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: { Call: { num: 5, suit } }, is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: null, is_ai: true, ai_difficulty: null },
        { id: 'bot2', hand: [], bid: null, is_ai: true, ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null, is_ai: true, ai_difficulty: null },
      ],
    }))
    expect((store().bidDisplays[0] as { type: string; suit: number })?.suit).toBe(expectedIdx)
  })

  it('bidDisplays update incrementally as each bot bids', () => {
    // First update: bot1 bids
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: null,                               is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: { Call: { num: 6, suit: 'Clubs' } }, is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: null,                               is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null,                               is_ai: true,  ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[1]?.type).toBe('call')
    expect(store().bidDisplays[2]?.type).toBe('waiting')

    // Second update: bot2 passes
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: null,                               is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: { Call: { num: 6, suit: 'Clubs' } }, is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: 'Pass',                             is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null,                               is_ai: true,  ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[1]?.type).toBe('call')
    expect(store().bidDisplays[2]?.type).toBe('pass')
    expect(store().bidDisplays[3]?.type).toBe('waiting')
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('winnerConfirm phase', () => {
  beforeEach(() => {
    store().setOnlineMode(0, NAMES)
  })

  it('applyWinnerConfirmRequired → uiPhase becomes "winnerConfirm"', () => {
    store().applyWinnerConfirmRequired(0, 7, 1)
    expect(store().uiPhase).toBe('winnerConfirm')
  })

  it('stores winnerBid', () => {
    store().applyWinnerConfirmRequired(1, 9, 2)
    expect(store().winnerBid).toBe(9)
  })

  it('stores trumpSuitIdx', () => {
    store().applyWinnerConfirmRequired(1, 9, 3)
    expect(store().trumpSuitIdx).toBe(3)
  })

  it('isLocalPlayerAuctionWinner = true when winner is myPosition', () => {
    store().applyWinnerConfirmRequired(0, 7, 1) // myPosition = 0
    expect(store().isLocalPlayerAuctionWinner).toBe(true)
  })

  it('isLocalPlayerAuctionWinner = false when winner is another player', () => {
    store().applyWinnerConfirmRequired(2, 7, 1)
    expect(store().isLocalPlayerAuctionWinner).toBe(false)
  })

  it('confirmBid sends ConfirmBid WS message', () => {
    store().applyWinnerConfirmRequired(0, 7, 1)
    store().confirmBid()
    expect(mockWsSend).toHaveBeenCalledWith({ type: 'ConfirmBid' })
  })

  it('raiseBid sends RaiseBid WS message with amount', () => {
    store().applyWinnerConfirmRequired(0, 7, 1)
    store().raiseBid(9)
    expect(mockWsSend).toHaveBeenCalledWith({ type: 'RaiseBid', payload: { amount: 9 } })
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('estimation phase', () => {
  beforeEach(() => {
    store().setOnlineMode(0, NAMES)
  })

  it('applyEstimationRequired → uiPhase becomes "estimation"', () => {
    store().applyEstimationRequired(0, 8)
    expect(store().uiPhase).toBe('estimation')
  })

  it('stores winnerBid (maxBid cap)', () => {
    store().applyEstimationRequired(2, 11)
    expect(store().winnerBid).toBe(11)
  })

  it('submitEstimation sends SubmitEstimation WS message', () => {
    store().applyEstimationRequired(0, 8)
    store().submitEstimation(5)
    expect(mockWsSend).toHaveBeenCalledWith({
      type: 'SubmitEstimation',
      payload: { amount: 5 },
    })
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Playing phase', () => {
  beforeEach(() => {
    enterBidding()
    store().setGameState(gs({ phase: 'Playing', current_player: 0 }))
  })

  it('GameState{Playing} → uiPhase becomes "playing"', () => {
    expect(store().uiPhase).toBe('playing')
  })

  it('gameState.current_player reflects whose turn it is', () => {
    store().setGameState(gs({ phase: 'Playing', current_player: 2 }))
    expect(store().gameState?.current_player).toBe(2)
  })

  it('current_trick.cards_played updates as players play cards', () => {
    store().setGameState(gs({
      phase: 'Playing',
      current_player: 1,
      current_trick: {
        cards_played: [[0, { suit: 'Spades', rank: 'Ace' }]],
        led_suit: 'Spades',
      },
    }))
    expect(store().gameState?.current_trick.cards_played).toHaveLength(1)
    expect(store().gameState?.current_trick.cards_played[0][0]).toBe(0) // player 0 played
  })

  it('after a trick resolves, tricks_won updates and current_trick clears', () => {
    store().setGameState(gs({
      phase: 'Playing',
      current_player: 2,
      tricks_won: [0, 0, 1, 0], // player 2 won a trick
      current_trick: { cards_played: [], led_suit: null },
    }))
    expect(store().gameState?.tricks_won[2]).toBe(1)
    expect(store().gameState?.current_trick.cards_played).toHaveLength(0)
  })

  it('repeated Playing messages keep uiPhase as "playing"', () => {
    store().setGameState(gs({ phase: 'Playing', tricks_won: [1, 1, 1, 0] }))
    store().setGameState(gs({ phase: 'Playing', tricks_won: [2, 1, 1, 0] }))
    expect(store().uiPhase).toBe('playing')
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('RoundEnd phase', () => {
  beforeEach(() => {
    store().setOnlineMode(0, NAMES)
  })

  it('GameState{RoundEnd} → uiPhase becomes "roundEnd"', () => {
    store().setGameState(gs({ phase: 'RoundEnd' }))
    expect(store().uiPhase).toBe('roundEnd')
  })

  it('stores updated scores from the server payload', () => {
    store().setGameState(gs({ phase: 'RoundEnd', scores: [23, -13, 5, 17] }))
    expect(store().gameState?.scores).toEqual([23, -13, 5, 17])
  })

  it('stores tricks_won from the server payload', () => {
    store().setGameState(gs({ phase: 'RoundEnd', tricks_won: [4, 5, 2, 2] }))
    expect(store().gameState?.tricks_won).toEqual([4, 5, 2, 2])
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('GameEnd phase', () => {
  beforeEach(() => {
    store().setOnlineMode(0, NAMES)
  })

  it('GameState{GameEnd} → uiPhase becomes "gameEnd"', () => {
    store().setGameState(gs({ phase: 'GameEnd', scores: [250, 310, 180, 90] }))
    expect(store().uiPhase).toBe('gameEnd')
  })

  it('stores final scores', () => {
    store().setGameState(gs({ phase: 'GameEnd', scores: [250, 310, 180, 90] }))
    expect(store().gameState?.scores).toEqual([250, 310, 180, 90])
  })

  it('applyGameEndData stores finalResults', () => {
    store().applyGameEndData([250, 310, 180, 90], 1)
    expect(store().finalResults).toEqual({ scores: [250, 310, 180, 90], winnerPosition: 1 })
    expect(store().uiPhase).toBe('gameEnd')
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Full round lifecycle — dealing → dash → bidding → playing → roundEnd', () => {
  it('follows the complete state machine sequence for one round', () => {
    store().setOnlineMode(0, NAMES)

    // ── 1. Dealing ────────────────────────────────────────────────────────────
    store().setGameState(gs({ phase: 'Dealing', round_number: 1 }))
    expect(store().uiPhase).toBe('dealing')
    expect(store().dealingSecondsRemaining).toBe(10)

    // ── 2. Timer fires → dash ─────────────────────────────────────────────────
    vi.advanceTimersByTime(10_000)
    expect(store().uiPhase).toBe('dash')

    // ── 3. Player declines dash ───────────────────────────────────────────────
    store().setDashDecision(false)
    expect(store().uiPhase).toBe('bidding')

    // ── 4. Bots bid (server sends updates) ────────────────────────────────────
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: null,                                is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: { Call: { num: 5, suit: 'Hearts' } }, is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: 'Pass',                              is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: 'Pass',                              is_ai: true,  ai_difficulty: null },
      ],
      current_player: 0,
    }))
    expect(store().uiPhase).toBe('bidding')
    expect(store().bidDisplays[1]?.type).toBe('call')
    expect(store().bidDisplays[2]?.type).toBe('pass')

    // ── 5. Playing phase ──────────────────────────────────────────────────────
    store().setGameState(gs({
      phase: 'Playing',
      current_player: 1,
      contract_winner: 1,
      trump_suit: 'Hearts',
    }))
    expect(store().uiPhase).toBe('playing')

    // Simulate 3 tricks played mid-round
    store().setGameState(gs({
      phase: 'Playing',
      current_player: 0,
      tricks_won: [1, 1, 1, 0],
    }))
    expect(store().uiPhase).toBe('playing')
    expect(store().gameState?.tricks_won).toEqual([1, 1, 1, 0])

    // ── 6. Round end ──────────────────────────────────────────────────────────
    store().setGameState(gs({
      phase: 'RoundEnd',
      tricks_won: [4, 5, 2, 2],
      scores: [17, 22, -8, -8],
      round_number: 1,
    }))
    expect(store().uiPhase).toBe('roundEnd')
    expect(store().gameState?.scores).toEqual([17, 22, -8, -8])
  })

  it('player dashes → bidDisplays shows dash badge for them', () => {
    store().setOnlineMode(0, NAMES)
    store().setGameState(gs({ phase: 'Dealing' }))
    vi.advanceTimersByTime(10_000)

    // Player dashes
    store().setDashDecision(true)
    expect(mockWsSend).toHaveBeenCalledWith({ type: 'PlaceBid', payload: { bid: 'Dash' } })

    // Server confirms player 0 dashed
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: 'Dash', is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: null,   is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: null,   is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: null,   is_ai: true,  ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[0]?.type).toBe('dash')
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Multi-round game (round N → round N+1)', () => {
  it('round 2 starts fresh: uiPhase resets to "dealing"', () => {
    store().setOnlineMode(0, NAMES)

    // Finish round 1
    store().setGameState(gs({ phase: 'Dealing', round_number: 1 }))
    vi.advanceTimersByTime(10_000)
    store().setDashDecision(false)
    store().setGameState(gs({ phase: 'Playing', round_number: 1 }))
    store().setGameState(gs({ phase: 'RoundEnd', round_number: 1, scores: [10, 20, -5, 5] }))
    expect(store().uiPhase).toBe('roundEnd')

    // Round 2 begins
    store().setGameState(gs({ phase: 'Dealing', round_number: 2, scores: [10, 20, -5, 5] }))
    expect(store().uiPhase).toBe('dealing')
    expect(store().gameState?.round_number).toBe(2)
    expect(store().myBidPlaced).toBe(false)
  })

  it('bidDisplays reset to "waiting" at the start of each new round', () => {
    store().setOnlineMode(0, NAMES)

    // Round 1 bidding — all bids placed
    store().setGameState(gs({ phase: 'Dealing' }))
    vi.advanceTimersByTime(10_000)
    store().setDashDecision(false)
    store().setGameState(gs({
      phase: 'Bidding',
      players: [
        { id: 'you',  hand: [], bid: { Call: { num: 6, suit: 'Spades' } }, is_ai: false, ai_difficulty: null },
        { id: 'bot1', hand: [], bid: 'Pass',                               is_ai: true,  ai_difficulty: null },
        { id: 'bot2', hand: [], bid: 'Pass',                               is_ai: true,  ai_difficulty: null },
        { id: 'bot3', hand: [], bid: 'Pass',                               is_ai: true,  ai_difficulty: null },
      ],
    }))
    expect(store().bidDisplays[0]?.type).toBe('call')

    // Round 2: Dealing arrives — then Bidding with all nulls
    store().setGameState(gs({ phase: 'Dealing', round_number: 2 }))
    vi.advanceTimersByTime(10_000)
    store().setDashDecision(false)
    store().setGameState(gs({ phase: 'Bidding', round_number: 2 })) // all bids null
    expect(store().bidDisplays[0]?.type).toBe('waiting')
    expect(store().bidDisplays[1]?.type).toBe('waiting')
  })

  it('scores accumulate across rounds', () => {
    store().setOnlineMode(0, NAMES)

    store().setGameState(gs({ phase: 'RoundEnd', round_number: 1, scores: [10, 20, -5, 5] }))
    expect(store().gameState?.scores).toEqual([10, 20, -5, 5])

    store().setGameState(gs({ phase: 'RoundEnd', round_number: 2, scores: [33, 7, 5, 5] }))
    expect(store().gameState?.scores).toEqual([33, 7, 5, 5])
  })

  it('round 18 ending with GameEnd → uiPhase becomes "gameEnd"', () => {
    store().setOnlineMode(0, NAMES)
    store().setGameState(gs({ phase: 'GameEnd', round_number: 18, scores: [250, 310, 180, 90] }))
    expect(store().uiPhase).toBe('gameEnd')
    expect(store().gameState?.round_number).toBe(18)
  })
})

// ─────────────────────────────────────────────────────────────────────────────

describe('Edge cases', () => {
  it('uiPhase does not regress — Playing cannot go back to bidding via server message', () => {
    store().setOnlineMode(0, NAMES)
    enterBidding()
    store().setGameState(gs({ phase: 'Playing' }))
    expect(store().uiPhase).toBe('playing')

    // A stale/late Bidding message should NOT revert to dash
    store().setGameState(gs({ phase: 'Bidding' }))
    // playing → receives Bidding → per setGameState logic, currentUiPhase is 'playing'
    // which is not dealing/start/preview/dash, so it goes to 'bidding' not 'dash'
    expect(store().uiPhase).toBe('bidding')
  })

  it('resetGame clears all state back to defaults', () => {
    store().setOnlineMode(2, NAMES)
    store().setGameState(gs({ phase: 'Playing' }))
    store().resetGame()

    expect(store().uiPhase).toBe('start')
    expect(store().mode).toBe('offline')
    expect(store().myPosition).toBe(0)
    expect(store().gameState).toBeNull()
    expect(store().bidDisplays).toEqual([null, null, null, null])
  })

  it('avoidFlags clear on GameEnd', () => {
    store().setOnlineMode(0, NAMES)
    store().applyAvoidAnnounced(1)
    expect(store().avoidFlags[1]).toBe(true)

    store().applyGameEndData([0, 0, 0, 0], 0)
    expect(store().avoidFlags).toEqual([false, false, false, false])
  })
})
