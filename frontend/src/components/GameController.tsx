import { useState } from 'react'
import { useRoomStore } from '../store/roomStore'
import { useGameStore } from '../store/gameStore'
import { WaitingTable } from './WaitingTable'
import { BiddingTable } from './BiddingTable'
import { DashCallTable } from './DashCallTable'
import { PlayingTable } from './PlayingTable'
import { InviteTable } from './InviteTable'
import { GameTable } from './game/GameTable'

export function GameController() {
  // Dead code until M5-T5 deletes it; string-typed so it still compiles.
  const roomPhase: string = useRoomStore((s) => s.phase)
  const gameUiPhase = useGameStore((s) => s.uiPhase)
  const inviteCode = useRoomStore((s) => s.inviteCode)
  // Private rooms (have an invite code) start with the invite panel open
  const [showingInvite, setShowingInvite] = useState(() => inviteCode !== null)

  // Waiting for players to join — show invite overlay if requested
  if (roomPhase === 'waiting' || roomPhase === 'starting') {
    if (showingInvite) {
      return <InviteTable />
    }
    return <WaitingTable onInvite={inviteCode !== null ? () => setShowingInvite(true) : undefined} />
  }

  // Game is in progress — route by game UI phase
  if (roomPhase === 'in_game') {
    switch (gameUiPhase) {
      case 'dash':
        return <DashCallTable />
      case 'bidding':
      case 'winnerConfirm':
      case 'estimation':
        return <BiddingTable />
      case 'playing':
        return <PlayingTable />
      default:
        // dealing, preview, roundEnd, gameEnd, start
        return <GameTable />
    }
  }

  // Fallback — render the full GameTable for any other state
  return <GameTable />
}
