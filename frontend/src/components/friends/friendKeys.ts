import { useAuthStore } from '../../store/authStore'

/** Query keys of the friends screens; they carry the user id so one account never sees another's cache. */
export const friendKeys = {
  page: (userId: string) => ['friends', userId] as const,
  pulse: (userId: string) => ['friends-pulse', userId] as const,
}

/** Id of the signed-in user ('' when signed out) for building query keys. */
export function useFriendsUserId(): string {
  return useAuthStore((s) => s.user?.id) ?? ''
}
