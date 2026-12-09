import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import SplashScreen from './components/screens/SplashScreen'
import { HomeScreen } from './components/screens/HomeScreen'
import { GameSetup } from './components/screens/GameSetup'
import JoinByCodeScreen from './components/screens/JoinByCodeScreen'
import { GameRouter } from './components/GameRouter'
import { AuthScreen } from './components/screens/AuthScreen'
import { ForgotPasswordScreen } from './components/screens/ForgotPasswordScreen'
import { OAuthCallback } from './components/screens/OAuthCallback'
import { ProfileScreen } from './components/screens/ProfileScreen'
import Leaderboard from './pages/Leaderboard'
import Store from './pages/Store'
import CreateGameScreen from './components/screens/CreateGameScreen'
import WaitingRoomScreen from './components/rooms/WaitingRoomScreen'
import SearchingScreen from './components/rooms/SearchingScreen'
import NoRoomsScreen from './components/rooms/NoRoomsScreen'
import { useRoomStore, useRoomPhase } from './store/roomStore'
import { useAuthStore } from './store/authStore'
import { AvatarShowcase } from './components/AvatarShowcase'
import { RulesScreen } from './components/screens/RulesScreen'
import { useTableStore } from './store/tableStore'
import { startOfflineGame } from './lib/offline'

// ── Protected route ───────────────────────────────────────────────────────────
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const isLoading = useAuthStore((s) => s.isLoading)
  const location = useLocation()

  if (isLoading) {
    return (
      <div className="min-h-screen bg-blue-950 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-blue-400 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/auth" state={{ returnUrl: location.pathname }} replace />
  }

  return <>{children}</>
}

// ── Offline game: no account, never recorded (D30) ───────────────────────────
function OfflineGame() {
  const navigate = useNavigate()
  const username = useAuthStore((s) => s.user?.username) ?? 'You'

  useEffect(() => {
    startOfflineGame(username)
    return () => useTableStore.getState().disconnect()
    // Start once per visit; a later username change must not restart the game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="w-full h-screen relative">
      <GameRouter />
      <button
        data-testid="offline-leave"
        onClick={() => { useTableStore.getState().leave(); navigate('/') }}
        className="absolute left-3 top-[64px] z-30 px-3 py-1 rounded-lg text-xs"
        style={{ background: 'rgba(26,26,26,0.85)', border: '1px solid #444', color: '#a1a1aa', cursor: 'pointer' }}
      >
        Leave
      </button>
    </div>
  )
}

// ── Entry flow: Splash → Home → Create/Join → Waiting → Game ─────────────────
function Entry() {
  const navigate  = useNavigate()
  const user      = useAuthStore((s) => s.user)
  const [screen, setScreen] = useState<'splash' | 'home'>(user ? 'home' : 'splash')
  const roomPhase = useRoomPhase()
  const roomReset = useRoomStore((s) => s.reset)

  useEffect(() => {
    // Navigate to game as soon as a room is joined — GameTable handles
    // inviteFriends → dashCall → bidding → playing phases itself.
    if (
      roomPhase === 'waiting'  ||
      roomPhase === 'starting' ||
      roomPhase === 'in_game'
    ) {
      navigate('/game')
    }
  }, [roomPhase, navigate])

  if (screen === 'splash') {
    return <SplashScreen onDone={() => {
      if (!user) {
        navigate('/auth', { replace: true })
      } else {
        setScreen('home')
      }
    }} />
  }

  // Not logged in — redirect to auth, then back to home after login
  if (!user) {
    return <Navigate to="/auth" state={{ returnUrl: '/' }} replace />
  }

  // Create game screen
  if (roomPhase === 'create_game') {
    return (
      <CreateGameScreen
        onBack={roomReset}
      />
    )
  }

  // Still searching for a room
  if (roomPhase === 'searching') {
    return <SearchingScreen />
  }

  // No rooms found after timeout
  if (roomPhase === 'noRooms') {
    return <NoRoomsScreen />
  }

  // Error state — WaitingRoomScreen shows the retry/error state
  if (roomPhase === 'error') {
    return <WaitingRoomScreen />
  }

  return <HomeScreen />
}

export default function App() {
  const loadFromStorage = useAuthStore((s) => s.loadFromStorage)

  useEffect(() => {
    loadFromStorage()
  }, [loadFromStorage])

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/"        element={<Entry />} />
        <Route path="/auth"    element={<AuthScreen />} />
        <Route path="/auth/forgot-password" element={<ForgotPasswordScreen onBack={() => window.history.back()} onSubmit={async () => {}} />} />
        <Route path="/auth/callback" element={<OAuthCallback />} />
        <Route path="/profile" element={<ProtectedRoute><ProfileScreen /></ProtectedRoute>} />
        <Route path="/setup"   element={<ProtectedRoute><GameSetup /></ProtectedRoute>} />
        <Route path="/join/:roomId" element={<ProtectedRoute><JoinByCodeScreen /></ProtectedRoute>} />
        <Route path="/game"    element={<ProtectedRoute><GameRouter /></ProtectedRoute>} />
        <Route path="/offline" element={<OfflineGame />} />
        <Route path="/rules"   element={<RulesScreen />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/store"   element={<Store />} />
        {import.meta.env.DEV && (
          <Route path="/dev/avatars" element={<AvatarShowcase />} />
        )}
      </Routes>
    </BrowserRouter>
  )
}
