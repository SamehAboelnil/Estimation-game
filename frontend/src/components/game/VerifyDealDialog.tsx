import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog'
import type { RoundRecord } from '../../store/tableStore'
import type { Card } from '../../types/generated/Card'
import type { CompletedTrick } from '../../types/generated/CompletedTrick'
import type { DealAudit } from '../../types/generated/DealAudit'

/** Runs the engine's audit (game-core via WASM); injected so tests can use the Node build. */
export type AuditFn = (
  seed: string,
  commitment: string,
  seat: number,
  hand: Card[] | null,
  tricks: CompletedTrick[],
) => Promise<DealAudit>

interface VerifyDealDialogProps {
  record: RoundRecord | null
  mySeat: number
  audit: AuditFn
  onClose: () => void
}

type State = { kind: 'running' } | { kind: 'done'; audit: DealAudit } | { kind: 'error'; message: string }

function Mark({ ok }: { ok: boolean | null }) {
  if (ok === null) return <span aria-label="not available" style={{ color: '#a1a1aa' }}>–</span>
  return <span aria-label={ok ? 'passed' : 'failed'} style={{ color: ok ? '#22c55e' : '#ef4444' }}>{ok ? '✓' : '✗'}</span>
}

function Copyable({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="mt-2">
      <div style={{ color: '#a1a1aa', fontSize: 12 }}>{label}</div>
      <div className="flex items-center gap-2">
        <code data-testid={testId} className="flex-1 break-all" style={{ fontSize: 12, color: '#e4e4e7' }}>{value}</code>
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(value) }} className="px-2 py-1 rounded"
          style={{ background: '#2a2a2a', border: '1px solid #444', color: '#e4e4e7', fontSize: 12 }}>
          Copy
        </button>
      </div>
    </div>
  )
}

/** "Verify deal": re-deals from the revealed seed with the engine and shows three checks (D36). */
export function VerifyDealDialog({ record, mySeat, audit, onClose }: VerifyDealDialogProps) {
  const [state, setState] = useState<State>({ kind: 'running' })

  useEffect(() => {
    if (record === null || record.seed === null || record.commitment === null) return
    let live = true
    setState({ kind: 'running' })
    audit(record.seed, record.commitment, mySeat, record.handAtDeal, record.tricks).then(
      (a) => { if (live) setState({ kind: 'done', audit: a }) },
      (e: unknown) => { if (live) setState({ kind: 'error', message: e instanceof Error ? e.message : 'unknown error' }) },
    )
    return () => { live = false }
  }, [record, mySeat, audit])

  const result = state.kind === 'done' ? state.audit : null
  const verified = result !== null && result.commitment_ok && result.plays_ok && result.hand_ok !== false
  const title = state.kind === 'running' ? 'Verifying deal…' : verified ? 'Deal verified' : 'Deal could not be verified'

  return (
    <Dialog open={record !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent data-testid="verify-deal-dialog" style={{ background: '#1a1a1a', color: '#e4e4e7', maxWidth: 440 }}>
        <DialogHeader>
          <DialogTitle data-testid="verify-title">{title}</DialogTitle>
          <DialogDescription style={{ color: '#a1a1aa' }}>
            Round {record?.round}: the server committed to this shuffle before dealing; the engine re-deals from the revealed seed.
          </DialogDescription>
        </DialogHeader>
        {record !== null && (record.seed === null || record.commitment === null) && (
          <p data-testid="verify-unavailable" style={{ fontSize: 13 }}>This round has no revealed seed.</p>
        )}
        {state.kind === 'error' && <p data-testid="verify-error" style={{ color: '#ef4444', fontSize: 13 }}>{state.message}</p>}
        {result !== null && (
          <ul style={{ fontSize: 13 }} className="flex flex-col gap-1">
            <li data-testid="check-commitment"><Mark ok={result.commitment_ok} /> The seed matches the commitment shown at the deal</li>
            <li data-testid="check-hand"><Mark ok={result.hand_ok} /> Your hand is what the seed deals you{result.hand_ok === null ? ' (not captured: you joined mid-round)' : ''}</li>
            <li data-testid="check-plays"><Mark ok={result.plays_ok} /> Every card played came from the dealt hands</li>
          </ul>
        )}
        {record !== null && record.seed !== null && (
          <>
            <Copyable label="Seed" value={record.seed} testId="verify-seed" />
            {record.commitment !== null && <Copyable label="Commitment (sha256 of seed)" value={record.commitment} testId="verify-commitment" />}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
