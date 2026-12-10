import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'
import ExitConfirmModal from './rooms/ExitConfirmModal'
import { TABLE_TEXT } from '../config/tableText'

/**
 * Leave for an online table (waiting room and game). Hidden offline (that table has its own button), before the
 * first snapshot (CONNECTING has Home) and once the game is over (the scoreboard has Home).
 */
export function OnlineLeave() {
  const navigate = useNavigate()
  const show = useTableStore((s) => s.transport !== null && s.transport.kind !== 'local' && s.room !== null && s.status !== 'replaced' && s.view?.final_result == null)
  // Before the game there is no hand and no chat, so Leave sits in the bottom-left corner; in play it sits under the chat button.
  const lobby = useTableStore((s) => s.room?.status === 'Waiting' || s.room?.status === 'Starting')
  const confirming = useRoomStore((s) => s.showExitConfirm)
  const setShowExitConfirm = useRoomStore((s) => s.setShowExitConfirm)
  // A hidden Leave never leaves a dialog waiting behind it (a replaced tab must not be able to LEAVE).
  useEffect(() => { if (!show && confirming) setShowExitConfirm(false) }, [show, confirming, setShowExitConfirm])
  if (!show) return null
  return (
    <>
      <button
        data-testid="online-leave"
        onClick={() => setShowExitConfirm(true)}
        className="fixed z-30 px-3 rounded-lg text-xs"
        style={{ left: 12, ...(lobby ? { bottom: 12 } : { top: 'calc(58% + 52px)' }), minHeight: 32, background: 'rgba(26,26,26,0.85)', border: '1px solid #444', color: '#a1a1aa', cursor: 'pointer' }}
      >
        {TABLE_TEXT.leave}
      </button>
      {confirming && <ExitConfirmModal onLeft={() => navigate('/', { replace: true })} />}
    </>
  )
}
