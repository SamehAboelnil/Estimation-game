import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { initWasmNode } from './wasmNode'
import { auditDeal } from '../wasm/engine'
import { WasmGame } from '../wasm/pkg/game_wasm'
import { VerifyDealDialog } from '../components/game/VerifyDealDialog'
import { RoundEndScoreboard } from '../components/game/RoundEndScoreboard'
import { GameEndScoreboard } from '../components/game/GameEndScoreboard'
import type { RoundRecord } from '../store/tableStore'
import type { PlayerView } from '../types/generated/PlayerView'
import { workedExample, tiedFinal } from './fixtures/views'

const SEED = '01'.repeat(32)
const audit = (...a: Parameters<typeof auditDeal>) => Promise.resolve(auditDeal(...a))
const names = ['A', 'B', 'C', 'D']

function honest(): RoundRecord {
  const view = JSON.parse(new WasmGame(SEED, '03'.repeat(32)).view(0)) as PlayerView
  return { round: 1, commitment: view.deal_commitment, handAtDeal: view.hand, tricks: [], seed: SEED, void: false }
}

describe('VerifyDealDialog with the real WASM audit', () => {
  beforeAll(() => initWasmNode())

  it('shows three checks for an honest record', async () => {
    render(<VerifyDealDialog record={honest()} mySeat={0} audit={audit} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('verify-title').textContent).toBe('Deal verified'))
    for (const id of ['check-commitment', 'check-hand', 'check-plays']) {
      expect(screen.getByTestId(id).textContent).toContain('✓')
    }
    expect(screen.getByTestId('verify-seed').textContent).toBe(SEED)
    expect(screen.getByTestId('verify-commitment').textContent).toBe(honest().commitment)
  })

  it('fails on a tampered seed', async () => {
    render(<VerifyDealDialog record={{ ...honest(), seed: '02'.repeat(32) }} mySeat={0} audit={audit} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('verify-title').textContent).toBe('Deal could not be verified'))
    expect(screen.getByTestId('check-commitment').textContent).toContain('✗')
    expect(screen.getByTestId('check-hand').textContent).toContain('✗')
  })

  it('a rejoin mid-round (no hand) still verifies, hand shown as not captured', async () => {
    render(<VerifyDealDialog record={{ ...honest(), handAtDeal: null }} mySeat={0} audit={audit} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('verify-title').textContent).toBe('Deal verified'))
    expect(screen.getByTestId('check-hand').textContent).toContain('not captured')
  })
})

describe('Verify links', () => {
  it('round-end link fires onVerify and is absent without it', () => {
    const onVerify = vi.fn()
    const { rerender } = render(<RoundEndScoreboard round={1} totalRounds={18} result={workedExample} voided={null} names={names} mySeat={0} onVerify={onVerify} />)
    fireEvent.click(screen.getByTestId('verify-deal-link'))
    expect(onVerify).toHaveBeenCalled()
    rerender(<RoundEndScoreboard round={1} totalRounds={18} result={workedExample} voided={null} names={names} mySeat={0} />)
    expect(screen.queryByTestId('verify-deal-link')).toBeNull()
  })

  it('game-end lists rounds including void ones', () => {
    const onVerify = vi.fn()
    render(<GameEndScoreboard result={tiedFinal} names={names} mySeat={0} onHome={() => {}} verifiable={[{ round: 1, void: false }, { round: 2, void: true }]} onVerify={onVerify} />)
    expect(screen.getByTestId('verify-round-2').textContent).toContain('void')
    fireEvent.click(screen.getByTestId('verify-round-1'))
    expect(onVerify).toHaveBeenCalledWith(1)
  })
})
