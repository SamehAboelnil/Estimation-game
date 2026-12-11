import type { QueryClient } from '@tanstack/react-query'
import { useRoomStore, REMEMBERED_ROOM_KEY } from '../store/roomStore'

/** After sign-out or account deletion: leave the table, forget the room (also the remembered one) and drop cached server data, so the next person on this device sees nothing of the old account. */
export function endLocalSession(qc: QueryClient): void {
  useRoomStore.getState().reset()
  try {
    localStorage.removeItem(REMEMBERED_ROOM_KEY)
  } catch {
    // storage unavailable: nothing to clear
  }
  qc.clear()
}
