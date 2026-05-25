import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useUserStore } from '../store/userStore'

// ── Avatar ─────────────────────────────────────────────────────────────────

const AVATAR_COLORS = [
  '#e74c3c', '#e67e22', '#f1c40f', '#2ecc71',
  '#1abc9c', '#3498db', '#9b59b6', '#e91e63',
]

function Avatar({
  config,
  username,
  size = 64,
}: {
  config: Record<string, unknown>
  username: string
  size?: number
}) {
  const color = (config.color as string) ?? '#3498db'
  const initials = username.slice(0, 2).toUpperCase()
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: color,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size * 0.36,
        fontWeight: 'bold',
        color: '#fff',
        flexShrink: 0,
      }}
    >
      {initials}
    </div>
  )
}

// ── XP progress bar ────────────────────────────────────────────────────────

function XpBar({ xp, level }: { xp: number; level: number }) {
  const xpForLevel = (level - 1) * 1000
  const xpForNext = level * 1000
  const progress = ((xp - xpForLevel) / 1000) * 100
  return (
    <div className="w-full">
      <div className="flex justify-between text-xs text-gray-400 mb-1">
        <span>Level {level}</span>
        <span>{xp - xpForLevel} / 1000 XP</span>
      </div>
      <div className="w-full h-2 bg-gray-700 rounded-full overflow-hidden">
        <div
          className="h-full bg-yellow-400 rounded-full transition-all duration-500"
          style={{ width: `${Math.min(progress, 100)}%` }}
        />
      </div>
      <p className="text-xs text-gray-500 mt-1 text-right">
        {xpForNext - xp} XP to level {level + 1}
      </p>
    </div>
  )
}

// ── Avatar editor ──────────────────────────────────────────────────────────

function AvatarEditor({
  config,
  username,
  onSave,
}: {
  config: Record<string, unknown>
  username: string
  onSave: (next: Record<string, unknown>) => void
}) {
  const [selected, setSelected] = useState((config.color as string) ?? AVATAR_COLORS[2])

  return (
    <div>
      <p className="text-gray-400 text-xs mb-2">Avatar colour</p>
      <div className="flex gap-2 flex-wrap">
        {AVATAR_COLORS.map((c) => (
          <button
            key={c}
            onClick={() => {
              setSelected(c)
              onSave({ ...config, color: c })
            }}
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: c,
              border: selected === c ? '3px solid #fff' : '2px solid transparent',
              cursor: 'pointer',
            }}
          />
        ))}
      </div>
      <div className="mt-3">
        <Avatar config={{ ...config, color: selected }} username={username} size={56} />
      </div>
    </div>
  )
}

// ── Profile page ───────────────────────────────────────────────────────────

export default function Profile() {
  const navigate = useNavigate()
  const user = useUserStore((s) => s.user)
  const accessToken = useUserStore((s) => s.accessToken)
  const logout = useUserStore((s) => s.logout)
  const refreshProfile = useUserStore((s) => s.refreshProfile)

  const [editingName, setEditingName] = useState(false)
  const [newUsername, setNewUsername] = useState(user?.username ?? '')
  const [nameError, setNameError] = useState('')
  const [saving, setSaving] = useState(false)

  if (!user || !accessToken) {
    return (
      <div className="min-h-screen bg-gray-950 flex flex-col items-center justify-center p-4 gap-4">
        <p className="text-gray-300">Sign in to see your profile.</p>
        <button
          onClick={() => navigate('/lobby')}
          className="bg-green-600 hover:bg-green-500 text-white font-bold px-6 py-2 rounded-xl"
        >
          Sign In
        </button>
      </div>
    )
  }

  async function saveName() {
    if (!accessToken || !user) return
    setNameError('')
    setSaving(true)
    try {
      await api.users.update(user.id, { username: newUsername }, accessToken)
      await refreshProfile()
      setEditingName(false)
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  async function saveAvatar(config: Record<string, unknown>) {
    if (!accessToken || !user) return
    try {
      await api.users.update(user.id, { avatar_config: config }, accessToken)
      await refreshProfile()
    } catch { /* ignore */ }
  }

  function handleLogout() {
    logout()
    navigate('/')
  }

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col items-center p-4 pt-8 gap-6">
      {/* Back */}
      <div className="w-full max-w-sm flex justify-between items-center">
        <button onClick={() => navigate('/')} className="text-gray-400 text-sm hover:text-white">
          ← Back
        </button>
        <button onClick={handleLogout} className="text-red-400 text-sm hover:text-red-300">
          Sign out
        </button>
      </div>

      {/* Card */}
      <div className="w-full max-w-sm bg-gray-900 rounded-2xl p-6 flex flex-col gap-5">
        {/* Avatar + username */}
        <div className="flex items-center gap-4">
          <Avatar config={user.avatar_config} username={user.username} size={72} />
          <div className="flex-1 min-w-0">
            {editingName ? (
              <div className="flex gap-2">
                <input
                  className="flex-1 bg-gray-800 text-white text-sm rounded px-2 py-1 min-w-0"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  maxLength={20}
                  autoFocus
                />
                <button
                  onClick={saveName}
                  disabled={saving || !newUsername.trim()}
                  className="bg-green-600 text-white text-xs font-bold px-2 py-1 rounded disabled:opacity-50"
                >
                  {saving ? '…' : 'Save'}
                </button>
                <button
                  onClick={() => setEditingName(false)}
                  className="bg-gray-700 text-white text-xs px-2 py-1 rounded"
                >
                  ✕
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-white font-bold text-lg truncate">{user.username}</span>
                <button
                  onClick={() => { setNewUsername(user.username); setEditingName(true) }}
                  className="text-gray-500 text-xs hover:text-gray-300"
                >
                  Edit
                </button>
              </div>
            )}
            {nameError && <p className="text-red-400 text-xs mt-1">{nameError}</p>}
            <p className="text-yellow-400 text-sm font-bold mt-0.5">
              {user.coins.toLocaleString()} coins
            </p>
          </div>
        </div>

        {/* XP bar */}
        <XpBar xp={user.xp} level={user.level} />

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3 text-center">
          {[
            { label: 'Level', value: user.level },
            { label: 'Total XP', value: user.xp.toLocaleString() },
            { label: 'Coins', value: user.coins.toLocaleString() },
          ].map(({ label, value }) => (
            <div key={label} className="bg-gray-800 rounded-xl py-3">
              <p className="text-white font-bold text-lg">{value}</p>
              <p className="text-gray-400 text-xs">{label}</p>
            </div>
          ))}
        </div>

        {/* Avatar editor */}
        <div className="bg-gray-800 rounded-xl p-4">
          <AvatarEditor
            config={user.avatar_config}
            username={user.username}
            onSave={saveAvatar}
          />
        </div>
      </div>

      {/* Leaderboard link */}
      <button
        onClick={() => navigate('/leaderboard')}
        className="text-green-400 text-sm hover:text-green-300 underline"
      >
        View Leaderboard
      </button>
    </div>
  )
}
