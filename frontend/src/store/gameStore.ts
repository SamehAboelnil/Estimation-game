import { create } from 'zustand'
import type { Bid, Card, GamePhase, GameState } from '../types/game'
import type { BidDisplay } from '../components/game/PlayerArea'
import type { RoundResult } from '../lib/scoring'
import { calculateRoundScores } from '../lib/scoring'
import { newGame, placeBid as tauriPlaceBid, playCard as tauriPlayCard } from '../lib/tauri'
import { wsClient } from '../lib/ws'

// ── UI-level phase (superset of GamePhase, includes pre-bidding states) ──────
export type UiPhase =
  | 'start'
  | 'preview'
  | 'dealing'
  | 'dash'
  | 'bidding'
  | 'winnerConfirm'
  | 'estimation'
  | 'playing'
  | 'roundEnd'
  | 'gameEnd'

// ── Default player names (overridden when real names are available) ────────
const DEFAULT_NAMES = ['You', 'Ahmad', 'Sara', 'Omar']

interface GameStore {
  // ── Existing state ─────────────────────────────────────────────────────────
  gameState: GameState | null
  phase: GamePhase
  myPlayerId: string

  // ── New UI state ───────────────────────────────────────────────────────────
  uiPhase: UiPhase
  bidDisplays: (BidDisplay | null)[]
  /** Suit index (0=Open, 1=Spades, 2=Hearts, 3=Diamonds, 4=Clubs) per player */
  bidSuits: number[]
  lastFourCards: Card[]
  playerNames: string[]
  showPopup: boolean
  popupTitle: string
  popupBody: string
  showScoreBoard: boolean
  roundResults: RoundResult[]

  // ── Multiplayer state ─────────────────────────────────────────────────────
  /** True once the local player has placed any bid this round (Dash, Call, Pass). Cleared on new deal. */
  myBidPlaced: boolean
  /** 'offline' = vs AI (Tauri mock), 'online' = live WebSocket game */
  mode: 'offline' | 'online'
  /** Which players[] index represents the local user in online mode */
  myPosition: number
  /** Whether chat is enabled for this room (from room settings). */
  chatEnabled: boolean
  /** Number of human players at the table. */
  playerCount: number
  /** Number of spectators (0 until spectator support is added). */
  viewerCount: number

  // ── Game phase details ────────────────────────────────────────────────────
  /** Trump suit index: 0=Open(☀️) 1=♠ 2=♥ 3=♦ 4=♣, null = not yet determined */
  trumpSuitIdx: number | null
  /** Trump suit display name ('Open', 'Spades', etc.) */
  trumpName: string | null
  /** Current winning bid number in the auction */
  winnerBid: number | null
  /** Whether the local player won the auction */
  isLocalPlayerAuctionWinner: boolean
  /** Highest bid amount in the current auction */
  auctionHighest: number
  /** How many estimation bids have been placed so far */
  estimationBidsSoFar: number
  /** Total bids minus 13 (positive = over, negative = under) */
  bidBalance: number
  /** Whether this round is an "over" round (total bids > 13) */
  isOver: boolean
  /** Whether sa'aydeh is active (all failed last round → points doubled) */
  isSaaydeh: boolean
  /** Turn time limit in seconds (from room settings) */
  turnSeconds: number
  /** Seconds remaining in the current player's turn (counts down) */
  turnSecondsRemaining: number
  /** Name of the player whose turn it currently is */
  activePlayerName: string | null
  /** Seconds remaining in the dealing animation */
  dealingSecondsRemaining: number
  /** Per-player avoid flags: true when that player cannot follow the led suit */
  avoidFlags: [boolean, boolean, boolean, boolean]
  /** Final game results (only set at game end) */
  finalResults: { scores: number[]; winnerPosition: number } | null

  // ── Existing actions ───────────────────────────────────────────────────────
  setGameState: (state: GameState) => void
  applyCardPlayed: (player: number, card: Card) => void
  applyBidPlaced: (player: number, bid: Bid) => void
  resetGame: () => void
  setMyPlayerId: (id: string) => void

  // ── New actions ────────────────────────────────────────────────────────────
  startNewGame: (playerName?: string) => Promise<void>
  beginDashPhase: () => void
  setDashDecision: (isDash: boolean) => void
  submitBid: (num: number, suit: number) => Promise<void>
  submitPass: () => Promise<void>
  submitPlayCard: (cardIndex: number) => Promise<void>
  startNextRound: () => void
  dismissPopup: () => void

  // ── Multiplayer actions ───────────────────────────────────────────────────
  /** Called when 4 players have joined; switches to online mode. */
  setOnlineMode: (myPosition: number, names: string[]) => void
  /** Apply a GameState broadcast from the server (online mode). */
  applyServerGameState: (gs: GameState) => void
  /** Update a single player's display name (from PlayerJoined catch-up). */
  updatePlayerName: (position: number, name: string) => void
  /** Server signals dealing animation start. */
  applyDealingStarted: (dealingSeconds: number) => void
  /** Server signals estimation phase: local player must estimate. */
  applyEstimationRequired: (playerPosition: number, maxBid: number) => void
  /** Server signals auction winner must confirm or raise. */
  applyWinnerConfirmRequired: (winnerPosition: number, currentBid: number, currentSuit: number) => void
  /** Server signals a player announced Avoid. */
  applyAvoidAnnounced: (playerPosition: number) => void
  /** Server sends round-end scores. */
  applyRoundEndData: (scores: number[], tricksWon: number[], isSaaydeh: boolean) => void
  /** Server sends game-end results. */
  applyGameEndData: (finalScores: number[], winnerPosition: number) => void
  /** Clear all avoid flags (call when trick resolves). */
  clearAvoidFlags: () => void
  /** Submit an estimation bid (online). */
  submitEstimation: (amount: number) => void
  /** Confirm the winning bid (online). */
  confirmBid: () => void
  /** Raise the winning bid (online). */
  raiseBid: (amount: number) => void
  /** Signal ready for next round (online). */
  readyForNextRound: () => void

  // ── Computed getters ───────────────────────────────────────────────────────
  get isMyTurn(): boolean
  get currentBidDisplays(): (BidDisplay | null)[]
  get potCards(): Card[]
  get trickNum(): number
}

/** Map a Suit (or null for Open ☀️) to its suit-button index used in BidDisplay. */
function suitToIdx(suit: import('../types/game').Suit | null): number {
  if (suit === null) return 0
  return (['Spades', 'Hearts', 'Diamonds', 'Clubs'] as const).indexOf(suit) + 1
}

/** Map a suit-button index back to a Suit (or null for Open ☀️). */
const IDX_TO_SUIT: (import('../types/game').Suit | null)[] = [null, 'Spades', 'Hearts', 'Diamonds', 'Clubs']

/**
 * Build BidDisplay array for all players from an authoritative GameState.
 * Resolves `With` bids to the contract winner's number.
 */
function buildBidDisplays(gs: GameState): (BidDisplay | null)[] {
  const contractBid = gs.contract_winner !== null ? gs.players[gs.contract_winner]?.bid : null
  const contractNum = contractBid && typeof contractBid === 'object' && 'Call' in contractBid
    ? contractBid.Call.num
    : 0
  const contractSuitIdx = suitToIdx(gs.trump_suit ?? null)

  return gs.players.map((p): BidDisplay | null => {
    const bid = p.bid
    if (bid === null) return { type: 'waiting' }
    if (typeof bid === 'object' && 'Call' in bid) {
      return { type: 'call', num: bid.Call.num, suit: suitToIdx(bid.Call.suit) }
    }
    if (bid === 'Dash') return { type: 'dash' }
    if (bid === 'With') return { type: 'with', num: contractNum, suit: contractSuitIdx, partnerId: '' }
    if (bid === 'Pass') return { type: 'pass' }
    return { type: 'waiting' }
  })
}

/** Derive RoundResult array from the current GameState and bidDisplays. */
function buildRoundResults(gs: GameState, bids: (BidDisplay | null)[], prevScores: number[]): RoundResult[] {
  const ids = gs.players.map((p) => p.id)
  return calculateRoundScores(bids, gs.tricks_won, prevScores, ids)
}

export const useGameStore = create<GameStore>((set, get) => ({
  // ── Existing defaults ────────────────────────────────────────────────────
  gameState: null,
  phase: 'Dealing',
  myPlayerId: 'Player 1',

  // ── New defaults ─────────────────────────────────────────────────────────
  uiPhase: 'start',
  bidDisplays: [null, null, null, null],
  bidSuits: [0, 0, 0, 0],
  lastFourCards: [],
  playerNames: [...DEFAULT_NAMES],
  showPopup: false,
  popupTitle: '',
  popupBody: '',
  showScoreBoard: false,
  roundResults: [],

  // ── Multiplayer defaults ─────────────────────────────────────────────────
  myBidPlaced: false,
  mode: 'offline',
  myPosition: 0,
  chatEnabled: true,
  playerCount: 4,
  viewerCount: 0,

  // ── Game phase detail defaults ────────────────────────────────────────────
  trumpSuitIdx: null,
  trumpName: null,
  winnerBid: null,
  isLocalPlayerAuctionWinner: false,
  auctionHighest: 0,
  estimationBidsSoFar: 0,
  bidBalance: 0,
  isOver: false,
  isSaaydeh: false,
  turnSeconds: 10,
  turnSecondsRemaining: 10,
  activePlayerName: null,
  dealingSecondsRemaining: 0,
  avoidFlags: [false, false, false, false],
  finalResults: null,

  // ── Existing actions ─────────────────────────────────────────────────────
  setGameState: (gameState) => {
    const currentUiPhase = get().uiPhase
    let uiPhase: UiPhase

    switch (gameState.phase) {
      case 'Dealing':
        // First time entering Dealing: start 10-second countdown then show dash.
        if (currentUiPhase !== 'dealing') {
          get().applyDealingStarted(10)
          set({ myBidPlaced: false })
        }
        uiPhase = 'dealing'
        break
      case 'Bidding':
        if (currentUiPhase === 'dealing' || currentUiPhase === 'start' || currentUiPhase === 'preview') {
          // Transition from dealing → show dash call screen first.
          uiPhase = 'dash'
        } else if (currentUiPhase === 'dash') {
          // Stay on dash until the local player makes their decision.
          uiPhase = 'dash'
        } else {
          uiPhase = 'bidding'
        }
        break
      case 'Playing':
        uiPhase = 'playing'
        break
      case 'RoundEnd':
        // If the last trick is still displayed, stay on the playing table for 2 seconds
        // so players can see who won the final trick before the scoreboard appears.
        if (gameState.last_completed_trick?.length) {
          uiPhase = 'playing'
          setTimeout(() => {
            if (get().gameState?.phase === 'RoundEnd') set({ uiPhase: 'roundEnd' })
          }, 2000)
        } else {
          uiPhase = 'roundEnd'
        }
        break
      case 'GameEnd':
        uiPhase = 'gameEnd'
        break
      default:
        uiPhase = currentUiPhase
    }

    set({ gameState, phase: gameState.phase, uiPhase, bidDisplays: buildBidDisplays(gameState) })
  },

  applyCardPlayed: (player, card) =>
    set((s) => {
      if (!s.gameState) return s
      const gs = { ...s.gameState }
      gs.players = gs.players.map((p, i) =>
        i === player
          ? { ...p, hand: p.hand.filter((c) => !(c.suit === card.suit && c.rank === card.rank)) }
          : p
      )
      gs.current_trick = {
        ...gs.current_trick,
        cards_played: [...gs.current_trick.cards_played, [player, card]],
        led_suit: gs.current_trick.led_suit ?? card.suit,
      }
      return { gameState: gs }
    }),

  applyBidPlaced: (player, bid) =>
    set((s) => {
      if (!s.gameState) return s
      const gs = { ...s.gameState }
      gs.players = gs.players.map((p, i) => (i === player ? { ...p, bid } : p))
      return { gameState: gs }
    }),

  resetGame: () => set({
    gameState: null,
    phase: 'Dealing',
    uiPhase: 'start',
    myBidPlaced: false,
    bidDisplays: [null, null, null, null],
    bidSuits: [0, 0, 0, 0],
    lastFourCards: [],
    showPopup: false,
    showScoreBoard: false,
    roundResults: [],
    mode: 'offline',
    myPosition: 0,
    chatEnabled: true,
    playerCount: 4,
    viewerCount: 0,
    trumpSuitIdx: null,
    trumpName: null,
    winnerBid: null,
    isLocalPlayerAuctionWinner: false,
    auctionHighest: 0,
    estimationBidsSoFar: 0,
    bidBalance: 0,
    isOver: false,
    isSaaydeh: false,
    turnSeconds: 10,
    turnSecondsRemaining: 10,
    activePlayerName: null,
    dealingSecondsRemaining: 0,
    avoidFlags: [false, false, false, false],
    finalResults: null,
  }),

  setMyPlayerId: (myPlayerId) => set({ myPlayerId }),

  // ── New actions ──────────────────────────────────────────────────────────

  startNewGame: async (playerName = 'You') => {
    const gs = await newGame(playerName)
    const names = [playerName, ...DEFAULT_NAMES.slice(1)]
    set({
      gameState: gs,
      phase: gs.phase,
      uiPhase: 'preview',        // preview hand for previewSeconds before dash
      bidDisplays: [null, null, null, null],
      bidSuits: [0, 0, 0, 0],
      lastFourCards: [],
      playerNames: names,
      showPopup: false,
      showScoreBoard: false,
      roundResults: [],
    })
  },

  beginDashPhase: () => set({ uiPhase: 'dash' }),

  setDashDecision: (isDash: boolean) => {
    if (!isDash) {
      // No Dash — just move to bidding overlay
      set({ uiPhase: 'bidding' })
      return
    }

    // Dash — tell the Rust backend if in offline mode
    if (get().mode === 'online') {
      wsClient.send({ type: 'PlaceBid', payload: { bid: 'Dash' } })
      set({ uiPhase: 'bidding', myBidPlaced: true })
      return
    }

    // Offline: call Tauri place_bid with Dash
    const { gameState, myPosition } = get()
    if (!gameState) return

    tauriPlaceBid(gameState, myPosition, 'Dash').then((gs) => {
      const bids = buildBidDisplays(gs)
      set({
        gameState: gs,
        phase: gs.phase,
        bidDisplays: bids,
        uiPhase: gs.phase === 'Playing' ? 'playing' : 'bidding',
      })
    }).catch(() => {
      // If Dash is rejected (limit reached), just move to bidding
      set({ uiPhase: 'bidding' })
    })
  },

  submitBid: async (num: number, suit: number) => {
    if (get().mode === 'online') {
      wsClient.send({ type: 'PlaceBid', payload: { bid: { Call: { num, suit: IDX_TO_SUIT[suit] ?? null } } } })
      return
    }

    const { gameState } = get()
    if (!gameState) return

    const rustBid: Bid = { Call: { num, suit: IDX_TO_SUIT[suit] ?? null } }
    const gs = await tauriPlaceBid(gameState, 0, rustBid)

    const bids = buildBidDisplays(gs)

    set({
      gameState: gs,
      phase: gs.phase,
      bidDisplays: bids,
      uiPhase: gs.phase === 'Playing' ? 'playing' : 'bidding',
    })
  },

  submitPass: async () => {
    if (get().mode === 'online') {
      wsClient.send({ type: 'PlaceBid', payload: { bid: 'Pass' } })
      return
    }

    const { gameState } = get()
    if (!gameState) return

    const gs = await tauriPlaceBid(gameState, 0, 'Pass')
    const bids = buildBidDisplays(gs)

    set({
      gameState: gs,
      phase: gs.phase,
      bidDisplays: bids,
      uiPhase: gs.phase === 'Playing' ? 'playing' : 'bidding',
    })
  },

  submitPlayCard: async (cardIndex: number) => {
    if (get().mode === 'online') {
      const { gameState, myPosition } = get()
      if (!gameState) return
      const hand = gameState.players[myPosition].hand
      if (cardIndex >= hand.length) return
      wsClient.send({ type: 'PlayCard', payload: { card: hand[cardIndex] } })
      return
    }

    const { gameState, lastFourCards } = get()
    if (!gameState) return
    const myHand = gameState.players[0].hand
    if (cardIndex >= myHand.length) return

    const card = myHand[cardIndex]

    // Optimistically record card in lastFour
    const newLastFour = [...lastFourCards, card].slice(-4)

    const gs = await tauriPlayCard(gameState, 0, card)

    // Determine if trick just completed (pot should be cleared)
    const prevTrickCards = gameState.current_trick.cards_played.length
    const trickComplete = prevTrickCards === gameState.players.length - 1

    // Track last four from the new trick state
    const nextLastFour = trickComplete
      ? [...newLastFour, ...gs.current_trick.cards_played.map(([, c]) => c)].slice(-4)
      : newLastFour

    if (gs.phase === 'RoundEnd' || gs.phase === 'GameEnd') {
      // Calculate round results before showing scoreboard
      const { bidDisplays } = get()
      const prevScores = gameState.scores
      const results = buildRoundResults(gs, bidDisplays, prevScores)
      set({
        gameState: gs,
        phase: gs.phase,
        lastFourCards: nextLastFour,
        roundResults: results,
        showScoreBoard: true,
        uiPhase: gs.phase === 'GameEnd' ? 'gameEnd' : 'roundEnd',
      })
      return
    }

    if (trickComplete) {
      // Show trick-won popup briefly
      const trickWinner = gs.current_player
      const winnerName = get().playerNames[trickWinner] ?? `Player ${trickWinner + 1}`
      set({
        gameState: gs,
        phase: gs.phase,
        lastFourCards: nextLastFour,
        showPopup: true,
        popupTitle: `${winnerName} wins the trick`,
        popupBody: 'Collecting cards…',
        uiPhase: 'playing',
      })
      // Auto-dismiss popup after 1800ms
      setTimeout(() => set({ showPopup: false }), 1800)
    } else {
      set({
        gameState: gs,
        phase: gs.phase,
        lastFourCards: nextLastFour,
        uiPhase: 'playing',
      })
    }
  },

  startNextRound: () => {
    if (get().mode === 'online') {
      set({ showScoreBoard: false, uiPhase: 'dealing' })
      wsClient.send({ type: 'ReadyForNextRound' })
      return
    }
    set({ showScoreBoard: false })
    get().startNewGame(get().playerNames[0])
  },

  dismissPopup: () => set({ showPopup: false }),

  // ── Multiplayer actions ─────────────────────────────────────────────────

  setOnlineMode: (myPosition: number, names: string[]) => {
    set({
      mode: 'online',
      myPosition,
      playerNames: names,
      bidDisplays: [null, null, null, null],
      bidSuits: [0, 0, 0, 0],
      lastFourCards: [],
      showPopup: false,
      showScoreBoard: false,
      roundResults: [],
    })
  },

  applyServerGameState: (gs: GameState) => {
    const { bidDisplays, gameState: prevGs } = get()

    // Rebuild bid displays from the server-authoritative player bids
    const newBids = buildBidDisplays(gs)

    if (gs.phase === 'RoundEnd' || gs.phase === 'GameEnd') {
      const prevScores = prevGs?.scores ?? gs.scores.map(() => 0)
      const results = buildRoundResults(gs, newBids.length ? newBids : bidDisplays, prevScores)
      set({
        gameState: gs,
        phase: gs.phase,
        bidDisplays: newBids,
        roundResults: results,
        showScoreBoard: true,
        uiPhase: gs.phase === 'GameEnd' ? 'gameEnd' : 'roundEnd',
      })
      return
    }

    const uiPhase: UiPhase =
      gs.phase === 'Playing' ? 'playing' :
      gs.phase === 'Bidding' ? 'bidding' :
      'start'

    set({
      gameState: gs,
      phase: gs.phase,
      bidDisplays: newBids,
      uiPhase,
      playerCount: gs.players.length,
    })
  },

  updatePlayerName: (position: number, name: string) => {
    set((s) => {
      const names = [...s.playerNames]
      names[position] = name
      return { playerNames: names }
    })
  },

  // ── New multiplayer phase actions ────────────────────────────────────────

  applyDealingStarted: (dealingSeconds: number) => {
    set({ uiPhase: 'dealing', dealingSecondsRemaining: dealingSeconds })
    const tick = setInterval(() => {
      const { dealingSecondsRemaining } = get()
      if (dealingSecondsRemaining <= 1) {
        clearInterval(tick)
        set({ dealingSecondsRemaining: 0, uiPhase: 'dash' })
      } else {
        set({ dealingSecondsRemaining: dealingSecondsRemaining - 1 })
      }
    }, 1000)
  },

  applyEstimationRequired: (playerPosition: number, maxBid: number) => {
    const { myPosition, playerNames } = get()
    set({
      uiPhase: 'estimation',
      winnerBid: maxBid,
      activePlayerName: playerNames[playerPosition] ?? null,
      // If it's not our turn to estimate, show waiting — GameTable derives this from activePlayerName vs myPosition
    })
    if (playerPosition !== myPosition) {
      // Not our turn — keep uiPhase as 'estimation' but GameTable will show waiting indicator
    }
  },

  applyWinnerConfirmRequired: (winnerPosition: number, currentBid: number, currentSuit: number) => {
    const { myPosition, playerNames } = get()
    set({
      uiPhase: 'winnerConfirm',
      winnerBid: currentBid,
      trumpSuitIdx: currentSuit,
      isLocalPlayerAuctionWinner: winnerPosition === myPosition,
      activePlayerName: playerNames[winnerPosition] ?? null,
    })
  },

  applyAvoidAnnounced: (playerPosition: number) => {
    set((s) => {
      const flags = [...s.avoidFlags] as [boolean, boolean, boolean, boolean]
      flags[playerPosition] = true
      return { avoidFlags: flags }
    })
  },

  applyRoundEndData: (scores: number[], _tricksWon: number[], isSaaydeh: boolean) => {
    const total = scores.reduce((a, b) => a + b, 0)
    set({
      uiPhase: 'roundEnd',
      isOver: total > 13,
      isSaaydeh,
      avoidFlags: [false, false, false, false],
    })
  },

  applyGameEndData: (finalScores: number[], winnerPosition: number) => {
    set({
      uiPhase: 'gameEnd',
      finalResults: { scores: finalScores, winnerPosition },
      avoidFlags: [false, false, false, false],
    })
  },

  clearAvoidFlags: () => set({ avoidFlags: [false, false, false, false] }),

  submitEstimation: (amount: number) => {
    wsClient.send({ type: 'SubmitEstimation', payload: { amount } })
  },

  confirmBid: () => {
    wsClient.send({ type: 'ConfirmBid' })
  },

  raiseBid: (amount: number) => {
    wsClient.send({ type: 'RaiseBid', payload: { amount } })
  },

  readyForNextRound: () => {
    if (get().mode === 'online') {
      wsClient.send({ type: 'ReadyForNextRound' })
    }
    set({ uiPhase: 'dealing', avoidFlags: [false, false, false, false] })
  },

  // ── Computed getters ─────────────────────────────────────────────────────
  get isMyTurn(): boolean {
    const gs = get().gameState
    return !!gs && gs.current_player === 0
  },

  get currentBidDisplays(): (BidDisplay | null)[] {
    return get().bidDisplays
  },

  get potCards(): Card[] {
    const gs = get().gameState
    if (!gs) return []
    return gs.current_trick.cards_played.map(([, card]) => card)
  },

  get trickNum(): number {
    const gs = get().gameState
    if (!gs) return 1
    return Math.max(1, gs.tricks_won.reduce((a, b) => a + b, 0) + 1)
  },
}))
