/**
 * PlayerAvatar — new bidState prop system tests.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PlayerAvatar } from '../components/game/PlayerAvatar'

// Mock ImageWithFallback to avoid network/canvas issues in jsdom
vi.mock('../components/game/figma/ImageWithFallback', () => ({
  ImageWithFallback: ({ alt }: { alt: string }) => <img alt={alt} />,
}))

describe('PlayerAvatar', () => {
  it('shows_no_badge_when_bidState_waiting', () => {
    const { container } = render(
      <PlayerAvatar name="Alice" score={10} bidState="waiting" />,
    )
    expect(container.querySelector('[class*="-top-2"][class*="-left-2"]')).toBeNull()
    expect(container.textContent).not.toContain('PASS')
  })

  it('shows_pass_badge_when_bidState_passed', () => {
    render(<PlayerAvatar name="Alice" score={10} bidState="passed" />)
    expect(screen.getByText('PASS')).toBeTruthy()
  })

  it('shows_bid_badge_with_amount_and_suit', () => {
    render(
      <PlayerAvatar name="Alice" score={10} bidState="bid" bidAmount={7} bidSuit="hearts" />,
    )
    expect(screen.getByText('7')).toBeTruthy()
    expect(screen.getByText('♥')).toBeTruthy()
  })

  it('shows_winner_badge_with_gold_styling', () => {
    const { container } = render(
      <PlayerAvatar name="Alice" score={10} bidState="winner" bidAmount={7} bidSuit="hearts" />,
    )
    // Winner badge is positioned top-left and has gold border color
    const winnerBadge = Array.from(container.querySelectorAll('div')).find(
      (el) =>
        el.className.includes('-top-2') &&
        el.className.includes('-left-2') &&
        el.style.borderColor !== '' &&
        el.style.borderColor !== undefined,
    )
    expect(winnerBadge).toBeTruthy()
    expect(screen.getByText('7')).toBeTruthy()
    expect(screen.getByText('♥')).toBeTruthy()
  })

  it('shows_dash_label_when_hasDash_true', () => {
    render(<PlayerAvatar name="Alice" score={10} hasDash={true} />)
    expect(screen.getByText('DASH')).toBeTruthy()
  })

  it('shows_waiting_placeholder_when_isWaiting_true', () => {
    const { container } = render(
      <PlayerAvatar name="Alice" score={0} isWaiting={true} />,
    )
    expect(screen.getByText('WAITING')).toBeTruthy()
    // No avatar image rendered in waiting state
    expect(container.querySelector('img')).toBeNull()
  })

  it('active_player_has_pulse_animation', () => {
    const { container } = render(
      <PlayerAvatar name="Alice" score={10} isCurrentPlayer={true} />,
    )
    const avatarDiv = Array.from(container.querySelectorAll('div')).find(
      (el) => el.style.animation?.includes('pulse-border'),
    )
    expect(avatarDiv).toBeTruthy()
  })

  it('notrump_suit_shows_sun_symbol', () => {
    render(
      <PlayerAvatar name="Alice" score={10} bidState="bid" bidAmount={8} bidSuit="notrump" />,
    )
    expect(screen.getByText('☀️')).toBeTruthy()
  })

  it('bid badge not shown when bidState is waiting even if bidAmount provided', () => {
    const { container } = render(
      <PlayerAvatar name="Alice" score={10} bidState="waiting" bidAmount={7} bidSuit="hearts" />,
    )
    expect(container.textContent).not.toContain('♥')
  })

  it('winner badge not shown when bidAmount is missing', () => {
    const { container } = render(
      <PlayerAvatar name="Alice" score={10} bidState="winner" bidSuit="hearts" />,
    )
    // No gold badge without a bidAmount
    const goldBadge = Array.from(container.querySelectorAll('div')).find(
      (el) => el.style.background?.includes('d4af37'),
    )
    expect(goldBadge).toBeUndefined()
  })
})

describe('PlayerAvatar additive props (D32, D34)', () => {
  it('shows the AVOID badge only with hasAvoid', () => {
    const { rerender } = render(<PlayerAvatar name="A" score={0} />)
    expect(screen.queryByTestId('avoid-badge')).toBeNull()
    rerender(<PlayerAvatar name="A" score={0} hasAvoid />)
    expect(screen.getByTestId('avoid-badge').textContent).toBe('AVOID')
  })

  it('shows the Away badge only with away', () => {
    const { rerender } = render(<PlayerAvatar name="A" score={0} />)
    expect(screen.queryByTestId('away-badge')).toBeNull()
    rerender(<PlayerAvatar name="A" score={0} away />)
    expect(screen.getByTestId('away-badge')).toBeTruthy()
  })

  it('draws the deadline ring only when deadlineAt is a number; seconds only with showSeconds', () => {
    const { rerender } = render(<PlayerAvatar name="A" score={0} />)
    expect(screen.queryByTestId('deadline-ring')).toBeNull()
    rerender(<PlayerAvatar name="A" score={0} deadlineAt={null} />)
    expect(screen.queryByTestId('deadline-ring')).toBeNull()
    rerender(<PlayerAvatar name="A" score={0} deadlineAt={performance.now() + 5000} />)
    expect(screen.getByTestId('deadline-ring')).toBeTruthy()
    expect(screen.queryByTestId('deadline-seconds')).toBeNull()
    rerender(<PlayerAvatar name="A" score={0} deadlineAt={performance.now() + 5000} showSeconds />)
    expect(screen.getByTestId('deadline-seconds').textContent).toBe('5s')
  })
})
