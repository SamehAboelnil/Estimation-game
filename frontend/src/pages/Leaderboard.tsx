import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type LeaderboardEntry } from '../lib/api'
import { useAuthStore } from '../store/authStore'
import { avatarUrl, defaultAvatarFor, isAvatarChoice } from '../lib/avatars'

/** The player's chosen picture, or the id-based default when none was stored (never a Google photo). */
function Avatar({ config, id, username, size = 36 }: {
  config: Record<string, unknown>
  id: string
  username: string
  size?: number
}) {
  const choice = isAvatarChoice(config) ? config : defaultAvatarFor(id)
  return (
    <img
      src={avatarUrl(choice)}
      alt={username}
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
    />
  )
}

const RANK_ICON: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' }

export default function Leaderboard() {
  const navigate = useNavigate()
  const currentUserId = useAuthStore((s) => s.user?.id)
  const [entries, setEntries] = useState<LeaderboardEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api.leaderboard.get(50)
      .then(setEntries)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col items-center p-4 pt-8">
      <div className="w-full max-w-md mb-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-gray-400 text-sm hover:text-white">
          ←
        </button>
        <h1 className="text-white font-bold text-xl">Leaderboard</h1>
      </div>

      {loading && <p className="text-gray-500 mt-8">Loading…</p>}
      {error && <p className="text-red-400 mt-8 text-sm">{error}</p>}

      {!loading && !error && (
        <div className="w-full max-w-md flex flex-col gap-2">
          {entries.map((e) => (
            <div
              key={e.id}
              className={`flex items-center gap-3 px-4 py-3 rounded-xl ${
                e.id === currentUserId
                  ? 'bg-green-900 border border-green-600'
                  : 'bg-gray-900'
              }`}
            >
              <span className="w-8 text-center text-sm font-bold text-gray-400">
                {RANK_ICON[e.rank] ?? `#${e.rank}`}
              </span>
              <Avatar config={e.avatar_config} id={e.id} username={e.username} />
              <div className="flex-1 min-w-0">
                <p className="text-white text-sm font-bold truncate">
                  {e.username}
                  {e.id === currentUserId && (
                    <span className="text-green-400 text-xs ml-1">(you)</span>
                  )}
                </p>
                <p className="text-gray-400 text-xs">Level {e.level}</p>
              </div>
              <div className="text-right">
                <p className="text-yellow-400 text-sm font-bold">{e.xp.toLocaleString()}</p>
                <p className="text-gray-500 text-xs">XP</p>
              </div>
            </div>
          ))}
          {entries.length === 0 && (
            <p className="text-gray-500 text-sm text-center py-8">No players yet.</p>
          )}
        </div>
      )}
    </div>
  )
}
