import { create } from 'zustand'
import { ApiError, api } from '../lib/api'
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
  /** True for the person who opened this table and may press "Start now with bots". */
  canStart: boolean
  /** True when the table is a Weekly game: leaving it counts as 4th place (D52), so the Leave dialog says so. */
  weekly: boolean

  navigateToCreateGame: () => void
  createRoom: (opts: { is_private: boolean; turn_seconds: number; username: string; chat_enabled?: boolean; user_id?: string }) => Promise<void>
  quickJoin: (username: string, userId?: string) => Promise<void>
  createPrivateRoom: (name: string, username: string) => Promise<void>
  joinByCode: (roomId: string, inviteCode: string, username: string) => Promise<void>
  joinByInviteCode: (code: string, username: string) => Promise<void>
  joinByRoomId: (roomId: string, username: string) => Promise<void>
  /**
   * Enters a room that already exists (a club or weekly table): connects the table and remembers whether
   * this player may start it. The caller then navigates to `/game`.
   */
  enterRoom: (roomId: string, opts: { canStart: boolean; weekly?: boolean }) => void
  /** Starts the table now (host only); bots fill the empty seats. A table that already started is not an error. */
  startNow: () => Promise<void>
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
  canStart: false,
  weekly: false,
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

/** The REST Leave still on its way, if any; entering another room waits for it (at most [`LEAVE_WAIT_MS`]). */
let pendingLeave: Promise<void> | null = null
/** Longest a join waits for a pending Leave. */
export const LEAVE_WAIT_MS = 3000

/** Resolves when the pending REST Leave (if any) is done, or after 3 s. */
export async function waitForPendingLeave(): Promise<void> {
  const p = pendingLeave
  if (p === null) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([p, new Promise<void>((r) => { timer = setTimeout(r, LEAVE_WAIT_MS) })])
  clearTimeout(timer)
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

/** sessionStorage key of the room this tab may start (the player opened it): a refresh or "Back to your table" keeps Start now. */
export const STARTER_ROOM_KEY = 'starter_room_id'

function storeStarterRoom(roomId: string | null): void {
  try {
    if (roomId === null) sessionStorage.removeItem(STARTER_ROOM_KEY)
    else sessionStorage.setItem(STARTER_ROOM_KEY, roomId)
  } catch {
    // storage unavailable: Start now is just not restored
  }
}

/** sessionStorage key of the weekly room this tab sits in, so a refresh keeps the weekly Leave wording. */
export const WEEKLY_ROOM_KEY = 'weekly_room_id'

function storeWeeklyRoom(roomId: string | null): void {
  try {
    if (roomId === null) sessionStorage.removeItem(WEEKLY_ROOM_KEY)
    else sessionStorage.setItem(WEEKLY_ROOM_KEY, roomId)
  } catch {
    // storage unavailable: the refresh just loses the weekly wording
  }
}

function isWeeklyRoom(roomId: string): boolean {
  try {
    return sessionStorage.getItem(WEEKLY_ROOM_KEY) === roomId
  } catch {
    return false
  }
}

function isStarterRoom(roomId: string): boolean {
  try {
    return sessionStorage.getItem(STARTER_ROOM_KEY) === roomId
  } catch {
    return false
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
        canStart: true,
        showInvitePanel: result.invite_code !== null,
      })
      storeStarterRoom(result.room_id)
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
      await waitForPendingLeave()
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
      await waitForPendingLeave()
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
      await waitForPendingLeave()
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
      await waitForPendingLeave()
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

  enterRoom: (roomId, opts) => {
    stopSearchTimer()
    const canStart = opts.canStart || (!opts.weekly && isStarterRoom(roomId))
    if (opts.canStart) storeStarterRoom(roomId)
    const weekly = opts.weekly === true || isWeeklyRoom(roomId)
    if (opts.weekly === true) storeWeeklyRoom(roomId)
    set({ phase: 'joined', roomId, canStart, weekly, isHost: false, errorMessage: null })
    connectTable(roomId)
  },

  startNow: async () => {
    const roomId = get().roomId
    if (roomId === null) return
    try {
      await api.rooms.start(roomId, await authToken())
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GAME_STARTED') return
      throw err
    }
  },

  leaveRoom: async (username) => {
    stopSearchTimer()
    const table = useTableStore.getState()
    const roomId = get().roomId
    // Only a websocket table that is not open still holds the seat: an open socket carries the Leave itself,
    // and cancelling a search (no transport) must never forfeit a game.
    const needRest = table.transport?.kind === 'ws' && table.status !== 'open' && roomId !== null
    table.leave()
    // Everything local is cleared before any await, so a late Leave can never wipe the next room.
    storeActiveRoom(null)
    storeStarterRoom(null)
    storeWeeklyRoom(null)
    set({ ...INITIAL })
    if (needRest) {
      const user = useAuthStore.getState().user
      const body = { username: username ?? user?.username ?? 'Player', user_id: user?.id }
      const mine: Promise<void> = (async () => {
        try {
          await api.rooms.leave(roomId, body, await authToken())
        } catch {
          // best effort: the server also drops a seat that stays away
        }
      })().finally(() => { if (pendingLeave === mine) pendingLeave = null })
      pendingLeave = mine
    }
  },

  resumeRoom: () => {
    const roomId = storedRoomId()
    if (roomId === null || useTableStore.getState().transport !== null) return false
    set({ phase: 'joined', roomId, canStart: isStarterRoom(roomId), weekly: isWeeklyRoom(roomId), errorMessage: null })
    connectTable(roomId)
    return true
  },

  setShowExitConfirm: (v) => set({ showExitConfirm: v }),
  setShowInvitePanel: (val) => set({ showInvitePanel: val }),

  reset: () => {
    stopSearchTimer()
    useTableStore.getState().disconnect()
    storeActiveRoom(null)
    storeStarterRoom(null)
    storeWeeklyRoom(null)
    set({ ...INITIAL })
  },
}))
