export interface User {
  id: string
  username: string
  email?: string
  xp: number
  level: number
  coins: number
  avatar_config: Record<string, unknown>
}
