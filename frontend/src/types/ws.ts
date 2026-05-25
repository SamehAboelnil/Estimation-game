import type { Bid, Card, GameState } from './game'
import type { RoomState } from './room'

export interface GameStatePayload {
  room_id: string
  game_state: GameState
}

export interface PlayerPayload {
  id: string
  username: string
  position: number
}

export interface BidPayload {
  player_id: string
  bid: Bid
}

export interface CardPlayedPayload {
  player_id: string
  card: Card
}

export interface TrickWonPayload {
  winner_id: string
  tricks_won: number
}

export interface RoundEndPayload {
  scores: [string, number][]
}

export interface GameEndPayload {
  winner_id: string
  final_scores: [string, number][]
}

export interface ErrorPayload {
  code: string
  message: string
}

export interface ChatMessagePayload {
  id: string
  sender_id: string
  username: string
  text: string
  sent_at: string   // ISO-8601
}

export interface ChatHistoryPayload {
  messages: ChatMessagePayload[]
}

export interface RoomStatePayload extends RoomState {}

export interface PlayerJoinedRoomPayload {
  room_id: string
  slot: number
  user_id: string
  username: string
}

export interface PlayerLeftRoomPayload {
  room_id: string
  slot: number
}

export interface RoomStartingPayload {
  room_id: string
  countdown_seconds: number
}

// ── New server→client payloads ────────────────────────────────────────────────

export interface DealingStartedPayload {
  dealing_seconds: number
}

export interface EstimationRequiredPayload {
  player_position: number
  max_bid: number
}

export interface WinnerConfirmRequiredPayload {
  winner_position: number
  current_bid: number
  current_suit: number   // 0=Open 1=♠ 2=♥ 3=♦ 4=♣
}

export interface AvoidAnnouncedPayload {
  player_position: number
}

export interface RoundEndDataPayload {
  round: number
  scores: number[]           // cumulative scores per position
  tricks_won: number[]       // tricks won per position this round
  is_saaydeh: boolean
}

export interface GameEndDataPayload {
  final_scores: number[]
  winner_position: number
}

export type WsMessage =
  | { type: 'GameState'; payload: GameStatePayload }
  | { type: 'PlayerJoined'; payload: PlayerPayload }
  | { type: 'PlayerLeft'; payload: { player_id: string } }
  | { type: 'BidPlaced'; payload: BidPayload }
  | { type: 'CardPlayed'; payload: CardPlayedPayload }
  | { type: 'TrickWon'; payload: TrickWonPayload }
  | { type: 'RoundEnd'; payload: RoundEndPayload }
  | { type: 'GameEnd'; payload: GameEndPayload }
  | { type: 'Error'; payload: ErrorPayload }
  // Room lobby events (Server → Client)
  | { type: 'RoomState'; payload: RoomStatePayload }
  | { type: 'PlayerJoinedRoom'; payload: PlayerJoinedRoomPayload }
  | { type: 'PlayerLeftRoom'; payload: PlayerLeftRoomPayload }
  | { type: 'RoomStarting'; payload: RoomStartingPayload }
  // Game phase events (Server → Client)
  | { type: 'DealingStarted'; payload: DealingStartedPayload }
  | { type: 'EstimationRequired'; payload: EstimationRequiredPayload }
  | { type: 'WinnerConfirmRequired'; payload: WinnerConfirmRequiredPayload }
  | { type: 'AvoidAnnounced'; payload: AvoidAnnouncedPayload }
  | { type: 'RoundEndData'; payload: RoundEndDataPayload }
  | { type: 'GameEndData'; payload: GameEndDataPayload }
  // Chat (Server → Client)
  | { type: 'ChatMessage'; payload: ChatMessagePayload }
  | { type: 'ChatHistory'; payload: ChatHistoryPayload }
  // Actions (Client → Server)
  | { type: 'PlaceBid'; payload: { bid: Bid } }
  | { type: 'PlayCard'; payload: { card: Card } }
  | { type: 'DeclareDash' }
  | { type: 'SubmitEstimation'; payload: { amount: number } }
  | { type: 'ConfirmBid' }
  | { type: 'RaiseBid'; payload: { amount: number } }
  | { type: 'ReadyForNextRound' }
  | { type: 'SendChatMessage'; payload: { text: string } }
  | { type: 'LeaveRoom' }
  | { type: 'Ping' }
