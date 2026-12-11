// Typed fetch wrappers for all REST endpoints.
// Components must never call fetch() directly — use these instead.

import { apiBase } from '../config/server'

const BASE = apiBase()

/** A failed REST call: same message as before, plus the server's error `code` and the HTTP `status`. */
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  constructor(message: string, code: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

export async function request<T>(
  path: string,
  init?: RequestInit,
  token?: string,
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(BASE + path, {
    ...init,
    // After ...init so a caller-supplied headers object can never drop Authorization.
    headers: { ...headers, ...(init?.headers as Record<string, string>) },
  })
  const text = await res.text()
  if (!text)
    throw new ApiError(
      `Server returned an empty response (HTTP ${res.status}) — is the server running?`,
      res.status === 404 ? 'NOT_FOUND' : 'EMPTY_RESPONSE',
      res.status,
    )
  let json: { data: unknown; error: { message: string; code?: string } | null }
  try {
    json = JSON.parse(text)
  } catch {
    throw new ApiError(
      `Unexpected server response (HTTP ${res.status}): ${text.slice(0, 120)}`,
      `HTTP_${res.status}`,
      res.status,
    )
  }
  if (json.error) throw new ApiError(json.error.message, json.error.code ?? `HTTP_${res.status}`, res.status)
  return json.data as T
}

export interface TokenPair {
  access_token: string
  refresh_token: string
}

export interface UserProfile {
  id: string
  username: string
  xp: number
  level: number
  coins: number
  avatar_config: Record<string, unknown>
}

export interface LeaderboardEntry {
  rank: number
  id: string
  username: string
  xp: number
  level: number
  avatar_config: Record<string, unknown>
}

export interface RoomSummary {
  id: string
  name: string
  player_count: number
  private: boolean
  status: string
  invite_code: string | null
  turn_seconds: number
}

export interface CreateRoomResult {
  room_id: string
  invite_code: string | null
  is_private: boolean
  turn_seconds: number
  status: string
  slot: number
}

export interface QuickJoinResult {
  room_id: string
  slot: number
  invite_code: string | null
}

export const api = {
  auth: {
    register: (body: { username: string; email: string; password: string }) =>
      request<TokenPair>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
    login: (body: { email: string; password: string }) =>
      request<TokenPair>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
    refresh: (body: { refresh_token: string }) =>
      request<TokenPair>('/auth/refresh', { method: 'POST', body: JSON.stringify(body) }),
  },

  users: {
    get: (id: string) => request<UserProfile>(`/api/users/${id}`),
    update: (
      id: string,
      body: { username?: string; avatar_config?: Record<string, unknown> },
      token: string,
    ) =>
      request<UserProfile>(`/api/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }, token),
  },

  leaderboard: {
    get: (limit = 50) => request<LeaderboardEntry[]>(`/api/leaderboard?limit=${limit}`),
  },

  rooms: {
    list: (token?: string) => request<RoomSummary[]>('/api/rooms', undefined, token),
    /** Host-only: start the table now, bots fill the empty seats. 403 NOT_HOST, 409 GAME_STARTED. */
    start: (roomId: string, token?: string) =>
      request<{ started: boolean }>(`/api/rooms/${roomId}/start`, { method: 'POST' }, token),
    get: (roomId: string, token?: string) => request<RoomSummary>(`/api/rooms/${roomId}`, undefined, token),
    create: (body: { is_private: boolean; turn_seconds: number; username?: string; chat_enabled?: boolean; user_id?: string }, token?: string) =>
      request<CreateRoomResult>('/api/rooms', { method: 'POST', body: JSON.stringify(body) }, token),
    quickJoin: (body: { username: string; user_id?: string }, token?: string) =>
      request<QuickJoinResult>('/api/rooms/quick-join', { method: 'POST', body: JSON.stringify(body) }, token),
    joinByCode: (roomId: string, body: { invite_code: string; username: string; user_id?: string }, token?: string) =>
      request<{ room_id: string; slot: number }>(`/api/rooms/${roomId}/join-by-code`, { method: 'POST', body: JSON.stringify(body) }, token),
    joinByInviteCode: (code: string, body: { username: string; user_id?: string }, token?: string) =>
      request<{ room_id: string; slot: number; invite_code: string | null; turn_seconds: number }>(
        '/api/rooms/join-by-code',
        { method: 'POST', body: JSON.stringify({ invite_code: code, ...body }) }, token
      ),
    joinByRoomId: (roomId: string, body: { username: string; user_id?: string }, token?: string) =>
      request<{ room_id: string; slot: number; turn_seconds: number; status: string }>(
        `/api/rooms/${roomId}/join`,
        { method: 'POST', body: JSON.stringify(body) }, token
      ),
    leave: (roomId: string, body: { username: string; user_id?: string }, token?: string) =>
      request<{ left: boolean }>(`/api/rooms/${roomId}/leave`, { method: 'DELETE', body: JSON.stringify(body) }, token),
  },

  store: {
    items: () =>
      request<RawStoreItem[]>('/api/store/items').then((rows) => rows.map(normalizeStoreItem)),
    purchase: (body: { item_id: string; receipt: string }, token: string) =>
      request('/api/store/purchase', { method: 'POST', body: JSON.stringify(body) }, token),
  },
}

/** Store row as the server sends it: NUMERIC columns arrive as strings. */
interface RawStoreItem extends Omit<StoreItem, 'price_usd'> {
  price_usd: number | string | null
}

/** Parses a USD price that may be a number or a numeric string; null when absent or not a number. */
export function parsePriceUsd(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

function normalizeStoreItem(item: RawStoreItem): StoreItem {
  return { ...item, price_usd: parsePriceUsd(item.price_usd) }
}

export interface StoreItem {
  id: string
  name: string
  type: 'card_deck' | 'background' | 'avatar_item' | 'coins'
  price_coins: number | null
  price_usd: number | null
  metadata: Record<string, unknown>
}
