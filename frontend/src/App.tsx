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
import Lobby from './pages/Lobby'
import Leaderboard from './pages/Leaderboard'
import Store from './pages/Store'
import CreateGameScreen from './components/screens/CreateGameScreen'
import WaitingRoomScreen from './components/rooms/WaitingRoomScreen'
import SearchingScreen from './components/screens/SearchingScreen'
import NoRoomsScreen from './components/screens/NoRoomsScreen'
import { useRoomStore } from './store/roomStore'
import { useAuthStore } from './store/authStore'
import { AvatarShowcase } from './components/AvatarShowcase'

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

// ── Entry flow: Splash → Home → Create/Join → Waiting → Game ─────────────────
function Entry() {
  const navigate  = useNavigate()
  const user      = useAuthStore((s) => s.user)
  const [screen, setScreen] = useState<'splash' | 'home'>(user ? 'home' : 'splash')
  const roomPhase = useRoomStore((s) => s.phase)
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
        <Route path="/lobby"   element={<Lobby />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/store"   element={<Store />} />
        {import.meta.env.DEV && (
          <Route path="/dev/avatars" element={<AvatarShowcase />} />
        )}
      </Routes>
    </BrowserRouter>
  )
}
