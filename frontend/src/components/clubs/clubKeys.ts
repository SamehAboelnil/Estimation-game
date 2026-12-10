import { useAuthStore } from '../../store/authStore'

/** Query keys of the club screens. They carry the user id so one account never sees another's cached data. */
export const clubKeys = {
  list: (userId: string) => ['clubs', userId] as const,
  page: (userId: string, clubId: string) => ['club', userId, clubId] as const,
  card: (userId: string, code: string) => ['club-card', userId, code] as const,
}

/** Id of the signed-in user ('' when signed out) for building query keys. */
export function useKeyUserId(): string {
  return useAuthStore((s) => s.user?.id) ?? ''
}
