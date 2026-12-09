import { create } from 'zustand'
import type { SlotOccupant } from '../types/room'
import { api } from '../lib/api'
import { WsTransport } from '../transport/WsTransport'
import { useAuthStore } from './authStore'
import { useTableStore } from './tableStore'

// ── Lobby phase ──────────────────────────────────────────────────────────────
// create_game / searching / noRooms / error / idle are local UX states kept here.
// waiting / starting / in_game are DERIVED from tableStore.room.status (see roomPhaseOf).

/** Local (REST-flow) phase; `joined` means a transport is connected and the room status rules. */
export type LocalRoomPhase = 'idle' | 'create_game' | 'searching' | 'noRooms' | 'error' | 'joined'

/** Phase the Entry/router acts on. */
export type RoomPhase = 'idle' | 'create_game' | 'searching' | 'noRooms' | 'error' | 'waiting' | 'starting' | 'in_game'

/** Combines the local phase with the server room status. Pure. */
export function roomPhaseOf(local: LocalRoomPhase, status: 'Waiting' | 'Starting' | 'InProgress' | 'Finished' | null): RoomPhase {
  if (local !== 'joined') return local
  if (status === 'Starting') return 'starting'
  if (status === 'InProgress' || status === 'Finished') return 'in_game'
  return 'waiting'
}

/** Derived room phase for components. */
export function useRoomPhase(): RoomPhase {
  const local = useRoomStore((s) => s.phase)
  const status = useTableStore((s) => s.room?.status ?? null)
  return roomPhaseOf(local, status)
}

// ── Store interface ───────────────────────────────────────────────────────────

interface RoomStore {
  /** Local phase; use `useRoomPhase()` for the full derived phase. */
  phase: LocalRoomPhase
  roomId: string | null
  mySlot: number | null
  /** Legacy lobby slots (only the local player); the server's RoomState lives in tableStore. */
  slots: SlotOccupant[]
  inviteCode: string | null
  /** Elapsed search time in seconds (0-60). */
  searchElapsed: number
  showExitConfirm: boolean
  errorMessage: string | null
  /** Whether the local player is the room creator (host). */
  isHost: boolean
  /** Turn time limit stored on this room. */
  turnSeconds: number
  showInvitePanel: boolean

  navigateToCreateGame: () => void
  createRoom: (opts: { is_private: boolean; turn_seconds: number; username: string; chat_enabled?: boolean; user_id?: string }) => Promise<void>
  quickJoin: (username: string, userId?: string) => Promise<void>
  createPrivateRoom: (name: string, username: string) => Promise<void>
  joinByCode: (roomId: string, inviteCode: string, username: string) => Promise<void>
  joinByInviteCode: (code: string, username: string) => Promise<void>
  joinByRoomId: (roomId: string, username: string) => Promise<void>
  /** Leaves the room (explicit Leave, D27) and returns to idle. */
  leaveRoom: (username?: string) => Promise<void>
  setShowExitConfirm: (v: boolean) => void
  setShowInvitePanel: (val: boolean) => void
  /** Back to idle and drop any transport. */
  reset: () => void
}

const EMPTY_SLOTS: SlotOccupant[] = [{ type: 'Empty' }, { type: 'Empty' }, { type: 'Empty' }, { type: 'Empty' }]

function slotsWithMe(slot: number, username: string, userId = ''): SlotOccupant[] {
  const s: SlotOccupant[] = [...EMPTY_SLOTS]
  s[slot] = { type: 'Human', user_id: userId, username }
  return s
}

const INITIAL = {
  phase: 'idle' as LocalRoomPhase,
  roomId: null,
  mySlot: null,
  slots: [...EMPTY_SLOTS],
  inviteCode: null,
  searchElapsed: 0,
  showExitConfirm: false,
  errorMessage: null,
  isHost: false,
  turnSeconds: 10,
  showInvitePanel: false,
}

function wsBaseUrl(): string {
  const env: unknown = import.meta.env.VITE_SERVER_URL
  if (typeof env === 'string' && env !== '') return env.replace(/^http/, 'ws')
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:8080`
}

/** Connects tableStore to the room over WebSocket. */
function connectTable(roomId: string): void {
  const token = useAuthStore.getState().accessToken ?? ''
  useTableStore.getState().connect(new WsTransport({ baseUrl: wsBaseUrl(), roomId, token }))
}

function message(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback
}

let searchTimer: ReturnType<typeof setInterval> | null = null
function stopSearchTimer(): void {
  if (searchTimer !== null) clearInterval(searchTimer)
  searchTimer = null
}

/** REST flows only; the game itself runs through tableStore (AD36). */
export const useRoomStore = create<RoomStore>((set, get) => ({
  ...INITIAL,

  navigateToCreateGame: () => set({ phase: 'create_game', errorMessage: null }),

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
        phase: 'joined',
        roomId: result.room_id,
        mySlot,
        inviteCode: result.invite_code,
        turnSeconds: result.turn_seconds,
        isHost: true,
        slots: slotsWithMe(mySlot, opts.username),
        showInvitePanel: result.invite_code !== null,
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ errorMessage: message(err, 'Create room failed') })
      throw err
    }
  },

  quickJoin: async (username, userId) => {
    stopSearchTimer()
    set({ phase: 'searching', searchElapsed: 0, errorMessage: null })
    searchTimer = setInterval(() => {
      const { phase, searchElapsed } = get()
      if (phase !== 'searching') {
        stopSearchTimer()
        return
      }
      if (searchElapsed + 1 >= 60) {
        stopSearchTimer()
        set({ phase: 'noRooms', searchElapsed: 60 })
      } else {
        set({ searchElapsed: searchElapsed + 1 })
      }
    }, 1000)
    try {
      const result = await api.rooms.quickJoin({ username, user_id: userId })
      stopSearchTimer()
      if (get().phase !== 'searching') {
        // Cancelled while the request was in flight: free the seat (best effort).
        void api.rooms.leave(result.room_id, { username, user_id: userId }).catch(() => undefined)
        return
      }
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode: result.invite_code,
        slots: slotsWithMe(result.slot, username, userId),
      })
      connectTable(result.room_id)
    } catch (err) {
      stopSearchTimer()
      set({ phase: 'error', errorMessage: message(err, 'Quick join failed') })
    }
  },

  createPrivateRoom: async (_name, username) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.create({ is_private: true, turn_seconds: 10, username })
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: 0,
        inviteCode: result.invite_code,
        isHost: true,
        slots: slotsWithMe(0, username),
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ phase: 'error', errorMessage: message(err, 'Create room failed') })
    }
  },

  joinByCode: async (roomId, inviteCode, username) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByCode(roomId, { invite_code: inviteCode, username })
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode,
        slots: slotsWithMe(result.slot, username),
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ phase: 'error', errorMessage: message(err, 'Join by code failed') })
    }
  },

  joinByRoomId: async (roomId, username) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByRoomId(roomId, { username })
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
        slots: slotsWithMe(result.slot, username),
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ phase: 'error', errorMessage: message(err, 'Join failed') })
      throw err
    }
  },

  joinByInviteCode: async (code, username) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByInviteCode(code, { username })
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode: code,
        slots: slotsWithMe(result.slot, username),
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ phase: 'error', errorMessage: message(err, 'Join failed') })
      throw err
    }
  },

  leaveRoom: async () => {
    stopSearchTimer()
    useTableStore.getState().leave()
    set({ ...INITIAL, slots: [...EMPTY_SLOTS] })
  },

  setShowExitConfirm: (v) => set({ showExitConfirm: v }),
  setShowInvitePanel: (val) => set({ showInvitePanel: val }),

  reset: () => {
    stopSearchTimer()
    useTableStore.getState().disconnect()
    set({ ...INITIAL, slots: [...EMPTY_SLOTS] })
  },
}))
