import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { InviteTable } from '../components/InviteTable'
import { BRAND_NAME } from '../config/brand'

// ── Store mock ────────────────────────────────────────────────────────────────

const mockRoomStore = {
  inviteCode: null as string | null,
  roomId: null as string | null,
}

vi.mock('../store/roomStore', () => ({
  useRoomStore: (selector: (s: typeof mockRoomStore) => unknown) =>
    selector(mockRoomStore),
}))

// ── Sonner toast mock ─────────────────────────────────────────────────────────

const mockToastError = vi.fn()

vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => mockToastError(...args) },
}))

// ── ChatPanel stub ────────────────────────────────────────────────────────────

vi.mock('../components/ChatPanel', () => ({
  ChatPanel: () => null,
}))

// ── PlayingCard / PlayerAvatar stubs ──────────────────────────────────────────

vi.mock('../components/game/PlayingCard', () => ({
  PlayingCard: () => null,
  createDeck: () => Array.from({ length: 52 }, (_, i) => ({ id: `card-${i}`, suit: 'spades', rank: 'A' })),
  shuffleDeck: (d: unknown[]) => d,
}))

vi.mock('../components/game/PlayerAvatar', () => ({
  PlayerAvatar: () => null,
}))

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderInviteTable() {
  return render(<InviteTable />)
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('InviteTable', () => {
  beforeEach(() => {
    mockRoomStore.roomId = 'test-room-id'
    mockRoomStore.inviteCode = null
    mockToastError.mockClear()
    vi.useFakeTimers()

    // Default: clipboard available, share not available
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
      writable: true,
    })
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      configurable: true,
      writable: true,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('copy_link_writes_join_url_to_clipboard', async () => {
    mockRoomStore.roomId = 'test-room-id'
    renderInviteTable()

    await act(async () => {
      fireEvent.click(screen.getByText('Copy link'))
    })

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'http://localhost:3000/join/test-room-id',
    )
  })

  it('copy_link_shows_copied_confirmation_for_2_seconds', async () => {
    renderInviteTable()

    await act(async () => {
      fireEvent.click(screen.getByText('Copy link'))
    })

    expect(screen.getByText('Copied!')).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(2000)
    })

    expect(screen.getByText('Copy link')).toBeTruthy()
  })

  it('copy_link_always_rendered_without_share', () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    renderInviteTable()
    expect(screen.getByText('Copy link')).toBeTruthy()
  })

  it('copy_link_always_rendered_with_share', () => {
    Object.defineProperty(navigator, 'share', { value: vi.fn(), configurable: true })
    renderInviteTable()
    expect(screen.getByText('Copy link')).toBeTruthy()
  })

  it('invite_button_only_rendered_when_navigator_share_available', () => {
    // Without share: no "Invite via apps" button
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    const { unmount } = renderInviteTable()
    expect(screen.queryByText('Invite via apps')).toBeNull()
    unmount()

    // With share: "Invite via apps" button present
    Object.defineProperty(navigator, 'share', { value: vi.fn(), configurable: true })
    renderInviteTable()
    expect(screen.getByText('Invite via apps')).toBeTruthy()
  })

  it('invite_calls_navigator_share_with_correct_data', async () => {
    mockRoomStore.roomId = 'test-room-id'
    const mockShare = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: mockShare, configurable: true })

    renderInviteTable()

    await act(async () => {
      fireEvent.click(screen.getByText('Invite via apps'))
    })

    expect(mockShare).toHaveBeenCalledWith({
      title: BRAND_NAME,
      text: `Join my ${BRAND_NAME} game: http://localhost:3000/join/test-room-id`,
      url: 'http://localhost:3000/join/test-room-id',
    })
  })

  it('invite_does_not_show_error_on_user_cancel', async () => {
    const abortError = Object.assign(new Error('cancelled'), { name: 'AbortError' })
    Object.defineProperty(navigator, 'share', {
      value: vi.fn().mockRejectedValue(abortError),
      configurable: true,
    })

    renderInviteTable()

    await act(async () => {
      fireEvent.click(screen.getByText('Invite via apps'))
    })

    expect(mockToastError).not.toHaveBeenCalled()
  })

  it('invite_shows_error_on_non_cancel_failure', async () => {
    Object.defineProperty(navigator, 'share', {
      value: vi.fn().mockRejectedValue(new Error('permission denied')),
      configurable: true,
    })

    renderInviteTable()

    await act(async () => {
      fireEvent.click(screen.getByText('Invite via apps'))
    })

    expect(mockToastError).toHaveBeenCalledWith('Could not open share menu')
  })

  it('join_url_uses_room_id_not_invite_code', async () => {
    mockRoomStore.roomId = 'abc-123-def'
    mockRoomStore.inviteCode = 'XYZ-999'

    renderInviteTable()

    await act(async () => {
      fireEvent.click(screen.getByText('Copy link'))
    })

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining('abc-123-def'),
    )
    expect(navigator.clipboard.writeText).not.toHaveBeenCalledWith(
      expect.stringContaining('XYZ-999'),
    )
  })
})
