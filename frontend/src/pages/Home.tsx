import { useNavigate } from 'react-router-dom'
import { useUserStore } from '../store/userStore'

function Avatar({ config, username, size = 40 }: {
  config: Record<string, unknown>
  username: string
  size?: number
}) {
  const color = (config.color as string) ?? '#3498db'
  return (
    <div
      style={{
        width: size, height: size, borderRadius: '50%', background: color,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: size * 0.36, fontWeight: 'bold', color: '#fff',
      }}
    >
      {username.slice(0, 2).toUpperCase()}
    </div>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const user = useUserStore((s) => s.user)

  return (
    <main className="min-h-screen bg-green-900 flex flex-col items-center justify-center gap-6 p-4">
      {/* User header */}
      {user ? (
        <button
          onClick={() => navigate('/profile')}
          className="flex items-center gap-3 bg-green-800 hover:bg-green-700 rounded-xl px-4 py-2 transition-colors"
        >
          <Avatar config={user.avatar_config} username={user.username} />
          <div className="text-left">
            <p className="text-white text-sm font-bold">{user.username}</p>
            <p className="text-green-300 text-xs">Lv.{user.level} · {user.xp.toLocaleString()} XP</p>
          </div>
        </button>
      ) : (
        <div />
      )}

      <h1 className="text-white text-4xl font-bold tracking-tight">Estimation</h1>
      <p className="text-green-300 text-sm">The Middle Eastern card game</p>

      <div className="flex flex-col gap-3 w-full max-w-xs">
        <button
          onClick={() => navigate('/game')}
          className="w-full py-3 bg-yellow-500 hover:bg-yellow-400 text-gray-900 font-bold rounded-xl text-lg transition-colors"
        >
          Play vs AI
        </button>

        <button
          onClick={() => navigate('/lobby')}
          className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-lg transition-colors"
        >
          Play Online
        </button>

        <div className="flex gap-2 mt-1">
          <button
            onClick={() => navigate('/leaderboard')}
            className="flex-1 py-2 bg-green-700 hover:bg-green-600 text-white font-bold rounded-xl text-sm transition-colors"
          >
            Leaderboard
          </button>
          <button
            onClick={() => navigate('/store')}
            className="flex-1 py-2 bg-purple-700 hover:bg-purple-600 text-white font-bold rounded-xl text-sm transition-colors"
          >
            Store
          </button>
        </div>
      </div>
    </main>
  )
}
