import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import { SESSION_TEXT } from '../config/sessionText'
import { SAMEH_TEXT } from '../config/samehText'

/**
 * Holds its children back until the stored session has been resolved, so a signed-in player never
 * sees the login screen while the refresh token is being exchanged. If the server cannot be
 * reached the token is kept and a retry screen is shown (login is only for a missing or refused token).
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const sessionReady = useAuthStore((s) => s.sessionReady)
  const unreachable = useAuthStore((s) => s.sessionUnreachable)
  const user = useAuthStore((s) => s.user)
  const loadFromStorage = useAuthStore((s) => s.loadFromStorage)
  const navigate = useNavigate()

  if (!sessionReady) {
    return (
      <div data-testid="session-loading" className="min-h-screen bg-blue-950 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-blue-400 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }
  if (unreachable && user === null) {
    return (
      <div data-testid="session-unreachable" className="min-h-screen bg-blue-950 flex flex-col items-center justify-center gap-4 text-white text-center px-8">
        <p className="text-xl font-semibold">{SESSION_TEXT.unreachableTitle}</p>
        <p className="text-gray-300">{SESSION_TEXT.unreachableBody}</p>
        <button onClick={() => { void loadFromStorage() }} className="bg-green-600 hover:bg-green-500 text-white px-8 py-3 rounded-xl text-lg">
          {SESSION_TEXT.retry}
        </button>
        <button data-testid="play-offline" onClick={() => navigate('/offline')} className="bg-gray-700 hover:bg-gray-600 text-white px-8 py-3 rounded-xl text-lg">
          {SESSION_TEXT.playOffline}
        </button>
        <button data-testid="sameh-link" onClick={() => navigate('/sameh')} className="text-gray-400 underline text-sm">
          {SAMEH_TEXT.link}
        </button>
      </div>
    )
  }
  return <>{children}</>
}
