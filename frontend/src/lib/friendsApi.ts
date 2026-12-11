// The only place the friends screens call the server. Typed wrappers for `/api/friends`.
import type { FriendAction } from '../types/generated/FriendAction'
import type { FriendRequest } from '../types/generated/FriendRequest'
import type { FriendSettings } from '../types/generated/FriendSettings'
import type { FriendsPage } from '../types/generated/FriendsPage'
import type { FriendsPulse } from '../types/generated/FriendsPulse'
import type { Sent } from '../types/generated/Sent'
import { ApiError, request } from './api'
import { useAuthStore } from '../store/authStore'

/** Friends call: bearer token, `/api/friends` prefix; a dead network becomes an ApiError with code NETWORK. */
async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = (await useAuthStore.getState().getFreshAccessToken()) ?? undefined
  try {
    return await request<T>(`/api/friends${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }, token)
  } catch (e) {
    if (e instanceof TypeError) throw new ApiError('Cannot reach the server', 'NETWORK', 0)
    throw e
  }
}

/** Friends calls used by the screens. */
export const friendsApi = {
  /** Everything the Friends screen shows. */
  page: () => call<FriendsPage>(''),
  /** Ask by exact username or by link code. The reply is always the same "sent". */
  request: (body: FriendRequest) => call<Sent>('/requests', 'POST', body),
  /** Accept, decline, remove, block or unblock one person; returns the fresh page. */
  act: (userId: string, action: FriendAction) => call<FriendsPage>(`/${encodeURIComponent(userId)}`, 'POST', { action }),
  /** Change a privacy switch or make a new link. */
  settings: (patch: FriendSettings) => call<FriendsPage>('/settings', 'PATCH', patch),
  /** Heartbeat and mailbox: marks me present; returns my request count and open game invites. */
  pulse: () => call<FriendsPulse>('/pulse', 'POST'),
  /** Invite a friend to my waiting room (the reply never says whether anything was sent). */
  invite: (roomId: string, userId: string) => call<Sent>('/invites', 'POST', { room_id: roomId, user_id: userId }),
  /** "Not now" on an invite. */
  notNow: (roomId: string) => call<Sent>(`/invites/${encodeURIComponent(roomId)}`, 'DELETE'),
}
