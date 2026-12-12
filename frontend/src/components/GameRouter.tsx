import { SAMEH_TEXT } from '../config/samehText'
import { useEffect, useState, type ReactNode } from 'react'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import { useAuthStore } from '../store/authStore'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'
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
import { TableShell } from './TableShell'
import { CountdownOverlay } from './game/CountdownOverlay'
import { DealingScreen } from './game/DealingScreen'
import { WinnerConfirmModal } from './game/WinnerConfirmModal'
import { EstimationModal } from './game/EstimationModal'
import { RoundEndScoreboard } from './game/RoundEndScoreboard'
import { GameEndScoreboard } from './game/GameEndScoreboard'
import { AddFriendButton } from './friends/AddFriendButton'
import { VerifyDealDialog } from './game/VerifyDealDialog'
import { auditDealBrowser } from '../wasm/engine'

import { TABLE_TEXT } from '../config/tableText'
import { errorText } from '../config/errorText'
import { avatarUrlFor } from '../lib/avatars'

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
  const avatars = [0, 1, 2, 3].map((seat) => avatarUrlFor(room?.seats[seat], seat))
  return (
    <>
    <TableShell testId="game-end-table" showHand={false} handNote={false} chat={false} overlay={
    <GameEndScoreboard
      result={view.final_result}
      names={seatNames(room)}
      mySeat={view.seat}
      avatars={avatars}
      onHome={() => { void leaveRoom().then(() => navigate('/')) }}
      onPlayAgain={offline ? () => startOfflineGame(me !== '' ? me : 'You') : undefined}
      verifiable={offline ? undefined : history.filter((r) => r.seed !== null).map((r) => ({ round: r.round, void: r.void }))}
      onVerify={offline ? undefined : onVerify}
      renderAction={offline ? undefined : (seat) => {
        const occ = room?.seats[seat]
        return typeof occ === 'object' && 'Human' in occ ? <AddFriendButton userId={occ.Human.user_id} /> : null
      }}
    />
    } />
      {offline && (
        <button data-testid="sameh-link" onClick={() => navigate('/sameh')}
          style={{ position: 'fixed', top: 8, right: 8, zIndex: 5, background: 'none', border: 'none', color: '#a1a1aa', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>
          {SAMEH_TEXT.link}
        </button>
      )}
    </>
  )
}

/** A stand-in lobby snapshot before the server's first one: only the viewer is seated, the rest are Empty. */
function provisionalRoom(roomId: string | null, mySlot: number | null, me: { id: string; username: string; avatar?: { face: number; color: number } | null } | null): RoomStateMsg {
  const seats: RoomStateMsg['seats'] = ['Empty', 'Empty', 'Empty', 'Empty']
  seats[mySlot ?? 0] = { Human: { user_id: me?.id ?? '', username: me?.username ?? 'You', connected: true, avatar: me?.avatar ?? { face: 0, color: 0 } } }
  return { room_id: roomId ?? '', status: 'Waiting', private: false, invite_code: null, turn_seconds: 10, starts_in_ms: null, host: null, bots_in_ms: null, start_in_ms: null, seats }
}

/** Shown until the first room snapshot; Home forgets the remembered room and leaves (the socket may never connect). */
function ConnectingScreen() {
  const navigate = useNavigate()
  return (
    <div data-testid="connecting" className="w-full h-full flex flex-col items-center justify-center" style={{ background: '#0f1f0d', color: '#a1a1aa', fontFamily: 'var(--font-display)', letterSpacing: 2 }}>
      CONNECTING…
      <button data-testid="connecting-home" onClick={() => { useRoomStore.getState().reset(); navigate('/') }}
        className="mt-6 px-6 py-2 rounded-lg text-sm" style={{ background: '#333', border: '1px solid #555', color: '#e4e4e7', cursor: 'pointer' }}>
        Home
      </button>
    </div>
  )
}

/** D50: the room is gone (the game ended and its room closed), so there is nothing to reconnect to. */
function EndedNotice() {
  const navigate = useNavigate()
  return (
    <div data-testid="game-ended" className="w-full h-full flex flex-col items-center justify-center gap-3 text-center px-6" style={{ background: '#0f1f0d', color: '#e4e4e7', fontFamily: 'var(--font-display)' }}>
      <p className="text-lg font-bold">{TABLE_TEXT.endedTitle}</p>
      <p className="text-sm" style={{ color: '#a1a1aa' }}>{TABLE_TEXT.endedBody}</p>
      <button data-testid="ended-home" onClick={() => { useRoomStore.getState().reset(); navigate('/') }}
        className="mt-3 px-6 py-2 rounded-lg" style={{ background: '#16a34a', color: '#fff', cursor: 'pointer' }}>
        {TABLE_TEXT.home}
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
  // Only a fresh join knows its seat; a resumed or re-entered room has none and shows the plain connecting screen.
  const joined = useRoomStore((s) => s.phase === 'joined' && s.mySlot !== null)
  const roomId = useRoomStore((s) => s.roomId)
  const mySlot = useRoomStore((s) => s.mySlot)
  const me = useAuthStore((s) => s.user)
  const voided = useTableStore((s) => s.voided)
  const history = useTableStore((s) => s.history)
  const offline = useTableStore((s) => s.transport?.kind === 'local')
  const [verifyRound, setVerifyRound] = useState<number | null>(null)
  useGameSounds()
  const now = useNow(previewUntil)
  const phase = uiPhaseOf(room, view, previewUntil, now)

  const [toast, setToast] = useState<string | null>(null)
  useEffect(() => {
    if (error === null || error.code === 'NOT_IN_ROOM') return
    setToast(errorText(error.code))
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
      {status === 'replaced' && (
        <div data-testid="replaced" className="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-4 text-center px-6" style={{ background: 'rgba(0,0,0,0.88)', color: '#e4e4e7' }}>
          <p className="text-lg font-bold">{TABLE_TEXT.replacedTitle}</p>
          <p className="text-sm" style={{ color: '#a1a1aa' }}>{TABLE_TEXT.replacedBody}</p>
          <button data-testid="use-this-tab" onClick={() => useTableStore.getState().transport?.open()}
            className="px-6 py-2 rounded-lg" style={{ background: '#16a34a', color: '#fff', cursor: 'pointer' }}>
            {TABLE_TEXT.useThisTab}
          </button>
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

  // The room is gone. Keep the final scores on screen; a started game without them, or no snapshot, gets the notice.
  const roomGone = error?.code === 'NOT_IN_ROOM'
  const started = room !== null && (room.status === 'InProgress' || room.status === 'Finished')
  if (roomGone && (room === null || (started && view?.final_result == null))) return withChrome(<EndedNotice />)

  switch (phase) {
    case 'connecting':
      // Joined but no snapshot yet: the player already sits at the table (own seat, others Empty).
      if (joined) return withChrome(<WaitingTable provisional={provisionalRoom(roomId, mySlot, me)} />)
      return withChrome(<ConnectingScreen />)

    case 'waiting':
      return withChrome(<WaitingTable />)

    case 'starting':
      return withChrome(<StartingTable startsInMs={room?.starts_in_ms ?? null} />)

    case 'preview': {
      const left = Math.max(1, Math.ceil(((previewUntil ?? now) - now) / 1000))
      return withChrome(
        <TableShell testId="preview-table" popup>
          <DealingScreen key={view?.round} secondsRemaining={left} onComplete={() => {}} />
        </TableShell>,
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
        <TableShell testId="round-end-table" showHand={false} handNote={false} chat={false} overlay={
          <RoundEndScoreboard
            round={view.round}
            totalRounds={view.total_rounds}
            result={view.last_result !== null && view.last_result.round === view.round ? view.last_result : null}
            voided={voided !== null && voided.round === view.round ? voided : null}
            names={seatNames(room)}
            mySeat={view.seat}
            onVerify={!offline && history.some((r) => r.round === view.round && r.seed !== null) ? () => setVerifyRound(view.round) : undefined}
          />
        } />,
      )

    case 'gameEnd':
      return withChrome(<GameEndView onVerify={setVerifyRound} />)
  }
}
