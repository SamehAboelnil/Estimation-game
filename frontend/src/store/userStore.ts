import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { User } from '../types/user'
import { api } from '../lib/api'

interface UserStore {
  user: User | null
  accessToken: string | null
  refreshToken: string | null

  setUser: (user: User | null) => void
  setAccessToken: (token: string | null) => void

  /** Login: sets tokens + fetches full profile from server. */
  loginWithTokens: (accessToken: string, refreshToken: string) => Promise<void>
  logout: () => void
  /** Refresh profile data from server (call after updating). */
  refreshProfile: () => Promise<void>
}

// Decode sub (user UUID) from JWT payload without a library.
function decodeJwtSub(token: string): string {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    return payload.sub as string
  } catch {
    return ''
  }
}

export const useUserStore = create<UserStore>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,

      setUser: (user) => set({ user }),
      setAccessToken: (accessToken) => set({ accessToken }),

      loginWithTokens: async (accessToken, refreshToken) => {
        set({ accessToken, refreshToken })
        const id = decodeJwtSub(accessToken)
        if (!id) return
        try {
          const profile = await api.users.get(id)
          set({
            user: {
              id: profile.id,
              username: profile.username,
              xp: profile.xp,
              level: profile.level,
              coins: profile.coins,
              avatar_config: profile.avatar_config,
            },
          })
        } catch {
          // Server not available (offline mode) — keep minimal user.
          set({ user: { id, username: id.slice(0, 8), xp: 0, level: 1, coins: 500, avatar_config: {} } })
        }
      },

      logout: () => set({ user: null, accessToken: null, refreshToken: null }),

      refreshProfile: async () => {
        const { user, accessToken } = get()
        if (!user || !accessToken) return
        try {
          const profile = await api.users.get(user.id)
          set({
            user: {
              ...get().user!,
              username: profile.username,
              xp: profile.xp,
              level: profile.level,
              coins: profile.coins,
              avatar_config: profile.avatar_config,
            },
          })
        } catch { /* ignore */ }
      },
    }),
    { name: 'estimation-user', partialize: (s) => ({ user: s.user, accessToken: s.accessToken, refreshToken: s.refreshToken }) },
  ),
)
