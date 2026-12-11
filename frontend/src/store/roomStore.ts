import { create } from 'zustand'
import { wsBase } from '../config/server'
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
  /** Server error code of the last failed join (e.g. BETA_ONLY), or 'NETWORK'. */
  errorCode: string | null
  /** True when the failed join was Quick Join (so the error screen can offer Try again). */
  errorFromQuickJoin: boolean
  /** Turn time limit stored on this room. */
  turnSeconds: number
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
   * Enters a room that already exists (a club or weekly table): connects the table (the server names
   * the host). The caller then navigates to `/game`.
   */
  enterRoom: (roomId: string, opts?: { weekly?: boolean }) => void
  /** Starts the table now (host only); bots fill the empty seats. A table that already started is not an error. */
  startNow: () => Promise<void>
  /** Leaves the room (explicit Leave, D27) and returns to idle. */
  leaveRoom: (username?: string) => Promise<void>
  setShowExitConfirm: (v: boolean) => void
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
  errorCode: null,
  errorFromQuickJoin: false,
  turnSeconds: 10,
  weekly: false,
}

/** Bearer token for room REST calls (the server requires it). */
async function authToken(): Promise<string | undefined> {
  return (await useAuthStore.getState().getFreshAccessToken()) ?? undefined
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
  // The room this tab is leaving, read before it is removed: only its own remembered record may be cleared.
  const leaving = storedRoomId()
  try {
    if (roomId === null) sessionStorage.removeItem(ACTIVE_ROOM_KEY)
    else sessionStorage.setItem(ACTIVE_ROOM_KEY, roomId)
  } catch {
    // storage unavailable: the refresh just will not rejoin
  }
  if (roomId === null) forgetRoom(leaving)
  else rememberRoom(roomId, isWeeklyRoom(roomId))
}

/** localStorage key of the last room, `{ roomId, userId, at }`: survives the phone killing the app (MOBILE1 P2). */
export const REMEMBERED_ROOM_KEY = 'remembered_room'
/** A remembered room older than this is ignored. */
export const REMEMBERED_ROOM_MAX_MS = 2 * 60 * 60 * 1000

function rememberRoom(roomId: string, weekly: boolean): void {
  try {
    const userId = useAuthStore.getState().user?.id
    if (userId === undefined) localStorage.removeItem(REMEMBERED_ROOM_KEY)
    else localStorage.setItem(REMEMBERED_ROOM_KEY, JSON.stringify({ roomId, userId, at: Date.now(), weekly }))
  } catch {
    // storage unavailable: no "Back to your table" after the app is killed
  }
}

/** Clears the remembered record only when it is for `leaving` (the room this tab leaves); another room's record stays. */
function forgetRoom(leaving: string | null): void {
  if (leaving === null) return
  try {
    const raw = localStorage.getItem(REMEMBERED_ROOM_KEY)
    if (raw === null) return
    const v: unknown = JSON.parse(raw)
    const id = typeof v === 'object' && v !== null ? (v as { roomId?: unknown }).roomId : undefined
    if (id === leaving || typeof id !== 'string') localStorage.removeItem(REMEMBERED_ROOM_KEY)
  } catch {
    // storage unavailable or damaged record: nothing to clear
  }
}

/**
 * The room to offer as "Back to your table": only when this tab remembers none, the record belongs to
 * `userId` and is under 2 h old. It never rejoins by itself.
 */
export function rememberedRoomId(userId: string | undefined, now: number = Date.now()): string | null {
  return readRemembered(userId, now)?.roomId ?? null
}

function readRemembered(userId: string | undefined, now: number): { roomId: string; weekly: boolean } | null {
  if (userId === undefined || storedRoomId() !== null) return null
  try {
    const raw = localStorage.getItem(REMEMBERED_ROOM_KEY)
    if (raw === null) return null
    const v: unknown = JSON.parse(raw)
    if (typeof v !== 'object' || v === null) return null
    const r = v as { roomId?: unknown; userId?: unknown; at?: unknown; weekly?: unknown }
    if (typeof r.roomId !== 'string' || r.userId !== userId || typeof r.at !== 'number') return null
    return now - r.at < REMEMBERED_ROOM_MAX_MS ? { roomId: r.roomId, weekly: r.weekly === true } : null
  } catch {
    return null
  }
}

/** Makes the remembered room this tab's room (so /game rejoins it); returns its id, or null when there is none. */
export function adoptRememberedRoom(userId: string | undefined): string | null {
  const r = readRemembered(userId, Date.now())
  if (r === null) return null
  if (r.weekly) storeWeeklyRoom(r.roomId)
  storeActiveRoom(r.roomId)
  return r.roomId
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
  useTableStore.getState().connect(new WsTransport({ baseUrl: wsBase(), roomId, getToken }))
}

function message(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback
}

/** The error state of a failed join: the message for logs, the code for the screen. */
function failure(err: unknown, fallback: string): { phase: 'error'; errorMessage: string; errorCode: string | null; errorFromQuickJoin: boolean } {
  // Only quickJoin sets errorFromQuickJoin, after this: a failed code join never offers Quick Join's Try again.
  return { phase: 'error', errorFromQuickJoin: false, errorMessage: message(err, fallback), errorCode: err instanceof ApiError ? err.code : err instanceof TypeError ? 'NETWORK' : null }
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
      })
      connectTable(result.room_id)
    } catch (err) {
      set({ errorMessage: message(err, 'Create room failed') })
      throw err
    }
  },

  quickJoin: async (username, userId) => {
    stopSearchTimer()
    set({ phase: 'searching', searchElapsed: 0, errorMessage: null, errorCode: null })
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
      set({ ...failure(err, 'Quick join failed'), errorFromQuickJoin: true })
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
      })
      connectTable(result.room_id)
    } catch (err) {
      set(failure(err, 'Create room failed'))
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
      set(failure(err, 'Join by code failed'))
    }
  },

  joinByRoomId: async (roomId, username) => {
    // No 'searching' phase (that is the Quick Join screen); a failed join leaves the phase as it was.
    set({ errorMessage: null })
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
      const failed = failure(err, 'Join failed')
      set({ errorMessage: failed.errorMessage, errorCode: failed.errorCode, errorFromQuickJoin: false })
      throw err
    }
  },

  joinByInviteCode: async (code, username) => {
    // No 'searching' phase: that is the Quick Join screen, and a code is answered at once. Home stays up.
    set({ errorMessage: null })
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
      // A wrong code is the caller's to report; the phase stays as it was (Home), not the error screen.
      const failed = failure(err, 'Join failed')
      set({ errorMessage: failed.errorMessage, errorCode: failed.errorCode, errorFromQuickJoin: false })
      throw err
    }
  },

  enterRoom: (roomId, opts = {}) => {
    stopSearchTimer()
    const weekly = opts.weekly === true || isWeeklyRoom(roomId)
    if (opts.weekly === true) storeWeeklyRoom(roomId)
    set({ phase: 'joined', roomId, mySlot: null, weekly, errorMessage: null })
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
    set({ phase: 'joined', roomId, mySlot: null, weekly: isWeeklyRoom(roomId), errorMessage: null })
    connectTable(roomId)
    return true
  },

  setShowExitConfirm: (v) => set({ showExitConfirm: v }),

  reset: () => {
    stopSearchTimer()
    useTableStore.getState().disconnect()
    storeActiveRoom(null)
    storeWeeklyRoom(null)
    set({ ...INITIAL })
  },
}))

// The server says the room is not ours: forget it everywhere, including the remembered copy (AD48, MOBILE1 P2).
useTableStore.subscribe((s, prev) => {
  if (s.error?.code === 'NOT_IN_ROOM' && prev.error?.code !== 'NOT_IN_ROOM') forgetRoom(storedRoomId())
})
