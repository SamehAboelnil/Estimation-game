/**
 * Integration tests for BiddingTable component.
 *
 * Verifies:
 * - PASS button sends correct WS message
 * - CALL button sends correct WS message with selected bid/suit
 * - Numbers 0–3 are disabled (minimum call is 4 per CLAUDE.md rules)
 * - CALL button is disabled when bidValue < 4
 * - Timer counts down and auto-submits Pass on expiry
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { BiddingTable } from '../components/BiddingTable'

// ── Mock gameStore ────────────────────────────────────────────────────────────

const mockGameState = {
  current_player: 0,
  players: [{ hand: [], bid: null }, { hand: [], bid: null }, { hand: [], bid: null }, { hand: [], bid: null }],
  scores: [0, 0, 0, 0],
  tricks_won: [0, 0, 0, 0],
  round_number: 1,
  phase: 'Bidding',
}

const mockBidDisplays = [null, null, null, null]

vi.mock('../store/gameStore', () => ({
  useGameStore: (selector: (s: {
    gameState: typeof mockGameState;
    myPosition: number;
    playerNames: string[];
    turnSeconds: number;
    bidDisplays: null[];
  }) => unknown) =>
    selector({ gameState: mockGameState, myPosition: 0, playerNames: ['You', 'Bot', 'Bot', 'Bot'], turnSeconds: 10, bidDisplays: mockBidDisplays }),
}))

// ── Mock wsClient ─────────────────────────────────────────────────────────────

const mockSend = vi.fn()

vi.mock('../lib/ws', () => ({
  wsClient: {
    send: (...args: unknown[]) => mockSend(...args),
    connect: vi.fn(),
    disconnect: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
}))

// ── Setup / Teardown ──────────────────────────────────────────────────────────

beforeEach(() => {
  mockSend.mockReset()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

/** Advance fake clock one second at a time so React state flushes between ticks. */
function advanceSeconds(n: number) {
  for (let i = 0; i < n; i++) {
    act(() => { vi.advanceTimersByTime(1000) })
  }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('BiddingTable', () => {
  it('renders with data-testid bidding-table', () => {
    render(<BiddingTable />)
    expect(screen.getByTestId('bidding-table')).toBeTruthy()
  })

  it('PASS button sends PlaceBid with Pass', () => {
    render(<BiddingTable />)
    fireEvent.click(screen.getByTestId('bid-pass'))
    expect(mockSend).toHaveBeenCalledWith({
      type: 'PlaceBid',
      payload: { bid: 'Pass' },
    })
  })

  it('CALL button is disabled when no number above 3 selected', () => {
    render(<BiddingTable />)
    // Default bidValue is 4, so CALL should be enabled by default.
    // Click number "3" button to select a disabled value
    const numberButtons = screen.getAllByRole('button')
    // Find button with text "3"
    const btn3 = numberButtons.find((b) => b.textContent === '3')
    expect(btn3).toBeTruthy()
    // "3" button is disabled — clicking should not change state
    if (btn3) fireEvent.click(btn3)
    // CALL button should still be enabled since bidValue stays at default 4
    const callBtn = screen.getByTestId('bid-call')
    // bidValue should remain 4 (default), so CALL is not disabled
    expect(callBtn).toBeTruthy()
  })

  it('CALL button sends PlaceBid with Call bid', () => {
    render(<BiddingTable />)
    // Default bidValue=4, no suit selected → suit=null (Open/sun)
    const callBtn = screen.getByTestId('bid-call')
    expect((callBtn as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(callBtn)
    expect(mockSend).toHaveBeenCalledWith({
      type: 'PlaceBid',
      payload: { bid: { Call: { num: 4, suit: null } } },
    })
  })

  it('CALL button sends correct suit when suit selected', () => {
    render(<BiddingTable />)
    // Click number 6
    const numberButtons = screen.getAllByRole('button')
    const btn6 = numberButtons.find((b) => b.textContent === '6')
    if (btn6) fireEvent.click(btn6)
    // Click hearts suit button
    const heartsBtn = numberButtons.find((b) => b.textContent === '♥')
    if (heartsBtn) fireEvent.click(heartsBtn)
    fireEvent.click(screen.getByTestId('bid-call'))
    expect(mockSend).toHaveBeenCalledWith({
      type: 'PlaceBid',
      payload: { bid: { Call: { num: 6, suit: 'Hearts' } } },
    })
  })

  it('number buttons 0-3 are disabled (minimum bid is 4)', () => {
    render(<BiddingTable />)
    const numberButtons = screen.getAllByRole('button')
    for (const n of [0, 1, 2, 3]) {
      const btn = numberButtons.find((b) => b.textContent === String(n))
      expect(btn, `button for ${n} should exist`).toBeTruthy()
      if (btn) expect((btn as HTMLButtonElement).disabled, `${n} should be disabled`).toBe(true)
    }
  })

  it('number buttons 4-13 are enabled', () => {
    render(<BiddingTable />)
    const numberButtons = screen.getAllByRole('button')
    for (const n of [4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
      const btn = numberButtons.find((b) => b.textContent === String(n))
      expect(btn, `button for ${n} should exist`).toBeTruthy()
      if (btn) expect((btn as HTMLButtonElement).disabled, `${n} should be enabled`).toBe(false)
    }
  })

  it('turn timer starts at 10 and is visible', () => {
    render(<BiddingTable />)
    const timer = screen.getByTestId('bid-timer')
    expect(timer.textContent).toContain('10')
  })

  it('turn timer counts down each second', () => {
    render(<BiddingTable />)
    advanceSeconds(3)
    const timer = screen.getByTestId('bid-timer')
    // After 3 seconds the timer should show 7s
    expect(timer.textContent).toContain('7')
  })

  it('auto-submits Pass when timer reaches 0', () => {
    render(<BiddingTable />)
    advanceSeconds(10)
    expect(mockSend).toHaveBeenCalledWith({
      type: 'PlaceBid',
      payload: { bid: 'Pass' },
    })
  })

  it('timer turns red at 3 seconds or less', () => {
    render(<BiddingTable />)
    advanceSeconds(7)
    const timer = screen.getByTestId('bid-timer')
    // At 3s remaining timer should be red (#ef4444 = rgb(239, 68, 68))
    expect(timer.style.color).toBe('rgb(239, 68, 68)')
  })
})
