import { useEffect, useState, type ReactNode } from 'react'
import { useRoomStore, useRoomPhase } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import { startOfflineGame } from '../lib/offline'
import { useNavigate } from 'react-router-dom'
import { uiPhaseOf, seatNames } from '../lib/viewSelectors'
import { useGameSounds } from '../hooks/useGameSounds'
import { confirmChoices, estimateChoices } from '../lib/legal'
import { useStartCountdown } from '../hooks/useStartCountdown'
import { WaitingTable } from './WaitingTable'
import { BiddingTable } from './BiddingTable'
import { DashCallTable } from './DashCallTable'
import { PlayingTable } from './PlayingTable'
import { InviteTable } from './InviteTable'
import { TableShell } from './TableShell'
import { CountdownOverlay } from './game/CountdownOverlay'
import { DealingScreen } from './game/DealingScreen'
import { WinnerConfirmModal } from './game/WinnerConfirmModal'
import { EstimationModal } from './game/EstimationModal'
import { RoundEndScoreboard } from './game/RoundEndScoreboard'
import { GameEndScoreboard } from './game/GameEndScoreboard'
import { VerifyDealDialog } from './game/VerifyDealDialog'
import { auditDealBrowser } from '../wasm/engine'

const ERROR_TOAST_MS = 4000

/** Wall clock for phase derivation; ticks only while the preview window is open. */
function useNow(until: number | null): number {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    setNow(performance.now())
    if (until === null || performance.now() >= until) return
    const id = setInterval(() => {
      const t = performance.now()
      setNow(t)
      if (t >= until) clearInterval(id)
    }, 250)
    return () => clearInterval(id)
  }, [until])
  return now
}

function StartingTable({ startsInMs }: { startsInMs: number | null }) {
  const secs = useStartCountdown(startsInMs)
  const count = Math.max(0, Math.min(3, secs)) as 3 | 2 | 1 | 0
  return (
    <div className="w-full h-full relative">
      <WaitingTable />
      <CountdownOverlay count={count} visible={true} />
    </div>
  )
}

/** Final standings; Home leaves the room (explicit Leave, D27) and returns to the start screen. */
function GameEndView({ onVerify }: { onVerify: (round: number) => void }) {
  const view = useTableStore((s) => s.view)
  const room = useTableStore((s) => s.room)
  const leaveRoom = useRoomStore((s) => s.leaveRoom)
  const offline = useTableStore((s) => s.transport?.kind === 'local')
  const history = useTableStore((s) => s.history)
  const navigate = useNavigate()
  if (view === null || view.final_result === null) return null
  const me = seatNames(room)[view.seat] ?? ''
  return (
    <GameEndScoreboard
      result={view.final_result}
      names={seatNames(room)}
      mySeat={view.seat}
      onHome={() => { void leaveRoom().then(() => navigate('/')) }}
      onPlayAgain={offline ? () => startOfflineGame(me !== '' ? me : 'You') : undefined}
      verifiable={offline ? undefined : history.filter((r) => r.seed !== null).map((r) => ({ round: r.round, void: r.void }))}
      onVerify={offline ? undefined : onVerify}
    />
  )
}

/** Shown until the first room snapshot; Home forgets the remembered room and leaves (the socket may never connect). */
function ConnectingScreen() {
  const navigate = useNavigate()
  return (
    <div data-testid="connecting" className="w-full h-full flex flex-col items-center justify-center" style={{ background: '#0f1f0d', color: '#a1a1aa', fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>
      CONNECTING…
      <button data-testid="connecting-home" onClick={() => { useRoomStore.getState().reset(); navigate('/') }}
        className="mt-6 px-6 py-2 rounded-lg text-sm" style={{ background: '#333', border: '1px solid #555', color: '#e4e4e7', cursor: 'pointer' }}>
        Home
      </button>
    </div>
  )
}

/** Picks the screen from `uiPhaseOf(room, view, previewUntil, now)`. Never stores the phase. */
export function GameRouter() {
  const room = useTableStore((s) => s.room)
  const view = useTableStore((s) => s.view)
  const previewUntil = useTableStore((s) => s.previewUntil)
  const deadlineAt = useTableStore((s) => s.deadlineAt)
  const error = useTableStore((s) => s.error)
  const status = useTableStore((s) => s.status)
  const act = useTableStore((s) => s.act)
  const isHost = useRoomStore((s) => s.isHost)
  const roomPhase = useRoomPhase()
  const voided = useTableStore((s) => s.voided)
  const history = useTableStore((s) => s.history)
  const offline = useTableStore((s) => s.transport?.kind === 'local')
  const [verifyRound, setVerifyRound] = useState<number | null>(null)
  useGameSounds()
  const now = useNow(previewUntil)
  const phase = uiPhaseOf(room, view, previewUntil, now)

  const [showInvite, setShowInvite] = useState(() => isHost)
  useEffect(() => {
    if (isHost) setShowInvite(true)
  }, [isHost])

  const [toast, setToast] = useState<string | null>(null)
  useEffect(() => {
    if (error === null) return
    setToast(`${error.code}: ${error.message}`)
    const t = setTimeout(() => setToast(null), ERROR_TOAST_MS)
    return () => clearTimeout(t)
  }, [error])

  const withChrome = (content: ReactNode) => (
    <div className="w-full h-full relative">
      {content}
      <VerifyDealDialog
        record={verifyRound === null ? null : (history.find((r) => r.round === verifyRound) ?? null)}
        mySeat={view?.seat ?? 0}
        audit={auditDealBrowser}
        onClose={() => setVerifyRound(null)}
      />
      {toast !== null && (
        <div data-testid="server-error" className="absolute top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg text-sm font-bold"
          style={{ background: '#ef4444', color: '#fff', boxShadow: '0 4px 20px rgba(0,0,0,0.5)', maxWidth: '90vw', textAlign: 'center' }}>
          ⚠️ {toast}
        </div>
      )}
      {status === 'reconnecting' && (
        <div data-testid="reconnecting" className="absolute bottom-2 left-1/2 -translate-x-1/2 z-50 px-3 py-1 rounded-lg text-xs"
          style={{ background: 'rgba(0,0,0,0.7)', color: '#eab308' }}>
          Reconnecting…
        </div>
      )}
    </div>
  )

  switch (phase) {
    case 'connecting':
      return withChrome(<ConnectingScreen />)

    case 'waiting':
      if (showInvite && roomPhase === 'waiting') return withChrome(<InviteTable />)
      return withChrome(<WaitingTable onInvite={isHost ? () => setShowInvite(true) : undefined} />)

    case 'starting':
      return withChrome(<StartingTable startsInMs={room?.starts_in_ms ?? null} />)

    case 'preview': {
      const left = Math.max(1, Math.ceil(((previewUntil ?? now) - now) / 1000))
      return withChrome(
        <TableShell testId="preview-table" overlay={<DealingScreen key={view?.round} secondsRemaining={left} onComplete={() => {}} />} />,
      )
    }

    case 'dash':
      return withChrome(<DashCallTable />)

    case 'auction':
      return withChrome(<BiddingTable />)

    case 'confirm': {
      const choices = view ? confirmChoices(view) : { raises: [] }
      const mine = choices.confirm !== undefined || choices.raises.length > 0
      const call = view?.high_call ?? null
      return withChrome(
        <BiddingTable
          overlay={mine && call !== null ? (
            <WinnerConfirmModal key={view?.round} call={call} confirm={choices.confirm} raises={choices.raises} deadlineAt={deadlineAt} onAct={act} />
          ) : undefined}
        />,
      )
    }

    case 'estimation': {
      const est = view ? estimateChoices(view) : { options: [], superCalls: [] }
      const mine = est.options.length > 0 || est.superCalls.length > 0
      const callerNum = view !== null && view.caller !== null ? (view.high_call?.num ?? view.seats[view.caller]?.estimate ?? null) : null
      return withChrome(
        <BiddingTable
          overlay={mine ? (
            <EstimationModal key={view?.round} trump={view?.trump ?? view?.preset_trump ?? null} callerNum={callerNum} options={est.options} superCalls={est.superCalls} deadlineAt={deadlineAt} onAct={act} />
          ) : undefined}
        />,
      )
    }

    case 'playing':
      return withChrome(<PlayingTable />)

    case 'roundEnd':
      if (view === null) return withChrome(null)
      return withChrome(
        <RoundEndScoreboard
          round={view.round}
          totalRounds={view.total_rounds}
          result={view.last_result !== null && view.last_result.round === view.round ? view.last_result : null}
          voided={voided !== null && voided.round === view.round ? voided : null}
          names={seatNames(room)}
          mySeat={view.seat}
          onVerify={!offline && history.some((r) => r.round === view.round && r.seed !== null) ? () => setVerifyRound(view.round) : undefined}
        />,
      )

    case 'gameEnd':
      return withChrome(<GameEndView onVerify={setVerifyRound} />)
  }
}
