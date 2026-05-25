import { useUserStore } from '../store/userStore'

export function useAuth() {
  const { user, accessToken, setUser, setAccessToken } = useUserStore()
  return { user, accessToken, setUser, setAccessToken, isAuthenticated: !!accessToken }
}
