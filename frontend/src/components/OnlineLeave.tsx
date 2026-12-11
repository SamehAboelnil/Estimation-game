import { useEffect, useLayoutEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRoomStore } from '../store/roomStore'
import { useAuthStore } from '../store/authStore'
import { useTableStore } from '../store/tableStore'
import ExitConfirmModal from './rooms/ExitConfirmModal'
import { TABLE_TEXT } from '../config/tableText'

/**
 * Leave for an online table. In the waiting room it leaves at once, with no question (D57), and so does the browser
 * or Android Back button; in a running game it asks first, because a bot then keeps the seat for good (D27). Hidden offline (that table has its own button) and once the
 * game is over (the scoreboard has Home). Before the first snapshot it shows only after a fresh join (the player
 * already sits in the room); a resumed room has the connecting screen with Home instead.
 */
export function OnlineLeave() {
  const navigate = useNavigate()
  const freshJoin = useRoomStore((s) => s.phase === 'joined' && s.mySlot !== null)
  const show = useTableStore((s) => s.transport !== null && s.transport.kind !== 'local' && s.status !== 'replaced' && (s.room !== null || freshJoin) && !(s.room === null && s.error?.code === 'NOT_IN_ROOM') && s.view?.final_result == null)
  // Before the game there is no hand and no chat, so Leave sits in the bottom-left corner; in play it sits under the chat button.
  // Known lobby only: a snapshot says Waiting/Starting, or (no snapshot yet) a fresh join, which is always a lobby. An unknown room asks like a game.
  const lobby = useTableStore((s) => (s.room === null ? freshJoin : s.room.status === 'Waiting' || s.room.status === 'Starting'))
  const confirming = useRoomStore((s) => s.showExitConfirm)
  const setShowExitConfirm = useRoomStore((s) => s.setShowExitConfirm)
  // A hidden Leave never leaves a dialog waiting behind it (a replaced tab must not be able to LEAVE).
  useEffect(() => { if (!show && confirming) setShowExitConfirm(false) }, [show, confirming, setShowExitConfirm])
  // Back from the lobby frees the seat like Leave. This component lives inside the /game route, so Back unmounts it:
  // if that happens in the lobby with the URL already elsewhere, the player walked away from the table (the Leave
  // button clears the room first, so it never gets here). A running game keeps its seat (that is D62, phone Back).
  const inLobby = useRef(false)
  inLobby.current = show && lobby
  useLayoutEffect(() => () => {
    // The live snapshot decides again here: a room that moved on to InProgress, or is unknown, keeps its seat.
    const live = useTableStore.getState().room?.status
    if (inLobby.current && (live === 'Waiting' || live === 'Starting') && window.location.pathname !== '/game') {
      void useRoomStore.getState().leaveRoom(useAuthStore.getState().user?.username)
    }
  }, [])
  const leaveNow = async () => {
    await useRoomStore.getState().leaveRoom(useAuthStore.getState().user?.username)
    navigate('/', { replace: true })
  }
  if (!show) return null
  return (
    <>
      <button
        data-testid="online-leave"
        onClick={() => (lobby ? void leaveNow() : setShowExitConfirm(true))}
        className="fixed z-30 px-3 rounded-lg text-xs"
        style={{ left: 12, ...(lobby ? { bottom: 12 } : { top: 'calc(58% + 52px)' }), minHeight: 32, background: 'rgba(26,26,26,0.85)', border: '1px solid #444', color: '#a1a1aa', cursor: 'pointer' }}
      >
        {TABLE_TEXT.leave}
      </button>
      {confirming && !lobby && <ExitConfirmModal onLeft={() => navigate('/', { replace: true })} />}
    </>
  )
}
