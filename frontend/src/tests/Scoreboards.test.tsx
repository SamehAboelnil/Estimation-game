import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RoundEndScoreboard } from '../components/game/RoundEndScoreboard'
import { GameEndScoreboard } from '../components/game/GameEndScoreboard'
import { GameRouter } from '../components/GameRouter'
import { PlayingTable } from '../components/PlayingTable'
import { TICK_STAGGER_MS, tickDelay } from '../components/game/ScoreTicker'
import { useTableStore } from '../store/tableStore'
import { useRoomStore } from '../store/roomStore'
import { makeRoom, makeView, seedTable, workedExample, tiedFinal } from './fixtures/views'
import type { RoundResult } from '../types/generated/RoundResult'

vi.mock('../components/friends/RoomInviteButton', async () => { const { InviteButton } = await import('../components/InviteButton'); return { RoomInviteButton: (p: { message: string; url: string }) => <InviteButton message={p.message} url={p.url} /> } })
vi.mock('../components/friends/AddFriendButton', () => ({ AddFriendButton: () => null }))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))
vi.mock('../lib/sounds', () => ({ playSound: vi.fn(), resumeAudio: vi.fn() }))

const names = ['Ann', 'Bot 2', 'Bot 3', 'Bot 4']

beforeEach(() => {
  useRoomStore.setState({ phase: 'joined' })
  useTableStore.getState().disconnect()
})

describe('RoundEndScoreboard', () => {
  it('renders the worked example numbers exactly as supplied', () => {
    render(<RoundEndScoreboard round={1} totalRounds={18} result={workedExample} voided={null} names={names} mySeat={0} />)
    expect(screen.getAllByTestId(/^round-row-/)).toHaveLength(4)
    expect(screen.getByTestId('round-points-0').textContent).toBe('+35')
    expect(screen.getByTestId('round-points-1').textContent).toBe('-1')
    expect(within(screen.getByTestId('round-row-0')).getByText('35', { selector: 'span:last-child' })).toBeTruthy()
    expect(screen.queryByTestId('saaydeh-banner')).toBeNull()
    expect(screen.queryByTestId('next-multiplier')).toBeNull()
  })

  it("Sa'aydeh shows the banner and the next multiplier from the result", () => {
    const result: RoundResult = { ...workedExample, saaydeh: true, next_multiplier: 2 }
    render(<RoundEndScoreboard round={1} totalRounds={18} result={result} voided={null} names={names} mySeat={0} />)
    expect(screen.getByTestId('saaydeh-banner')).toBeTruthy()
    expect(screen.getByTestId('next-multiplier').textContent).toContain('×2')
  })

  it('a multiplied round shows its multiplier', () => {
    render(<RoundEndScoreboard round={2} totalRounds={18} result={{ ...workedExample, multiplier: 2 }} voided={null} names={names} mySeat={0} />)
    expect(screen.getByTestId('round-multiplier').textContent).toContain('×2')
  })

  it('void round shows the notice and no rows', () => {
    render(<RoundEndScoreboard round={5} totalRounds={18} result={null} voided={{ round: 5, nextMultiplier: 2 }} names={names} mySeat={0} />)
    expect(screen.getByTestId('void-notice')).toBeTruthy()
    expect(screen.getByTestId('next-multiplier').textContent).toContain('×2')
    expect(screen.queryAllByTestId(/^round-row-/)).toHaveLength(0)
  })
})

describe('GameEndScoreboard', () => {
  it('tied seats share rank 1 and are ordered by score', () => {
    render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={0} onHome={() => {}} />)
    expect(screen.getByTestId('final-row-1').getAttribute('data-rank')).toBe('1')
    expect(screen.getByTestId('final-row-2').getAttribute('data-rank')).toBe('1')
    expect(screen.getByTestId('final-row-0').getAttribute('data-rank')).toBe('3')
    expect(screen.getByTestId('final-row-3').getAttribute('data-rank')).toBe('4')
    expect(screen.getByTestId('result-headline').textContent).toBe('Shared win')
    expect(screen.getByTestId('result-place').textContent).toBe('You finished 3rd')
  })

  it('Home calls onHome', () => {
    const onHome = vi.fn()
    render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={0} onHome={onHome} />)
    fireEvent.click(screen.getByTestId('game-end-home'))
    expect(onHome).toHaveBeenCalled()
  })
})

describe('GameRouter end screens', () => {
  it('RoundOver is the same table scored in place: tickers, a result line, no blocking panel; Details opens the full sheet', async () => {
    await seedTable(makeView({ type: 'RoundOver' }, [], { last_result: workedExample }), makeRoom('InProgress'))
    render(<GameRouter />)
    expect(screen.getByTestId('round-end-table')).toBeTruthy()
    expect(screen.getByTestId('my-hand')).toBeTruthy()
    expect(screen.queryByTestId('round-end-scoreboard')).toBeNull()
    expect(screen.getByTestId('round-end-line').textContent).toBe('Round 1 scored. You made your bid, +35')
    const chip = (seat: number) => within(screen.getByTestId(`seat-${seat}`)).getByTestId('score-chip')
    expect(chip(0).getAttribute('data-result')).toBe('win')
    expect(chip(1).getAttribute('data-result')).toBe('loss')
    expect(within(screen.getByTestId('seat-0')).getByTestId('score-delta').textContent).toBe('+35')
    expect(within(screen.getByTestId('seat-1')).getByTestId('score-delta').textContent).toBe('−1')
    // D78 ids: the chip carries data-result (from made, not the sign), the floating delta its own id.
    expect(screen.getByTestId('seat-0-score').getAttribute('data-result')).toBe('win')
    expect(screen.getByTestId('seat-1-score').getAttribute('data-result')).toBe('loss')
    expect(screen.getByTestId('seat-0-score-delta').textContent).toBe('+35')
    expect(screen.getByTestId('seat-1-score-delta').textContent).toBe('−1')
    // The chip counts from (to - delta) to the server's new total.
    expect(chip(0).textContent).toContain('0')
    await waitFor(() => expect(chip(0).textContent).toContain('35'), { timeout: 4000 })
    await waitFor(() => expect(chip(3).textContent).toContain('-1'), { timeout: 4000 })

    fireEvent.click(screen.getByTestId('round-scores-button'))
    expect(within(screen.getByTestId('round-details-sheet')).getAllByTestId(/^round-row-/)).toHaveLength(4)
    expect(within(screen.getByTestId('table-overlay')).getByTestId('round-end-scoreboard')).toBeTruthy()
    fireEvent.click(screen.getByTestId('round-details-close'))
    expect(screen.queryByTestId('round-end-scoreboard')).toBeNull()
  })

  it('Verify deal, Sa\u0027aydeh and multipliers live only on the Details sheet, never on the seats (D36, D61, D78)', async () => {
    const onVerify = vi.fn()
    await seedTable(makeView({ type: 'RoundOver' }, [], { last_result: { ...workedExample, saaydeh: true, multiplier: 2 } }), makeRoom('InProgress'))
    render(<PlayingTable testId="round-end-table" roundEnd={{ onVerify }} />)
    expect(screen.queryByTestId('verify-deal-link')).toBeNull()
    expect(screen.queryByTestId('saaydeh-banner')).toBeNull()
    expect(screen.queryByTestId('round-multiplier')).toBeNull()
    fireEvent.click(screen.getByTestId('round-scores-button'))
    const sheet = screen.getByTestId('round-details-sheet')
    expect(within(sheet).getByTestId('round-end-scoreboard')).toBeTruthy()
    fireEvent.click(within(sheet).getByTestId('verify-deal-link'))
    expect(onVerify).toHaveBeenCalled()
    expect(within(sheet).getByTestId('saaydeh-banner')).toBeTruthy()
  })

  it('the viewer ticks first, then the others clockwise, ~180 ms apart (D78)', () => {
    expect([2, 3, 0, 1].map((s) => tickDelay(s, 2))).toEqual([0, 180, 360, 540])
    expect(TICK_STAGGER_MS).toBe(180)
  })

  it('a missed bid says so with the explicit minus sign', async () => {
    await seedTable(makeView({ type: 'RoundOver' }, [], { seat: 1, last_result: workedExample }), makeRoom('InProgress'))
    render(<GameRouter />)
    expect(screen.getByTestId('round-end-line').textContent).toBe('Round 1 scored. You missed your bid, −1')
    expect(screen.getByTestId('instruction-line').getAttribute('data-tone')).toBe('info')
  })

  it('RoundOver with a RoundVoid event shows the void line and no ticker; Details has the void notice', async () => {
    await seedTable(makeView({ type: 'RoundOver' }, [], { round: 5 }), makeRoom('InProgress'))
    useTableStore.setState({ voided: { round: 5, nextMultiplier: 2 } })
    render(<GameRouter />)
    expect(screen.getByTestId('instruction-line-text').textContent).toBe('Round 5 void. Everyone passed.')
    expect(screen.queryAllByTestId('score-delta')).toHaveLength(0)
    expect(screen.queryAllByTestId(/^seat-\d-score-delta$/)).toHaveLength(0)
    expect(screen.queryByTestId('void-notice')).toBeNull()
    fireEvent.click(screen.getByTestId('round-scores-button'))
    expect(screen.getByTestId('void-notice')).toBeTruthy()
    expect(screen.getByTestId('next-multiplier').textContent).toContain('×2')
  })

  it('the Details sheet closes when the next round starts; Verify deal stays in it', async () => {
    await seedTable(makeView({ type: 'RoundOver' }, [], { last_result: workedExample }), makeRoom('InProgress'))
    render(<GameRouter />)
    fireEvent.click(screen.getByTestId('round-scores-button'))
    expect(screen.getByTestId('round-end-scoreboard')).toBeTruthy()
    act(() => { useTableStore.setState({ view: makeView({ type: 'Playing', payload: { turn: 2 } }, [], { round: 2 }) }) })
    expect(screen.queryByTestId('round-end-scoreboard')).toBeNull()
    expect(screen.queryByTestId('round-details')).toBeNull()
  })
  it('GameOver renders the final standings', async () => {
    await seedTable(makeView({ type: 'GameOver' }, [], { final_result: tiedFinal }), makeRoom('Finished'))
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('game-end-scoreboard')).toBeTruthy()
  })
})
