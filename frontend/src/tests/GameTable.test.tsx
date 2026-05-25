import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { GameTable } from '../components/game/GameTable'

vi.mock('../lib/ws', () => ({
  wsClient: { send: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
}))

// ── mock gameStore state (mutated between tests) ──────────────────────────────

const mockGameStore = {
  uiPhase: 'start' as string,
  bidDisplays: [null, null, null, null] as (null | { type: string; num?: number })[],
  gameState: null as null | { scores: number[]; tricks_won: number[] },
  submitPass: vi.fn().mockResolvedValue(undefined),
  submitBid: vi.fn().mockResolvedValue(undefined),
  setDashDecision: vi.fn(),
  beginDashPhase: vi.fn(),
}

vi.mock('../store/gameStore', () => ({
  useGameStore: (selector: (s: typeof mockGameStore) => unknown) => selector(mockGameStore),
}))

// ── mock roomStore state ───────────────────────────────────────────────────────

const mockRoomStore = {
  slots: [
    { type: 'Human', user_id: 'u1', username: 'Alice' },
    { type: 'Human', user_id: 'u2', username: 'Bob' },
    { type: 'Bot' },
    { type: 'Empty' },
  ] as { type: string; user_id?: string; username?: string }[],
}

vi.mock('../store/roomStore', () => ({
  useRoomStore: (selector: (s: typeof mockRoomStore) => unknown) => selector(mockRoomStore),
}))

// ── helpers ───────────────────────────────────────────────────────────────────

function renderTable() {
  return render(
    <MemoryRouter>
      <GameTable />
    </MemoryRouter>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockGameStore.uiPhase = 'start'
  mockGameStore.bidDisplays = [null, null, null, null]
  mockGameStore.gameState = null
  mockRoomStore.slots = [
    { type: 'Human', user_id: 'u1', username: 'Alice' },
    { type: 'Human', user_id: 'u2', username: 'Bob' },
    { type: 'Bot' },
    { type: 'Empty' },
  ]
})

// ── existing tests (updated for store-driven players) ─────────────────────────

describe('GameTable', () => {
  it('renders the game table without crashing', () => {
    renderTable()
    expect(screen.getByText(/Round/)).toBeTruthy()
  })

  it('shows LAST TRICK label', () => {
    renderTable()
    expect(screen.getByText('LAST TRICK')).toBeTruthy()
  })

  it('renders buttons in the UI', () => {
    renderTable()
    const buttons = screen.getAllByRole('button')
    expect(buttons.length).toBeGreaterThan(0)
  })

  it('renders without throwing', () => {
    expect(() => renderTable()).not.toThrow()
  })

  // ── 1. Debug toolbar is gone ───────────────────────────────────────────────

  it('debug_toolbar_not_in_dom: phase toggle buttons are not rendered', () => {
    renderTable()
    // The demo toolbar contained buttons with exact text "waiting", "bidding", etc.
    expect(screen.queryByRole('button', { name: /^waiting$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^bidding$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^dashCall$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^playing$/i })).toBeNull()
    // exit button is also gone
    expect(screen.queryByRole('button', { name: /^exit$/i })).toBeNull()
  })

  // ── 2. waiting phase shows WAITING... indicator ────────────────────────────

  it('shows_waiting_when_phase_is_waiting: WAITING... shown for start uiPhase', () => {
    mockGameStore.uiPhase = 'start'
    renderTable()
    expect(screen.getByText(/WAITING\.\.\./i)).toBeTruthy()
    expect(screen.getByText(/For Other Players/i)).toBeTruthy()
  })

  // ── 3. bidding phase shows bid modal ──────────────────────────────────────

  it('shows_bidding_modal_when_phase_is_bidding: PASS and CALL buttons visible', () => {
    mockGameStore.uiPhase = 'bidding'
    renderTable()
    const passBtn = screen.getAllByRole('button').find(b => b.textContent?.trim() === 'PASS')
    const callBtn = screen.getAllByRole('button').find(b => b.textContent?.trim() === 'CALL')
    expect(passBtn).toBeDefined()
    expect(callBtn).toBeDefined()
  })

  // ── 4. dash phase shows Dash Call? modal ──────────────────────────────────

  it('shows_dash_modal_when_phase_is_dashCall: Dash Call? prompt is visible', () => {
    mockGameStore.uiPhase = 'dash'
    renderTable()
    expect(screen.getByText(/Dash Call\?/i)).toBeTruthy()
    // Yes and No buttons should be present
    const yesBtn = screen.getAllByRole('button').find(b => b.textContent?.includes('Yes'))
    const noBtn  = screen.getAllByRole('button').find(b => b.textContent?.includes('No'))
    expect(yesBtn).toBeDefined()
    expect(noBtn).toBeDefined()
  })

  // ── 5. players derived from roomStore.slots ───────────────────────────────

  it('players_derived_from_roomStore_slots: shows names from slots', () => {
    mockRoomStore.slots = [
      { type: 'Human', user_id: 'u1', username: 'TestPlayer1' },
      { type: 'Human', user_id: 'u2', username: 'TestPlayer2' },
      { type: 'Bot' },
      { type: 'Empty' },
    ]
    renderTable()
    expect(screen.getByText('TestPlayer1')).toBeTruthy()
    expect(screen.getByText('TestPlayer2')).toBeTruthy()
    // Bot slot shows 'Bot'
    expect(screen.getByText('Bot')).toBeTruthy()
    // Empty slot shows '...'
    expect(screen.getByText('...')).toBeTruthy()
  })
})
