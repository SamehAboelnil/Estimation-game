import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import type { RoomSummary } from '../lib/api'
import { useUserStore } from '../store/userStore'
import { useGameStore } from '../store/gameStore'
import { wsClient } from '../lib/ws'

// ── Auth form ─────────────────────────────────────────────────────────────────

function AuthForm({ onSuccess }: { onSuccess: () => void }) {
  const loginWithTokens = useUserStore((s) => s.loginWithTokens)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      let data: { access_token: string; refresh_token: string }
      if (mode === 'register') {
        data = (await api.auth.register({ username, email, password })) as typeof data
      } else {
        data = (await api.auth.login({ email, password })) as typeof data
      }
      await loginWithTokens(data.access_token, data.refresh_token)
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
    }
  }

  return (
    <div className="bg-gray-900 rounded-xl p-6 w-full max-w-sm mx-auto">
      <h2 className="text-white font-bold text-lg mb-4 text-center">
        {mode === 'login' ? 'Sign In' : 'Create Account'}
      </h2>
      {error && <p className="text-red-400 text-sm mb-3">{error}</p>}
      <form onSubmit={submit} className="flex flex-col gap-3">
        {mode === 'register' && (
          <input
            className="bg-gray-800 text-white rounded px-3 py-2 text-sm"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        )}
        <input
          className="bg-gray-800 text-white rounded px-3 py-2 text-sm"
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          className="bg-gray-800 text-white rounded px-3 py-2 text-sm"
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <button
          type="submit"
          className="bg-green-600 hover:bg-green-500 text-white font-bold py-2 rounded"
        >
          {mode === 'login' ? 'Sign In' : 'Register'}
        </button>
      </form>
      <p className="text-gray-400 text-xs text-center mt-3">
        {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
        <button
          className="text-green-400 underline"
          onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
        >
          {mode === 'login' ? 'Register' : 'Sign in'}
        </button>
      </p>
    </div>
  )
}

// ── Room list ─────────────────────────────────────────────────────────────────

function RoomList({
  rooms,
  onJoin,
  onRefresh,
  loading,
}: {
  rooms: RoomSummary[]
  onJoin: (id: string) => void
  onRefresh: () => void
  loading: boolean
}) {
  return (
    <div className="w-full max-w-md mx-auto">
      <div className="flex justify-between items-center mb-3">
        <h3 className="text-white font-bold text-sm">Open Rooms</h3>
        <button
          onClick={onRefresh}
          className="text-green-400 text-xs underline disabled:opacity-50"
          disabled={loading}
        >
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {rooms.length === 0 ? (
        <p className="text-gray-500 text-sm text-center py-4">No open rooms. Create one!</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rooms.map((r) => (
            <li key={r.id} className="bg-gray-800 rounded-lg px-4 py-3 flex justify-between items-center">
              <div>
                <p className="text-white text-sm font-bold">{r.name}</p>
                <p className="text-gray-400 text-xs">{r.player_count} / 4 players</p>
              </div>
              <button
                onClick={() => onJoin(r.id)}
                disabled={r.player_count >= 4}
                className="bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-xs font-bold px-3 py-1.5 rounded"
              >
                Join
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── Create room form ──────────────────────────────────────────────────────────

function CreateRoomForm({ onCreate }: { onCreate: (id: string) => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      const room = await api.rooms.create({ is_private: false, turn_seconds: 10, username: name })
      onCreate(room.room_id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create room')
    }
  }

  return (
    <form onSubmit={submit} className="w-full max-w-md mx-auto flex gap-2 mt-4">
      <input
        className="flex-1 bg-gray-800 text-white rounded px-3 py-2 text-sm"
        placeholder="Room name…"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
      />
      <button
        type="submit"
        className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold px-4 py-2 rounded"
      >
        Create
      </button>
      {error && <p className="text-red-400 text-xs mt-1">{error}</p>}
    </form>
  )
}

// ── Waiting room ──────────────────────────────────────────────────────────────

function WaitingRoom({
  roomId,
  token,
  userId,
  onStart,
  onLeave,
}: {
  roomId: string
  token: string
  userId: string
  onStart: () => void
  onLeave: () => void
}) {
  const setOnlineMode = useGameStore((s) => s.setOnlineMode)
  const applyServerGameState = useGameStore((s) => s.applyServerGameState)

  // Start at 0 — every PlayerJoined event (including self) increments the count.
  const [playerCount, setPlayerCount] = useState(0)

  // Track player names by position as they join, and our own position.
  const pendingNames = useRef<string[]>(['', '', '', ''])
  const myPositionRef = useRef(0)

  // Keep a stable ref to onStart so the effect doesn't re-run when the
  // parent re-renders and recreates the callback.
  const onStartRef = useRef(onStart)
  useEffect(() => { onStartRef.current = onStart }, [onStart])

  useEffect(() => {
    wsClient.connect(roomId, token)

    const unsub = wsClient.subscribe((msg) => {
      if (msg.type === 'PlayerJoined') {
        const { id, username, position } = msg.payload
        pendingNames.current[position] = username
        if (id === userId) myPositionRef.current = position
        setPlayerCount((n) => n + 1)
      }
      if (msg.type === 'PlayerLeft') setPlayerCount((n) => Math.max(0, n - 1))
      if (msg.type === 'GameState') {
        setOnlineMode(myPositionRef.current, [...pendingNames.current])
        applyServerGameState(msg.payload.game_state)
        onStartRef.current()
      }
    })

    return () => {
      unsub()
      // Don't disconnect — Game.tsx takes over the connection.
    }
  // roomId, token, userId are stable; store actions are stable references.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, token, userId])

  const slots = Array.from({ length: 4 }, (_, i) => i < playerCount)

  return (
    <div className="bg-gray-900 rounded-xl p-6 w-full max-w-sm mx-auto">
      <h2 className="text-white font-bold text-lg mb-4 text-center">Waiting Room</h2>
      <p className="text-gray-400 text-xs text-center mb-4">
        Room ID: <span className="text-green-400 font-mono">{roomId.slice(0, 8)}…</span>
      </p>
      <div className="flex flex-col gap-2 mb-6">
        {slots.map((filled, i) => (
          <div
            key={i}
            className={`rounded-lg px-4 py-2 text-sm font-bold ${
              filled ? 'bg-green-700 text-white' : 'bg-gray-800 text-gray-500'
            }`}
          >
            {filled ? `Player ${i + 1}` : 'Waiting…'}
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          onClick={onLeave}
          className="flex-1 bg-gray-700 hover:bg-gray-600 text-white text-sm font-bold py-2 rounded"
        >
          Leave
        </button>
      </div>
      {playerCount < 4 && (
        <p className="text-gray-500 text-xs text-center mt-3">
          Waiting for {4 - playerCount} more player{4 - playerCount !== 1 ? 's' : ''}…
        </p>
      )}
    </div>
  )
}

// ── Lobby page ────────────────────────────────────────────────────────────────

export default function Lobby() {
  const navigate = useNavigate()
  const user = useUserStore((s) => s.user)
  const accessToken = useUserStore((s) => s.accessToken)

  const [rooms, setRooms] = useState<RoomSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null)

  async function loadRooms() {
    setLoading(true)
    try {
      const list = await api.rooms.list()
      setRooms(list)
    } catch {
      // Ignore — server might not be running in Tauri/offline mode.
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (user) loadRooms()
  }, [user])

  function enterRoom(id: string) {
    setActiveRoomId(id)
  }

  const handleGameStart = useCallback(() => {
    navigate('/game')
  }, [navigate])

  function leaveRoom() {
    wsClient.disconnect()
    setActiveRoomId(null)
    loadRooms()
  }

  // Not logged in — show auth form.
  if (!user || !accessToken) {
    return (
      <div className="min-h-screen bg-gray-950 flex flex-col items-center justify-center p-4">
        <h1 className="text-white font-bold text-2xl mb-6">Estimation — Online</h1>
        <AuthForm onSuccess={loadRooms} />
      </div>
    )
  }

  // In a waiting room.
  if (activeRoomId) {
    return (
      <div className="min-h-screen bg-gray-950 flex flex-col items-center justify-center p-4">
        <WaitingRoom
          roomId={activeRoomId}
          token={accessToken}
          userId={user.id}
          onStart={handleGameStart}
          onLeave={leaveRoom}
        />
      </div>
    )
  }

  // Room list.
  return (
    <div className="min-h-screen bg-gray-950 flex flex-col items-center p-4 pt-10">
      <h1 className="text-white font-bold text-2xl mb-6">Multiplayer Lobby</h1>
      <RoomList rooms={rooms} onJoin={enterRoom} onRefresh={loadRooms} loading={loading} />
      <CreateRoomForm onCreate={enterRoom} />
    </div>
  )
}
