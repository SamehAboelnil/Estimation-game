import { useState, useEffect, useCallback } from 'react'
import type React from 'react'
import { useNavigate } from 'react-router-dom'
import { useRoomStore } from '../store/roomStore'
import { useGameStore } from '../store/gameStore'
import { useAuthStore } from '../store/authStore'
import { wsClient } from '../lib/ws'
import type { WsMessage } from '../types/ws'
import { WaitingTable } from './WaitingTable'
import { BiddingTable } from './BiddingTable'
import { DashCallTable } from './DashCallTable'
import { PlayingTable } from './PlayingTable'
import { InviteTable } from './InviteTable'
import { CountdownOverlay } from './game/CountdownOverlay'
import { DealingScreen } from './game/DealingScreen'
import { WinnerConfirmModal } from './game/WinnerConfirmModal'
import { EstimationModal } from './game/EstimationModal'
import { RoundEndScoreboard } from './game/RoundEndScoreboard'
import { GameEndScoreboard } from './game/GameEndScoreboard'

// Suit index → display symbol
const SUIT_SYMBOLS = ['☀️', '♠', '♥', '♦', '♣']

export function GameRouter() {
  const navigate = useNavigate()

  // ── Room state ─────────────────────────────────────────────────────────────
  const roomPhase      = useRoomStore((s) => s.phase)
  const startCountdown = useRoomStore((s) => s.startCountdown)
  const isHost         = useRoomStore((s) => s.isHost)
  const roomId         = useRoomStore((s) => s.roomId)
  const applyRoomState        = useRoomStore((s) => s.applyRoomState)
  const applyPlayerJoinedRoom = useRoomStore((s) => s.applyPlayerJoinedRoom)
  const applyPlayerLeftRoom   = useRoomStore((s) => s.applyPlayerLeftRoom)
  const applyRoomStarting     = useRoomStore((s) => s.applyRoomStarting)
  const token          = useAuthStore((s) => s.accessToken)
  const setGameState   = useGameStore((s) => s.setGameState)
  const setOnlineMode  = useGameStore((s) => s.setOnlineMode)
  const mySlot         = useRoomStore((s) => s.mySlot)
  const slots          = useRoomStore((s) => s.slots)

  // ── Server error display ──────────────────────────────────────────────────
  const [serverError, setServerError] = useState<string | null>(null)
  useEffect(() => {
    if (!serverError) return
    const t = setTimeout(() => setServerError(null), 4000)
    return () => clearTimeout(t)
  }, [serverError])

  // ── WebSocket connection ───────────────────────────────────────────────────
  const handleWsMessage = useCallback((msg: WsMessage) => {
    if (msg.type === 'RoomState') {
      applyRoomState(msg.payload)
    } else if (msg.type === 'PlayerJoinedRoom') {
      applyPlayerJoinedRoom(msg.payload.slot, msg.payload.user_id, msg.payload.username)
    } else if (msg.type === 'PlayerLeftRoom') {
      applyPlayerLeftRoom(msg.payload.slot)
    } else if (msg.type === 'RoomStarting') {
      applyRoomStarting(msg.payload.countdown_seconds)
    } else if (msg.type === 'GameState') {
      setGameState(msg.payload.game_state)
    } else if (msg.type === 'Error') {
      console.error('[WS Error]', msg.payload.code, msg.payload.message)
      setServerError(`${msg.payload.code}: ${msg.payload.message}`)
    }
  }, [applyRoomState, applyPlayerJoinedRoom, applyPlayerLeftRoom, applyRoomStarting, setGameState])

  useEffect(() => {
    if (!roomId || !token) return
    wsClient.connect(roomId, token)
    const unsub = wsClient.subscribe(handleWsMessage)
    return () => { unsub() }
  }, [roomId, token, handleWsMessage])

  // Switch game store to online mode as soon as the room transitions to in_game.
  // This sets myPosition and player names so bids are sent correctly.
  useEffect(() => {
    if (roomPhase !== 'in_game') return
    let botCount = 0
    const names = slots.map((s) => {
      if (s.type === 'Human') return s.username
      if (s.type === 'Bot') return `Bot ${++botCount}`
      return 'Player'
    })
    setOnlineMode(mySlot ?? 0, names)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomPhase])

  // Show invite panel for ALL new games created by the host (public or private).
  const [showInvite, setShowInvite] = useState(() => isHost)

  useEffect(() => {
    if (isHost) setShowInvite(true)
  }, [isHost])

  // ── Game state ─────────────────────────────────────────────────────────────
  const gameUiPhase            = useGameStore((s) => s.uiPhase)
  const dealingSecondsRemaining = useGameStore((s) => s.dealingSecondsRemaining)
  const trumpSuitIdx           = useGameStore((s) => s.trumpSuitIdx)
  const trumpName              = useGameStore((s) => s.trumpName)
  const winnerBid              = useGameStore((s) => s.winnerBid)
  const turnSeconds            = useGameStore((s) => s.turnSeconds)
  const roundResults           = useGameStore((s) => s.roundResults)
  const isOver                 = useGameStore((s) => s.isOver)
  const isSaaydeh              = useGameStore((s) => s.isSaaydeh)
  const finalResults           = useGameStore((s) => s.finalResults)
  const playerNames            = useGameStore((s) => s.playerNames)
  const myPosition             = useGameStore((s) => s.myPosition)
  const gameState              = useGameStore((s) => s.gameState)
  const startNextRound         = useGameStore((s) => s.startNextRound)
  const confirmBid             = useGameStore((s) => s.confirmBid)
  const raiseBid               = useGameStore((s) => s.raiseBid)
  const submitEstimation       = useGameStore((s) => s.submitEstimation)

  // ── starting: WaitingTable + CountdownOverlay ──────────────────────────────
  if (roomPhase === 'starting') {
    const countdown = Math.max(0, Math.min(3, startCountdown ?? 3)) as 3 | 2 | 1 | 0
    return (
      <div className="w-full h-full relative">
        <WaitingTable />
        <CountdownOverlay count={countdown} visible={true} />
      </div>
    )
  }

  // ── waiting: InviteTable or WaitingTable ───────────────────────────────────
  if (roomPhase === 'waiting') {
    if (showInvite) {
      return <InviteTable />
    }
    return (
      <WaitingTable
        onInvite={isHost ? () => setShowInvite(true) : undefined}
      />
    )
  }

  // ── in_game ────────────────────────────────────────────────────────────────
  if (roomPhase === 'in_game') {
    const trumpSymbol = trumpSuitIdx !== null ? SUIT_SYMBOLS[trumpSuitIdx] : '☀️'
    const roundNum = gameState?.round_number ?? 1

    /** Wraps any game screen with a server-error toast (auto-dismisses after 4s). */
    const withError = (content: React.ReactNode) => (
      <div className="w-full h-full relative">
        {content}
        {serverError && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg text-sm font-bold"
            style={{ background: '#ef4444', color: '#fff', boxShadow: '0 4px 20px rgba(0,0,0,0.5)', maxWidth: '90vw', textAlign: 'center' }}>
            ⚠️ {serverError}
          </div>
        )}
      </div>
    )

    switch (gameUiPhase) {
      case 'dealing':
        return withError(
          <div className="w-full h-full relative">
            <PlayingTable />
            <DealingScreen
              secondsRemaining={dealingSecondsRemaining > 0 ? dealingSecondsRemaining : 10}
              onComplete={() => {}}
            />
          </div>
        )

      case 'dash':
        return withError(<DashCallTable />)

      case 'bidding':
        return withError(<BiddingTable />)

      case 'winnerConfirm':
        return withError(
          <div className="w-full h-full relative">
            <BiddingTable />
            <WinnerConfirmModal
              currentBid={winnerBid ?? 4}
              currentSuit={trumpSymbol}
              timerSeconds={turnSeconds}
              onConfirm={() => confirmBid()}
              onRaise={(amount) => raiseBid(amount)}
            />
          </div>
        )

      case 'estimation': {
        const bidsSoFar = roundResults
          .filter((r) => r.bid !== null && r.bid.type !== 'dash' && r.bid.type !== 'pass' && r.bid.type !== 'waiting')
          .map((r) => {
            const b = r.bid
            if (b && 'num' in b) return b.num
            return 0
          })
        return withError(
          <div className="w-full h-full relative">
            <BiddingTable />
            <EstimationModal
              trumpSuit={trumpSymbol}
              trumpName={trumpName ?? 'Open'}
              maxTricks={winnerBid ?? 13}
              bidsSoFar={bidsSoFar}
              timerSeconds={turnSeconds}
              onConfirm={(estimate) => submitEstimation(estimate)}
            />
          </div>
        )
      }

      case 'playing':
        return withError(<PlayingTable />)

      case 'roundEnd': {
        const scoreboardResults = roundResults.map((r, i) => {
          const bid = r.bid
          const bidNum = bid && 'num' in bid ? bid.num : 0
          const isDash = bid?.type === 'dash'
          const success = isDash
            ? r.tricksWon === 0
            : r.tricksWon === bidNum
          return {
            name: playerNames[i] ?? `Player ${i + 1}`,
            bid: bidNum,
            won: r.tricksWon,
            thisRound: r.pointsThisRound,
            total: r.runningTotal,
            isDash,
            success,
          }
        })
        return withError(
          <RoundEndScoreboard
            roundNumber={roundNum}
            totalRounds={18}
            isOver={isOver}
            isSaaydeh={isSaaydeh}
            results={scoreboardResults}
            onNextRound={() => startNextRound()}
          />
        )
      }

      case 'gameEnd': {
        const scores = finalResults?.scores ?? []
        const sorted = [...scores]
          .map((score, i) => ({ score, i }))
          .sort((a, b) => b.score - a.score)

        const rankMap = new Map<number, 1 | 2 | 3 | 4>()
        sorted.forEach(({ i }, idx) => rankMap.set(i, (idx + 1) as 1 | 2 | 3 | 4))

        const endResults = scores.map((score, i) => ({
          rank: rankMap.get(i) ?? 4 as 1 | 2 | 3 | 4,
          name: playerNames[i] ?? `Player ${i + 1}`,
          avatarUrl: '',
          finalScore: score,
          isLocalPlayer: i === myPosition,
        }))

        return withError(
          <GameEndScoreboard
            results={endResults}
            onPlayAgain={() => navigate('/')}
            onHome={() => navigate('/')}
          />
        )
      }

      default:
        return withError(<BiddingTable />)
    }
  }

  // ── fallback ───────────────────────────────────────────────────────────────
  return <WaitingTable />
}
