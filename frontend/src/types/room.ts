// Room lobby types — mirrors server/src/ws/messages.rs SlotOccupant + payloads.

export type SlotOccupant =
  | { type: 'Empty' }
  | { type: 'Human'; user_id: string; username: string }
  | { type: 'Bot' }

export type RoomStatus = 'Waiting' | 'Starting' | 'InProgress' | 'Finished'

export interface RoomState {
  room_id: string
  /** Exactly 4 slots (positions 0–3). */
  slots: SlotOccupant[]
  status: RoomStatus
  invite_code: string | null
}

export interface QuickJoinResult {
  room_id: string
  slot: number
  invite_code: string | null
}

export interface RoomSummary {
  id: string
  name: string
  player_count: number
  private: boolean
  status: RoomStatus
  invite_code: string | null
}
