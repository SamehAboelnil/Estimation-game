import { api } from './api'
import type { AvatarChoice } from './avatarArt'
import { useAuthStore } from '../store/authStore'

/**
 * Stores the signed-in player's avatar through the existing profile call, then shows it at once.
 * Only face and colour are ever sent; accessories and looks are never part of it. Throws when it could not be stored.
 */
export async function saveMyAvatar(choice: AvatarChoice): Promise<void> {
  const user = useAuthStore.getState().user
  const token = await useAuthStore.getState().getFreshAccessToken()
  if (!user || !token) throw new Error('not signed in')
  const avatar: AvatarChoice = { face: choice.face, color: choice.color }
  await api.users.update(user.id, { avatar_config: { face: avatar.face, color: avatar.color } }, token)
  useAuthStore.setState({ user: { ...user, avatar } })
}