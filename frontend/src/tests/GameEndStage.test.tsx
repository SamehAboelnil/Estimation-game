import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { GameEndScoreboard } from '../components/game/GameEndScoreboard'
import { tiedFinal } from './fixtures/views'

const reduce = vi.hoisted(() => ({ value: false }))
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => reduce.value }))

const names = ['Ann', 'Bea', 'Cy', 'Di']

describe('GameEndScoreboard winner stage (D76)', () => {
  it('every tied first place is a winner on the stage; the others are not', () => {
    reduce.value = false
    render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={0} onHome={() => {}} />)
    expect(screen.getByTestId('winner-card-1')).toBeTruthy()
    expect(screen.getByTestId('winner-card-2')).toBeTruthy()
    expect(screen.queryByTestId('winner-card-0')).toBeNull()
    expect(screen.queryByTestId('winner-card-3')).toBeNull()
    expect(screen.getByTestId('place-pill').textContent).toBe('3rd')
  })

  it('Home works at once and Play again exists only when the caller offers it', () => {
    reduce.value = false
    const onHome = vi.fn()
    const { unmount } = render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={0} onHome={onHome} />)
    fireEvent.click(screen.getByTestId('game-end-home'))
    expect(onHome).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('game-end-play-again')).toBeNull()
    unmount()
    render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={0} onHome={onHome} onPlayAgain={() => {}} />)
    expect(screen.getByTestId('game-end-play-again')).toBeTruthy()
  })

  it('the winner score counts up and lands on the server total inside 3 s', async () => {
    reduce.value = false
    render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={1} onHome={() => {}} />)
    expect(screen.getByTestId('winner-score-1').textContent).toBe('0')
    await waitFor(() => expect(screen.getByTestId('winner-score-1').textContent).toBe('80'), { timeout: 3000 })
  })

  it('with reduced motion the score is final at once and the rays do not spin', () => {
    reduce.value = true
    render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={1} onHome={() => {}} />)
    expect(screen.getByTestId('winner-score-1').textContent).toBe('80')
    expect(screen.getByTestId('winner-rays').className).not.toContain('animate-rays')
  })
})