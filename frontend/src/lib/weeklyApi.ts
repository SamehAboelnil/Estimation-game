// The only place the Weekly screen calls the server (GET /api/weekly, POST /api/weekly/play).
import type { WeeklyPage } from '../types/generated/WeeklyPage'
import type { WeeklyPlay } from '../types/generated/WeeklyPlay'
import { request } from './api'
import { useAuthStore } from '../store/authStore'


async function token(): Promise<string | undefined> {
  return (await useAuthStore.getState().getFreshAccessToken()) ?? undefined
}

export type { WeeklyPage }

/** Weekly calls used by the screen and the Home tile. */
export const weeklyApi = {
  /** The board, my row and whether I have a game running. */
  get: async () => request<WeeklyPage>('/api/weekly', undefined, await token()),
  /** Opens (or returns) my weekly game; it starts at once with bots. */
  play: async () => request<WeeklyPlay>('/api/weekly/play', { method: 'POST' }, await token()),
}
