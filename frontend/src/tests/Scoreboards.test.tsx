import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RoundEndScoreboard } from '../components/game/RoundEndScoreboard'
import { GameEndScoreboard } from '../components/game/GameEndScoreboard'
import { GameRouter } from '../components/GameRouter'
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
  it('RoundOver renders the round scoreboard from view.last_result', async () => {
    await seedTable(makeView({ type: 'RoundOver' }, [], { last_result: workedExample }), makeRoom('InProgress'))
    render(<GameRouter />)
    expect(screen.getAllByTestId(/^round-row-/)).toHaveLength(4)
  })

  it('RoundOver with a RoundVoid event shows the void notice', async () => {
    await seedTable(makeView({ type: 'RoundOver' }, [], { round: 5 }), makeRoom('InProgress'))
    useTableStore.setState({ voided: { round: 5, nextMultiplier: 2 } })
    render(<GameRouter />)
    expect(screen.getByTestId('void-notice')).toBeTruthy()
  })

  it('GameOver renders the final standings', async () => {
    await seedTable(makeView({ type: 'GameOver' }, [], { final_result: tiedFinal }), makeRoom('Finished'))
    render(<MemoryRouter><GameRouter /></MemoryRouter>)
    expect(screen.getByTestId('game-end-scoreboard')).toBeTruthy()
  })
})
