import { useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { clubsApi } from '../../lib/clubsApi'
import { useAuthStore } from '../../store/authStore'
import { useRoomStore, waitForPendingLeave } from '../../store/roomStore'

/** Connects the room store to an existing room; `canStart` is true only for the person who opened the table. */
function enterRoom(roomId: string, canStart: boolean): void {
  useRoomStore.getState().enterRoom(roomId, { canStart })
}

/** What the club screens can do with a table. Every function rejects with an Error the screen shows. */
export interface ClubRoomEntry {
  /** "Start a table": opens (or returns) the club's table and enters it as its starter. */
  startTable: (clubId: string) => Promise<void>
  /** "Join" at a waiting table: seats me, then enters. */
  joinTable: (roomId: string) => Promise<void>
  /** "Open" / "Back to your table": enters a table I already sit at. */
  openTable: (roomId: string) => void
}

/** Hook form of the room entry; navigates to the table once the room store has connected. */
export function useClubRoomEntry(): ClubRoomEntry {
  const navigate = useNavigate()
  return {
    startTable: async (clubId) => {
      await waitForPendingLeave()
      const { room_id } = await clubsApi.startTable(clubId)
      enterRoom(room_id, true)
      navigate('/game')
    },
    joinTable: async (roomId) => {
      await waitForPendingLeave()
      const token = (await useAuthStore.getState().getFreshAccessToken()) ?? undefined
      const username = useAuthStore.getState().user?.username ?? 'Player'
      await api.rooms.joinByRoomId(roomId, { username }, token)
      enterRoom(roomId, false)
      navigate('/game')
    },
    openTable: (roomId) => {
      enterRoom(roomId, false)
      navigate('/game')
    },
  }
}
