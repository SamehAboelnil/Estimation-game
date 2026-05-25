import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useGameStore } from '../store/gameStore'
import { wsClient } from '../lib/ws'
import { getGameSettings } from '../config/gameSettings'
import { sortHand } from '../lib/cardSort'
import { playSound, resumeAudio } from '../lib/sounds'
import { autoPickCard } from '../components/game/PlayerArea'
import { useCountdown } from '../hooks/useCountdown'
import PlayerArea from '../components/game/PlayerArea'
import Pot from '../components/game/Pot'
import ScoreBar from '../components/game/ScoreBar'
import RoundBox from '../components/game/RoundBox'
import LastPlayed from '../components/game/LastPlayed'
import DashOverlay from '../components/game/DashOverlay'
import BidOverlay from '../components/game/BidOverlay'
import StatusPopup from '../components/game/StatusPopup'
import ScoreBoard from '../components/game/ScoreBoard'
import { ScoreWidget } from '../components/game/ScoreWidget'
import PreviewCountdown from '../components/game/PreviewCountdown'
import { TrumpIndicator } from '../components/game/TrumpIndicator'
import WaitingOverlay from '../components/game/WaitingOverlay'
import '../components/game/game.css'

// Read settings once at module level so all component props are consistent
const settings = getGameSettings()

export default function Game() {
  const navigate = useNavigate()
  const store = useGameStore()
  const {
    gameState,
    uiPhase,
    bidDisplays,
    lastFourCards,
    playerNames,
    showPopup,
    popupTitle,
    popupBody,
    showScoreBoard,
    roundResults,
    mode,
    myPosition,
    startNewGame,
    beginDashPhase,
    setDashDecision,
    submitBid,
    submitPass,
    submitPlayCard,
    startNextRound,
    applyServerGameState,
  } = store

  // ── Avoid badge state: cleared when a new trick starts ───────────────────
  // We track the trick index (number of completed tricks) to know when to clear.
  const [avoidVisible, setAvoidVisible] = useState(false)
  const avoidTrickRef = useRef<number>(-1)  // trick # when avoid was triggered

  function showAvoidBadge() {
    playSound('avoid')
    setAvoidVisible(true)
    // Store which trick triggered the badge so we can clear it on the next trick
    avoidTrickRef.current = gameState?.tricks_won.reduce((a, b) => a + b, 0) ?? 0
  }

  // Clear avoid badge when a new trick begins (pot is swept)
  const prevTrickCount = useRef<number>(0)
  useEffect(() => {
    if (!gameState) return
    const completedTricks = gameState.tricks_won.reduce((a, b) => a + b, 0)
    if (completedTricks > prevTrickCount.current) {
      prevTrickCount.current = completedTricks
      if (avoidVisible) setAvoidVisible(false)
    }
  }, [gameState, avoidVisible])

  // ── Online mode: keep store in sync with server GameState broadcasts ─────
  useEffect(() => {
    if (mode !== 'online') return
    const unsub = wsClient.subscribe((msg) => {
      if (msg.type === 'GameState') applyServerGameState(msg.payload.game_state)
    })
    return unsub
  }, [mode, applyServerGameState])

  // ── Resume audio on first interaction ────────────────────────────────────
  useEffect(() => {
    const handler = () => resumeAudio()
    window.addEventListener('click', handler, { once: true })
    return () => window.removeEventListener('click', handler)
  }, [])

  // ── Deal sounds when a new round starts ──────────────────────────────────
  const prevRoundRef = useRef<number | null>(null)
  useEffect(() => {
    const rn = gameState?.round_number ?? null
    if (rn === null || rn === prevRoundRef.current) return
    prevRoundRef.current = rn
    const handSize = gameState?.players[myPosition]?.hand.length ?? 13
    for (let i = 0; i < handSize; i++) {
      setTimeout(() => playSound('deal'), i * 60)
    }
  }, [gameState?.round_number, gameState, myPosition])

  // ── Sound: trick won popup ────────────────────────────────────────────────
  const prevShowPopup = useRef(false)
  useEffect(() => {
    if (showPopup && !prevShowPopup.current) playSound('trick')
    prevShowPopup.current = showPopup
  }, [showPopup])

  // ── Sound: scoreboard win/fail ────────────────────────────────────────────
  const prevShowScoreBoard = useRef(false)
  useEffect(() => {
    if (showScoreBoard && !prevShowScoreBoard.current) {
      const myResult = roundResults[myPosition]
      if (myResult) {
        if (myResult.pointsThisRound >= 0) playSound('win')
        else playSound('fail')
      }
    }
    prevShowScoreBoard.current = showScoreBoard
  }, [showScoreBoard, roundResults, myPosition])

  // ── Preview countdown (before dash overlay) ───────────────────────────────
  const isPreview = uiPhase === 'preview'
  const { secondsLeft: previewSecondsLeft, isWarning: previewWarning } = useCountdown({
    durationSeconds: isPreview ? settings.previewSeconds : null,
    active: isPreview,
    onExpire: beginDashPhase,
  })

  useEffect(() => {
    if (isPreview && previewWarning && previewSecondsLeft !== null && previewSecondsLeft > 0) {
      playSound('tick')
    }
  }, [isPreview, previewSecondsLeft, previewWarning])

  // ── Start screen ─────────────────────────────────────────────────────────
  if (uiPhase === 'start' || !gameState) {
    return (
      <div
        style={{
          minHeight: '100vh', background: '#0d1a10', display: 'flex',
          flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 20, padding: 16,
        }}
      >
        <h1 style={{ fontFamily: "'Cinzel', serif", color: '#c9a84c', fontSize: 32, letterSpacing: 3 }}>
          Estimation
        </h1>
        <button
          onClick={() => startNewGame('You')}
          style={{
            padding: '14px 40px', background: '#c9a84c', border: 'none', borderRadius: 12,
            fontFamily: "'Cinzel', serif", fontSize: 16, fontWeight: 700,
            color: '#1a1a2e', cursor: 'pointer', letterSpacing: 2,
          }}
        >
          New Game vs AI
        </button>
        <button
          onClick={() => navigate('/')}
          style={{ fontFamily: "'Cinzel', serif", fontSize: 12, color: 'rgba(201,168,76,0.5)', background: 'none', border: 'none', cursor: 'pointer' }}
        >
          ← Back to Home
        </button>
      </div>
    )
  }

  // ── Derived values ────────────────────────────────────────────────────────
  const { players, current_player, current_trick, tricks_won, scores, round_number } = gameState
  const myHandRaw    = players[myPosition]?.hand ?? []
  const myHandSorted = sortHand(myHandRaw)
  const ledSuit      = current_trick.led_suit
  const isMyPlayTurn = uiPhase === 'playing' && current_player === myPosition
  const isMyBidTurn  = uiPhase === 'bidding' && current_player === myPosition
  const trickNum     = Math.max(1, tricks_won.reduce((a, b) => a + b, 0) + 1)

  // Pot: pass full played array + myPosition for directional slot mapping
  const playedCards = current_trick.cards_played  // [playerIdx, Card][]
  const potLabel    = playedCards.length > 0
    ? `${playedCards.length} card${playedCards.length > 1 ? 's' : ''}`
    : ''

  // Trump indicator: use server-authoritative trump_suit from GameState
  const trumpSuit: number | null = (() => {
    if (uiPhase !== 'playing' && uiPhase !== 'roundEnd') return null
    const ts = gameState.trump_suit
    if (ts === null) return 0  // Open ☀️
    return (['Spades', 'Hearts', 'Diamonds', 'Clubs'] as const).indexOf(ts) + 1
  })()

  const totalBids = bidDisplays.reduce<number>((sum, b) => {
    if (b?.type === 'call' || b?.type === 'with') return sum + (b as { num: number }).num
    return sum
  }, 0)

  const showTrumpIndicator = (uiPhase === 'playing' || uiPhase === 'roundEnd') && trumpSuit !== null

  // Waiting overlay: bidding phase + it's NOT my turn to bid
  const showWaiting = uiPhase === 'bidding' && !isMyBidTurn

  // Player metadata — rotate so myPosition is always at bottom.
  const positions = ['bottom', 'right', 'top', 'left'] as const
  const playerMeta = [0, 1, 2, 3].map((offset) => {
    const idx = (myPosition + offset) % 4
    return {
      idx,
      name:     playerNames[idx] ?? `Player ${idx + 1}`,
      initial:  (playerNames[idx] ?? `P${idx + 1}`)[0],
      position: positions[offset],
    }
  })

  function handlePlayCard(fanIdx: number) {
    if (!isMyPlayTurn) return
    const card   = myHandSorted[fanIdx]
    const rawIdx = myHandRaw.findIndex((c) => c.suit === card.suit && c.rank === card.rank)
    if (rawIdx === -1) return
    playSound('play')
    submitPlayCard(rawIdx)
  }

  function handlePlayExpire() {
    if (!isMyPlayTurn) return
    const idx = autoPickCard(myHandRaw, ledSuit)
    submitPlayCard(idx)
  }

  return (
    <div
      style={{
        background: '#0d1a10', minHeight: '100vh', display: 'flex',
        alignItems: 'center', justifyContent: 'center', padding: 16,
      }}
    >
      <div className="game-table">
        {/* Grid texture overlay */}
        <div
          style={{
            position: 'absolute', inset: 0, pointerEvents: 'none', borderRadius: 14,
            background: `repeating-linear-gradient(0deg,rgba(255,255,255,0.03) 0,rgba(255,255,255,0.03) 1px,transparent 1px,transparent 48px),
              repeating-linear-gradient(90deg,rgba(255,255,255,0.03) 0,rgba(255,255,255,0.03) 1px,transparent 1px,transparent 48px)`,
          }}
        />

        {/* Score bar */}
        <ScoreBar playerNames={playerNames} scores={scores} trickNum={trickNum} />

        {/* Round box */}
        <RoundBox roundNumber={round_number} />

        {/* Last-played tracker */}
        <LastPlayed cards={lastFourCards} />

        {/* Trump indicator (top-right, visible during playing/roundEnd) */}
        {showTrumpIndicator && (
          <TrumpIndicator
            trumpSymbol={['☀️', '♠', '♥', '♦', '♣'][trumpSuit ?? 0] ?? '?'}
            balance={totalBids - 13}
          />
        )}

        {/* Always-visible score widget */}
        <ScoreWidget
          roundNumber={round_number}
          totalRounds={18}
          isOver={uiPhase === 'roundEnd'}
          players={playerNames.map((n, i) => ({
            name: n,
            bid: bidDisplays[i]?.type === 'call' || bidDisplays[i]?.type === 'with'
              ? (bidDisplays[i] as { num: number }).num
              : null,
            won: tricks_won[i] ?? 0,
            score: scores[i] ?? 0,
            isActive: current_player === i,
          }))}
        />

        {/* Phase label */}
        <div className="phase-lbl">
          {uiPhase === 'preview'  ? 'Examining Cards'
            : uiPhase === 'dash'     ? 'Dash Declaration'
            : uiPhase === 'bidding'  ? 'Bidding Phase'
            : uiPhase === 'playing'  ? 'Playing Phase'
            : uiPhase === 'roundEnd' ? 'Round Complete'
            : 'Game End'}
        </div>

        {/* Player areas */}
        {playerMeta.map(({ idx, name, initial, position }) => {
          const isActive  = current_player === idx
          const isMyPos   = idx === myPosition
          const cards     = isMyPos ? myHandSorted : (players[idx]?.hand ?? [])
          const showCountdown = uiPhase === 'playing' && isActive
          return (
            <PlayerArea
              key={idx}
              name={name}
              initial={initial}
              position={position}
              isActive={isActive}
              bidDisplay={bidDisplays[idx] ?? null}
              cards={cards}
              isMyTurn={isMyPos && isMyPlayTurn}
              ledSuit={isMyPos ? ledSuit : null}
              showAvoid={isMyPos ? avoidVisible : false}
              onCardClick={isMyPos ? handlePlayCard : undefined}
              onIllegalCardClick={isMyPos ? showAvoidBadge : undefined}
              showCountdown={showCountdown}
              countdownSeconds={settings.playCardSeconds}
              onCountdownExpire={isMyPos ? handlePlayExpire : undefined}
            />
          )
        })}

        {/* Pot — 4 directional slots */}
        <Pot played={playedCards} myPosition={myPosition} label={potLabel} />

        {/* Preview countdown (on-table, before dash overlay) */}
        {uiPhase === 'preview' && previewSecondsLeft !== null && (
          <PreviewCountdown
            secondsLeft={previewSecondsLeft}
            totalSeconds={settings.previewSeconds}
          />
        )}

        {/* Waiting overlay — bidding phase, other player's turn */}
        <WaitingOverlay visible={showWaiting} />

        {/* Overlays */}
        {uiPhase === 'dash' && (
          <DashOverlay
            onDash={() => setDashDecision(true)}
            onNoDash={() => setDashDecision(false)}
            timeoutSeconds={settings.dashDecisionSeconds}
          />
        )}

        {uiPhase === 'bidding' && isMyBidTurn && (
          <BidOverlay
            existingBids={bidDisplays}
            onPass={submitPass}
            onCall={(num, suit) => submitBid(num, suit)}
            timeoutSeconds={settings.biddingSeconds}
          />
        )}

        {/* Trick/round status popup */}
        <StatusPopup title={popupTitle} body={popupBody} visible={showPopup} />

        {/* Round-end scoreboard */}
        {showScoreBoard && (
          <ScoreBoard
            results={roundResults}
            visible={showScoreBoard}
            onNextRound={startNextRound}
            playerNames={playerNames}
          />
        )}
      </div>
    </div>
  )
}
