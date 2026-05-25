/**
 * Integration tests for DashCallTable component.
 *
 * Verifies:
 * - Yes button sends Dash bid and transitions to bidding
 * - No button transitions to bidding without sending a bid
 * - Timer counts down and auto-submits No on expiry
 * - Timer turns red at ≤3 seconds
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { DashCallTable } from '../components/DashCallTable'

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

// ── Mock gameStore ────────────────────────────────────────────────────────────

const mockSetDashDecision = vi.fn()

vi.mock('../store/gameStore', () => ({
  useGameStore: (selector: (s: { setDashDecision: typeof mockSetDashDecision }) => unknown) =>
    selector({ setDashDecision: mockSetDashDecision }),
}))

// ── Setup / Teardown ──────────────────────────────────────────────────────────

beforeEach(() => {
  mockSend.mockReset()
  mockSetDashDecision.mockReset()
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

describe('DashCallTable', () => {
  it('renders with data-testid dash-call-table', () => {
    render(<DashCallTable />)
    expect(screen.getByTestId('dash-call-table')).toBeTruthy()
  })

  it('shows "Dash Call?" heading', () => {
    render(<DashCallTable />)
    expect(screen.getByText('Dash Call?')).toBeTruthy()
  })

  it('Yes button sends Dash bid via wsClient', () => {
    render(<DashCallTable />)
    fireEvent.click(screen.getByTestId('dash-yes'))
    expect(mockSend).toHaveBeenCalledWith({
      type: 'PlaceBid',
      payload: { bid: 'Dash' },
    })
  })

  it('Yes button calls setDashDecision(true)', () => {
    render(<DashCallTable />)
    fireEvent.click(screen.getByTestId('dash-yes'))
    expect(mockSetDashDecision).toHaveBeenCalledWith(true)
  })

  it('No button does NOT send a WS message', () => {
    render(<DashCallTable />)
    fireEvent.click(screen.getByTestId('dash-no'))
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('No button calls setDashDecision(false)', () => {
    render(<DashCallTable />)
    fireEvent.click(screen.getByTestId('dash-no'))
    expect(mockSetDashDecision).toHaveBeenCalledWith(false)
  })

  it('turn timer starts at 10 and is visible', () => {
    render(<DashCallTable />)
    const timer = screen.getByTestId('dash-timer')
    expect(timer.textContent).toContain('10')
  })

  it('turn timer counts down each second', () => {
    render(<DashCallTable />)
    advanceSeconds(4)
    const timer = screen.getByTestId('dash-timer')
    expect(timer.textContent).toContain('6')
  })

  it('auto-submits No (setDashDecision false) when timer reaches 0', () => {
    render(<DashCallTable />)
    advanceSeconds(10)
    expect(mockSetDashDecision).toHaveBeenCalledWith(false)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('timer turns red at 3 seconds or less', () => {
    render(<DashCallTable />)
    advanceSeconds(7)
    const timer = screen.getByTestId('dash-timer')
    // At 3s remaining timer should be red (#ef4444 = rgb(239, 68, 68))
    expect(timer.style.color).toBe('rgb(239, 68, 68)')
  })
})
