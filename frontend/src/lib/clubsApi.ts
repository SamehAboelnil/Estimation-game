// The only place the club screens call the server. Typed wrappers for `/api/clubs`.
import type { ClubCard } from '../types/generated/ClubCard'
import type { ClubList } from '../types/generated/ClubList'
import type { ClubPage } from '../types/generated/ClubPage'
import type { ClubSettings } from '../types/generated/ClubSettings'
import type { ClubPatch } from '../types/generated/ClubPatch'
import type { JoinReply } from '../types/generated/JoinReply'
import type { WithdrawReply } from '../types/generated/WithdrawReply'
import type { MemberAction } from '../types/generated/MemberAction'
import { ApiError, request } from './api'
import { useAuthStore } from '../store/authStore'

/** Club call: bearer token, `/api/clubs` prefix; a dead network becomes an ApiError with code NETWORK. */
async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = (await useAuthStore.getState().getFreshAccessToken()) ?? undefined
  try {
    return await request<T>(`/api/clubs${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }, token)
  } catch (e) {
    if (e instanceof TypeError) throw new ApiError('Cannot reach the server', 'NETWORK', 0)
    throw e
  }
}

/** Club calls used by the screens. */
export const clubsApi = {
  /** My clubs and the open public ones. */
  list: () => call<ClubList>(''),
  /** Everything the club page shows (members only). */
  page: (id: string) => call<ClubPage>(`/${id}`),
  /** Card for an invite code (outsiders may look). */
  cardByCode: (code: string) => call<ClubCard>(`/code/${encodeURIComponent(code)}`),
  /** Join with an invite code, any join mode. */
  joinByCode: (code: string) => call<{ id: string }>(`/code/${encodeURIComponent(code)}`, 'POST'),
  /** Create a club. */
  create: (settings: ClubSettings) => call<{ id: string }>('', 'POST', settings),
  /** Join a public club or ask a request club. */
  join: (id: string) => call<JoinReply>(`/${id}/join`, 'POST'),
  /** Take back my own request to join (idempotent). */
  withdraw: (id: string) => call<WithdrawReply>(`/${id}/join`, 'DELETE'),
  /** Change settings or reset the code (owner). */
  patch: (id: string, patch: ClubPatch) => call<ClubPage>(`/${id}`, 'PATCH', patch),
  /** Delete the club (owner). */
  remove: (id: string) => call<{ deleted: boolean }>(`/${id}`, 'DELETE'),
  /** Leave; the last member leaving deletes the club. */
  leave: (id: string) => call<{ deleted: boolean }>(`/${id}/leave`, 'POST'),
  /** Owner action on another person. */
  member: (id: string, userId: string, action: MemberAction) =>
    call<ClubPage>(`/${id}/members/${userId}`, 'POST', { action }),
  /**
   * Opens a table for the club (C2) and returns its room id. The caller then enters the room as its starter.
   * If the caller already sits at an unfinished table of this club, the server returns that one.
   */
  startTable: (id: string, turnSeconds?: number) =>
    call<{ room_id: string }>(`/${id}/tables`, 'POST', turnSeconds === undefined ? {} : { turn_seconds: turnSeconds }),
}
