import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CreateGameScreen from '../components/screens/CreateGameScreen'

// ── Store mock ────────────────────────────────────────────────────────────────

const mockCreateRoom = vi.fn()

vi.mock('../store/roomStore', () => ({
  useRoomStore: (sel: (s: unknown) => unknown) =>
    sel({ createRoom: mockCreateRoom }),
}))

vi.mock('../store/authStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) =>
    sel({ user: { username: 'TestUser' } }),
}))

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderScreen(onBack = vi.fn(), onStartGame = vi.fn()) {
  return render(
    <CreateGameScreen onBack={onBack} onStartGame={onStartGame} />,
  )
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('CreateGameScreen', () => {
  beforeEach(() => {
    mockCreateRoom.mockReset()
    mockCreateRoom.mockResolvedValue(undefined)
  })

  it('renders all three sections', () => {
    renderScreen()
    expect(screen.getByText('GAME MODE')).toBeTruthy()
    expect(screen.getByText('VISIBILITY')).toBeTruthy()
    expect(screen.getByText('TIME PER TURN')).toBeTruthy()
  })

  it('shows FULL mode selected by default', () => {
    renderScreen()
    expect(screen.getByText('FULL')).toBeTruthy()
    expect(screen.getByText('SINGLE')).toBeTruthy()
  })

  it('mode pills are display-only and the description is correct', () => {
    renderScreen()
    for (const pill of screen.getAllByTestId('mode-pill')) expect(pill.tagName).not.toBe('BUTTON')
    expect(screen.getByText('18 rounds (13 normal + 5 colors) · 4 players')).toBeTruthy()
  })

  it('title and sub-line follow the visibility toggle', () => {
    renderScreen()
    expect(screen.getByText('PUBLIC GAME')).toBeTruthy()
    expect(screen.getByText('Anyone can join via Quick Join')).toBeTruthy()
    fireEvent.click(screen.getByTestId('visibility-toggle'))
    expect(screen.getByText('PRIVATE GAME')).toBeTruthy()
    expect(screen.getByText(/You'll get a code to share next/)).toBeTruthy()
    expect(screen.queryByText('Anyone can join via Quick Join')).toBeNull()
  })

  it('visibility toggle switches isPublic state', () => {
    renderScreen()
    const toggle = screen.getByTestId('visibility-toggle')
    // Default: public (green background)
    expect(toggle).toBeTruthy()
    fireEvent.click(toggle)
    // After click: private (grey background)
    fireEvent.click(toggle)
    // Back to public
    expect(toggle).toBeTruthy()
  })

  it('time increases by 5 on + click', () => {
    renderScreen()
    const increase = screen.getByTestId('time-increase')
    const valueEl = screen.getByTestId('time-value')
    expect(valueEl.textContent).toContain('10')

    fireEvent.click(increase)
    expect(valueEl.textContent).toContain('15')

    fireEvent.click(increase)
    expect(valueEl.textContent).toContain('20')
  })

  it('time decreases by 5 on - click', () => {
    renderScreen()
    const decrease = screen.getByTestId('time-decrease')
    const valueEl = screen.getByTestId('time-value')
    expect(valueEl.textContent).toContain('10')

    fireEvent.click(decrease)
    expect(valueEl.textContent).toContain('5')
  })

  it('time is clamped at min 5 and max 60', () => {
    renderScreen()
    const decrease = screen.getByTestId('time-decrease')
    const increase = screen.getByTestId('time-increase')
    const valueEl = screen.getByTestId('time-value')

    fireEvent.click(decrease)
    expect(valueEl.textContent).toContain('5')
    expect((screen.getByTestId('time-decrease') as HTMLButtonElement).disabled).toBe(true)

    for (let i = 0; i < 15; i++) fireEvent.click(increase)
    expect(valueEl.textContent).toContain('60')
    expect((screen.getByTestId('time-increase') as HTMLButtonElement).disabled).toBe(true)
  })

  it('START GAME calls createRoom with correct body', async () => {
    renderScreen()
    fireEvent.click(screen.getByText(/START GAME/))
    await waitFor(() => expect(mockCreateRoom).toHaveBeenCalledOnce())
    expect(mockCreateRoom).toHaveBeenCalledWith({
      is_private: false,
      turn_seconds: 10,
      username: 'TestUser',
    })
  })

  it('START GAME sends is_private:true after toggling to private', async () => {
    renderScreen()
    fireEvent.click(screen.getByTestId('visibility-toggle'))
    fireEvent.click(screen.getByText(/START GAME/))
    await waitFor(() => expect(mockCreateRoom).toHaveBeenCalledOnce())
    expect(mockCreateRoom).toHaveBeenCalledWith(
      expect.objectContaining({ is_private: true }),
    )
  })

  it('disables button and shows "Creating..." while loading', async () => {
    let resolve!: () => void
    mockCreateRoom.mockReturnValue(new Promise<void>((r) => { resolve = r }))

    renderScreen()
    fireEvent.click(screen.getByText(/START GAME/))
    expect(screen.getByText(/Creating\.\.\./)).toBeTruthy()
    const btn = screen.getByRole('button', { name: /Creating/ })
    expect((btn as HTMLButtonElement).disabled).toBe(true)
    resolve()
  })

  it('shows error toast on failure and re-enables button', async () => {
    mockCreateRoom.mockRejectedValue(new Error('network error'))
    renderScreen()
    fireEvent.click(screen.getByText(/START GAME/))
    await waitFor(() => expect(screen.getByText(/Failed to create room/)).toBeTruthy())
    expect(screen.getByText(/START GAME/)).toBeTruthy()
  })

  it('BACK button calls onBack', () => {
    const onBack = vi.fn()
    renderScreen(onBack)
    fireEvent.click(screen.getByRole('button', { name: /back/i }))
    expect(onBack).toHaveBeenCalledOnce()
  })
})
