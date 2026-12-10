import { create } from 'zustand'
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
  /**
   * After a page refresh: reconnects to the room remembered for this tab (the server re-attaches
   * the socket to the seat the user still holds). Returns false when there is nothing to resume
   * or a transport already exists.
   */
  resumeRoom: () => boolean
  /** Back to idle and drop any transport. */
  reset: () => void
}

const INITIAL = {
  phase: 'idle' as LocalRoomPhase,
  roomId: null,
  mySlot: null,
  inviteCode: null,
  searchElapsed: 0,
  showExitConfirm: false,
  errorMessage: null,
  isHost: false,
  turnSeconds: 10,
  showInvitePanel: false,
}

/** Bearer token for room REST calls (the server requires it). */
async function authToken(): Promise<string | undefined> {
  return (await useAuthStore.getState().getFreshAccessToken()) ?? undefined
}

function wsBaseUrl(): string {
  const env: unknown = import.meta.env.VITE_SERVER_URL
  if (typeof env === 'string' && env !== '') return env.replace(/^http/, 'ws')
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:8080`
}

/** sessionStorage key of the room this tab is seated in, so a page refresh can rejoin it. */
export const ACTIVE_ROOM_KEY = 'active_room_id'

function storeActiveRoom(roomId: string | null): void {
  try {
    if (roomId === null) sessionStorage.removeItem(ACTIVE_ROOM_KEY)
    else sessionStorage.setItem(ACTIVE_ROOM_KEY, roomId)
  } catch {
    // storage unavailable: the refresh just will not rejoin
  }
}

/** Room id remembered for this tab, if any. */
export function storedRoomId(): string | null {
  try {
    return sessionStorage.getItem(ACTIVE_ROOM_KEY)
  } catch {
    return null
  }
}

/** Connects tableStore to the room over WebSocket. */
function connectTable(roomId: string): void {
  storeActiveRoom(roomId)
  const getToken = (): Promise<string | null> => useAuthStore.getState().getFreshAccessToken()
  useTableStore.getState().connect(new WsTransport({ baseUrl: wsBaseUrl(), roomId, getToken }))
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
      }, await authToken())
      const mySlot = result.slot ?? 0
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot,
        inviteCode: result.invite_code,
        turnSeconds: result.turn_seconds,
        isHost: true,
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
      const result = await api.rooms.quickJoin({ username, user_id: userId }, await authToken())
      stopSearchTimer()
      if (get().phase !== 'searching') {
        // Cancelled while the request was in flight: free the seat (best effort).
        void api.rooms.leave(result.room_id, { username, user_id: userId }, await authToken()).catch(() => undefined)
        return
      }
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode: result.invite_code,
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
      const result = await api.rooms.create({ is_private: true, turn_seconds: 10, username }, await authToken())
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: 0,
        inviteCode: result.invite_code,
        isHost: true,
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ phase: 'error', errorMessage: message(err, 'Create room failed') })
    }
  },

  joinByCode: async (roomId, inviteCode, username) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByCode(roomId, { invite_code: inviteCode, username }, await authToken())
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode,
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ phase: 'error', errorMessage: message(err, 'Join by code failed') })
    }
  },

  joinByRoomId: async (roomId, username) => {
    set({ phase: 'searching', errorMessage: null })
    try {
      const result = await api.rooms.joinByRoomId(roomId, { username }, await authToken())
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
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
      const result = await api.rooms.joinByInviteCode(code, { username }, await authToken())
      set({
        phase: 'joined',
        roomId: result.room_id,
        mySlot: result.slot,
        inviteCode: code,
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
    storeActiveRoom(null)
    set({ ...INITIAL })
  },

  resumeRoom: () => {
    const roomId = storedRoomId()
    if (roomId === null || useTableStore.getState().transport !== null) return false
    set({ phase: 'joined', roomId, errorMessage: null })
    connectTable(roomId)
    return true
  },

  setShowExitConfirm: (v) => set({ showExitConfirm: v }),
  setShowInvitePanel: (val) => set({ showInvitePanel: val }),

  reset: () => {
    stopSearchTimer()
    useTableStore.getState().disconnect()
    storeActiveRoom(null)
    set({ ...INITIAL })
  },
}))
