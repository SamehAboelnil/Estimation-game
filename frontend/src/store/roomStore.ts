import { create } from 'zustand'
import type { SlotOccupant, RoomStatus } from '../types/room'
import { api } from '../lib/api'
import { wsClient } from '../lib/ws'

// ── Phase of the local Quick Join UX ─────────────────────────────────────────

export type RoomPhase =
  | 'idle'          // Not searching
  | 'create_game'   // Create Game screen open
  | 'searching'     // HTTP request in-flight / waiting for other players
  | 'waiting'       // Room joined — waiting room screen
  | 'starting'      // RoomStarting received — countdown active
  | 'in_game'       // Game in progress (transition to gameStore)
  | 'noRooms'       // Quick join timed out (60s) with no room found
  | 'error'         // Join failed

// ── Store interface ───────────────────────────────────────────────────────────

interface RoomStore {
  // ── State ──────────────────────────────────────────────────────────────────
  phase: RoomPhase
  roomId: string | null
  mySlot: number | null
  slots: SlotOccupant[]
  status: RoomStatus | null
  inviteCode: string | null
  /** Seconds remaining in the auto-start countdown. */
  startCountdown: number | null
  /** Elapsed search time in seconds (0–60). */
  searchElapsed: number
  showExitConfirm: boolean
  errorMessage: string | null
  /** Whether the local player is the room creator (host). */
  isHost: boolean
  /** Turn time limit stored on this room. */
  turnSeconds: number
  /** Whether to show the invite panel overlay (private rooms only). */
  showInvitePanel: boolean

  // ── Actions ────────────────────────────────────────────────────────────────
  /** Navigate to the Create Game screen (no API call). */
  navigateToCreateGame: () => void
  /** Create a new room (public or private) via POST /rooms. */
  createRoom: (opts: { is_private: boolean; turn_seconds: number; username: string; chat_enabled?: boolean; user_id?: string }) => Promise<void>
  /** Start searching for a game: POST /rooms/quick-join, then connect WS. */
  quickJoin: (username: string, userId?: string) => Promise<void>
  /** Create a private room with an invite code. */
  createPrivateRoom: (name: string, username: string) => Promise<void>
  /** Join a private room by its invite code. */
  joinByCode: (roomId: string, inviteCode: string, username: string) => Promise<void>
  /** Join a room by invite code only (used from share link). */
  joinByInviteCode: (code: string, username: string) => Promise<void>
  /** Join a room by room ID (used from the join URL /join/:roomId). */
  joinByRoomId: (roomId: string, username: string) => Promise<void>
  /** Leave the current room. */
  leaveRoom: (username?: string) => Promise<void>
  /** Show / hide the exit confirmation modal. */
  setShowExitConfirm: (v: boolean) => void
  /** Show / hide the invite panel. */
  setShowInvitePanel: (val: boolean) => void
  /** Apply a RoomState broadcast from the server. */
  applyRoomState: (payload: { slots: SlotOccupant[]; status: RoomStatus; invite_code: string | null }) => void
  /** A player joined a room slot. */
  applyPlayerJoinedRoom: (slot: number, userId: string, username: string) => void
  /** A player left a room slot. */
  applyPlayerLeftRoom: (slot: number) => void
  /** Room is about to start — begin countdown. */
  applyRoomStarting: (countdownSeconds: number) => void
  /** Reset to idle (called when returning to home). */
  reset: () => void
}

// ── Empty slot array ──────────────────────────────────────────────────────────

const EMPTY_SLOTS: SlotOccupant[] = [
  { type: 'Empty' },
  { type: 'Empty' },
  { type: 'Empty' },
  { type: 'Empty' },
]

/** Returns 4 empty slots with the local player pre-filled at their slot index. */
function slotsWithMe(slot: number, username: string, userId = ''): SlotOccupant[] {
  const s: SlotOccupant[] = [...EMPTY_SLOTS]
  s[slot] = { type: 'Human', user_id: userId, username }
  return s
}

// ── Store ─────────────────────────────────────────────────────────────────────

export const useRoomStore = create<RoomStore>((set, get) => ({
  // ── Defaults ───────────────────────────────────────────────────────────────
  phase: 'idle',
  roomId: null,
  mySlot: null,
  slots: [...EMPTY_SLOTS],
  status: null,
  inviteCode: null,
  startCountdown: null,
  searchElapsed: 0,
  showExitConfirm: false,
  errorMessage: null,
  isHost: false,
  turnSeconds: 10,
  showInvitePanel: false,

  // ── navigateToCreateGame ───────────────────────────────────────────────────
  navigateToCreateGame: () => set({ phase: 'create_game', errorMessage: null }),

  // ── createRoom ─────────────────────────────────────────────────────────────
  createRoom: async (opts) => {
    set({ errorMessage: null })
    try {
      const result = await api.rooms.create({
        is_private: opts.is_private,
        turn_seconds: opts.turn_seconds,
        username: opts.username,
        chat_enabled: opts.chat_enabled,
        user_id: opts.user_id,
      })
      const mySlot = result.slot ?? 0
      set({
        phase: 'waiting',
        roomId: result.room_id,
        mySlot,
        inviteCode: result.invite_code,
        turnSeconds: result.turn_seconds,
        isHost: true,
        slots: slotsWithMe(mySlot, opts.username),
        showInvitePanel: result.invite_code !== null,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Create room failed'
      set({ errorMessage: msg })
      throw err
    }
  },

  // ── quickJoin ──────────────────────────────────────────────────────────────
  quickJoin: async (username: string, userId?: string) => {
    set({ phase: 'searching', searchElapsed: 0, errorMessage: null })

    // Tick the elapsed timer every second while searching.
    const tickInterval = setInterval(() => {
      const { phase, searchElapsed } = get()
      if (phase !== 'searching') {
        clearInterval(tickInterval)
        return
      }
      const next = searchElapsed + 1
      if (next >= 60) {
        clearInterval(tickInterval)
        set({ phase: 'noRooms', searchElapsed: 60 })
      } else {
        set({ searchElapsed: next })
      }
    }, 1000)

    try {
      const result = await api.rooms.quickJoin({ username, user_id: userId })
      clearInterval(tickInterval)

      set({
        phase: 'waiting',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode: result.invite_code,
        slots: slotsWithMe(result.slot, username, userId),
      })
    } catch (err) {
      clearInterval(tickInterval)
      set({
        phase: 'error',
        errorMessage: err instanceof Error ? err.message : 'Quick join failed',
      })
    }
  },

  // ── createPrivateRoom ──────────────────────────────────────────────────────
  createPrivateRoom: async (_name: string, username: string) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.create({ is_private: true, turn_seconds: 10, username })
      set({
        phase: 'waiting',
        roomId: result.room_id,
        mySlot: 0,
        inviteCode: result.invite_code,
        slots: slotsWithMe(0, username),
      })
    } catch (err) {
      set({
        phase: 'error',
        errorMessage: err instanceof Error ? err.message : 'Create room failed',
      })
    }
  },

  // ── joinByCode ─────────────────────────────────────────────────────────────
  joinByCode: async (roomId: string, inviteCode: string, username: string) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByCode(roomId, { invite_code: inviteCode, username })
      set({
        phase: 'waiting',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode,
        slots: slotsWithMe(result.slot, username),
      })
    } catch (err) {
      set({
        phase: 'error',
        errorMessage: err instanceof Error ? err.message : 'Join by code failed',
      })
    }
  },

  // ── joinByRoomId ───────────────────────────────────────────────────────────
  joinByRoomId: async (roomId: string, username: string) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByRoomId(roomId, { username })
      set({
        phase: 'waiting',
        roomId: result.room_id,
        mySlot: result.slot,
        slots: slotsWithMe(result.slot, username),
      })
    } catch (err) {
      set({
        phase: 'error',
        errorMessage: err instanceof Error ? err.message : 'Join failed',
      })
      throw err
    }
  },

  // ── joinByInviteCode ───────────────────────────────────────────────────────
  joinByInviteCode: async (code: string, username: string) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByInviteCode(code, { username })
      set({
        phase: 'waiting',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode: code,
        slots: slotsWithMe(result.slot, username),
      })
    } catch (err) {
      set({
        phase: 'error',
        errorMessage: err instanceof Error ? err.message : 'Join failed',
      })
      throw err
    }
  },

  // ── leaveRoom ──────────────────────────────────────────────────────────────
  leaveRoom: async (username = 'Player') => {
    const { roomId } = get()
    if (!roomId) {
      set({ phase: 'idle', showExitConfirm: false })
      return
    }
    wsClient.disconnect()
    try {
      await api.rooms.leave(roomId, { username })
    } catch {
      // Best-effort — server will detect disconnect anyway.
    }
    set({ phase: 'idle', showExitConfirm: false, roomId: null, mySlot: null })
  },

  // ── setShowExitConfirm ─────────────────────────────────────────────────────
  setShowExitConfirm: (v: boolean) => set({ showExitConfirm: v }),

  // ── setShowInvitePanel ─────────────────────────────────────────────────────
  setShowInvitePanel: (val: boolean) => set({ showInvitePanel: val }),

  // ── applyRoomState ─────────────────────────────────────────────────────────
  applyRoomState: (payload) => {
    set({
      slots: payload.slots,
      status: payload.status,
      inviteCode: payload.invite_code,
    })
  },

  // ── applyPlayerJoinedRoom ──────────────────────────────────────────────────
  applyPlayerJoinedRoom: (slot: number, userId: string, username: string) => {
    set((s) => {
      const slots = [...s.slots] as SlotOccupant[]
      slots[slot] = { type: 'Human', user_id: userId, username }
      return { slots }
    })
  },

  // ── applyPlayerLeftRoom ────────────────────────────────────────────────────
  applyPlayerLeftRoom: (slot: number) => {
    set((s) => {
      const slots = [...s.slots] as SlotOccupant[]
      slots[slot] = { type: 'Empty' }
      return { slots }
    })
  },

  // ── applyRoomStarting ──────────────────────────────────────────────────────
  applyRoomStarting: (countdownSeconds: number) => {
    set({ phase: 'starting', startCountdown: countdownSeconds })

    // Tick down the countdown.
    const tick = setInterval(() => {
      const { startCountdown } = get()
      if (startCountdown === null || startCountdown <= 1) {
        clearInterval(tick)
        set({ phase: 'in_game', startCountdown: 0 })
      } else {
        set({ startCountdown: startCountdown - 1 })
      }
    }, 1000)
  },

  // ── reset ──────────────────────────────────────────────────────────────────
  reset: () => set({
    phase: 'idle',
    roomId: null,
    mySlot: null,
    slots: [...EMPTY_SLOTS],
    status: null,
    inviteCode: null,
    startCountdown: null,
    searchElapsed: 0,
    showExitConfirm: false,
    errorMessage: null,
    isHost: false,
    turnSeconds: 10,
    showInvitePanel: false,
  }),
}))
