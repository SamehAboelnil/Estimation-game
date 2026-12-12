import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SamehScreen } from '../components/screens/SamehScreen'
import { HISTORY_KEY, mergeGames } from '../lib/samehHistory'
import type { GameRecord } from '../types/generated/GameRecord'

function game(id: string, outcome: GameRecord['outcome'], date: string, source: GameRecord['source'] = 'Offline'): GameRecord {
  return {
    v: 1, id, date, source, policy: 'p', llm: false, seat: 1,
    rounds: [{ round: 1, trump: 'Hearts', hand: [{ suit: 'Spades', rank: 'Ace' }], actions: [{ type: 'Pass' }], result: null }],
    final_result: outcome === 'Unfinished' ? null : { scores: [1, 9, 2, 3], winners: outcome === 'Tie' ? [1, 2] : [1] },
    outcome,
    bot_styles: [null, null, null, null],
  }
}

function renderPage() {
  return render(<MemoryRouter><SamehScreen /></MemoryRouter>)
}

describe('SamehScreen', () => {
  beforeEach(() => localStorage.clear())

  it('shows the empty state with no games', async () => {
    renderPage()
    await waitFor(() => expect(screen.getByTestId('sameh-empty')).toBeTruthy())
  })

  it('counts stored games and keeps unfinished apart', async () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({
      games: [game('a', 'Win', '2026-12-01T00:00:00Z'), game('b', 'Loss', '2026-12-02T00:00:00Z'), game('c', 'Unfinished', '2026-12-03T00:00:00Z'), game('d', 'Tie', '2026-12-04T00:00:00Z')],
      dropped: { d1: 'Win', d2: 'Win', d3: 'Win', d4: 'Win', d5: 'Win', a: 'Win' },
    }))
    renderPage()
    await waitFor(() => expect(screen.getByTestId('sameh-summary').textContent).toBe('Played 8, won 6, shared 1, lost 1'))
    expect(screen.getByTestId('sameh-unfinished').textContent).toBe('Unfinished 1')
    fireEvent.click(screen.getByTestId('sameh-game-a').querySelector('button') as HTMLElement)
    expect(screen.getByTestId('sameh-round-1').textContent).toContain('A♠')
  })

  it('explains a Sa\'aydeh round', async () => {
    const g = game('s', 'Win', '0000-00-00T00:00:00Z')
    const r0 = g.rounds[0]!
    g.rounds[0] = { ...r0, result: { round: 1, saaydeh: true, estimate_total: 12, over_under: 'Under', multiplier: 1, next_multiplier: 1, players: [], scores_after: [0, 0, 0, 0] } }
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ games: [g], dropped: {} }))
    renderPage()
    await waitFor(() => expect(screen.getByTestId('sameh-game-s')).toBeTruthy())
    fireEvent.click(screen.getByTestId('sameh-game-s').querySelector('button') as HTMLElement)
    expect(screen.getByTestId('sameh-saaydeh').textContent).toBe("Sa'aydeh")
  })

  it('merges stored and file games counting each id once, keeping the longer copy', () => {
    const shortCopy = game('x', 'Unfinished', '2026-12-01T00:00:00Z')
    const longCopy = { ...game('x', 'Win', '2026-12-01T00:00:00Z'), rounds: [...shortCopy.rounds, { ...shortCopy.rounds[0]!, round: 2 }] }
    const merged = mergeGames([shortCopy, game('y', 'Loss', '2026-12-05T00:00:00Z')], [longCopy])
    expect(merged.map((g) => g.id)).toEqual(['y', 'x'])
    expect(merged[1]?.rounds).toHaveLength(2)
  })
})
