import { useEffect, useRef, useState } from 'react'
import { MotionConfig } from 'motion/react'
import { useSettingsStore } from './store/settingsStore'
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import SplashScreen from './components/screens/SplashScreen'
import { HomeScreen } from './components/screens/HomeScreen'
import { GameSetup } from './components/screens/GameSetup'
import JoinByCodeScreen from './components/screens/JoinByCodeScreen'
import { GameRouter } from './components/GameRouter'
import { SessionGate } from './components/SessionGate'
import { AuthScreen } from './components/screens/AuthScreen'
import { ForgotPasswordScreen } from './components/screens/ForgotPasswordScreen'
import { OAuthCallback } from './components/screens/OAuthCallback'
import { ProfileScreen } from './components/screens/ProfileScreen'
import Leaderboard from './pages/Leaderboard'
import Store from './pages/Store'
import CreateGameScreen from './components/screens/CreateGameScreen'
import RoomErrorScreen from './components/rooms/RoomErrorScreen'
import SearchingScreen from './components/rooms/SearchingScreen'
import NoRoomsScreen from './components/rooms/NoRoomsScreen'
import { useRoomStore, useRoomPhase } from './store/roomStore'
import { useAuthStore } from './store/authStore'
import { AvatarShowcase } from './components/AvatarShowcase'
import { RulesScreen } from './components/screens/RulesScreen'
import { SamehScreen } from './components/screens/SamehScreen'
import { useTableStore } from './store/tableStore'
import { startOfflineGame } from './lib/offline'
import { LocalTransport } from './transport/LocalTransport'
import { AvatarSheet } from './components/profile/AvatarSheet'
import { AVATAR_TEXT } from './config/avatarText'
import { defaultAvatarFor } from './lib/avatars'
import { loadGuestAvatar, saveGuestAvatar } from './lib/guestAvatar'
import type { AvatarChoice } from './lib/avatarArt'
import ClubsScreen from './components/clubs/ClubsScreen'
import ClubScreen from './components/clubs/ClubScreen'
import JoinClubScreen from './components/clubs/JoinClubScreen'
import FriendsScreen from './components/friends/FriendsScreen'
import FriendLinkScreen from './components/friends/FriendLinkScreen'
import { InviteBanner } from './components/friends/InviteBanner'
import WeeklyScreen from './components/weekly/WeeklyScreen'
import { OnlineLeave } from './components/OnlineLeave'
import { useAppResume } from './hooks/useAppResume'
import { UNWIRED_UI } from './config/features'
import LockerScreen from './components/screens/LockerScreen'

// ── Protected route ───────────────────────────────────────────────────────────
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  return (
    <SessionGate>
      <RequireUser>{children}</RequireUser>
    </SessionGate>
  )
}

/** Sends a signed-out visitor to login, remembering the full URL (query string included). */
function RequireUser({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const location = useLocation()
  if (!user) {
    return <Navigate to="/auth" state={{ returnUrl: `${location.pathname}${location.search}${location.hash}` }} replace />
  }
  return <>{children}</>
}

// ── /game: after a page refresh the table is empty, so rejoin the remembered room ──
function GameRoute() {
  const navigate = useNavigate()
  const error = useTableStore((s) => s.error)
  useEffect(() => {
    if (useTableStore.getState().transport !== null) return
    if (!useRoomStore.getState().resumeRoom()) navigate('/', { replace: true })
  }, [navigate])

  // Only the server saying the room is not ours forgets it (AD48); a socket failure never does. A lobby that
  // is gone goes Home; a started or finished game (or no snapshot) gets GameRouter's "This game has ended" (D50).
  useEffect(() => {
    const status = useTableStore.getState().room?.status
    if (error?.code === 'NOT_IN_ROOM' && (status === 'Waiting' || status === 'Starting')) {
      useRoomStore.getState().reset()
      navigate('/', { replace: true })
    }
  }, [error, navigate])

  return (
    <>
      <GameRouter />
      <OnlineLeave />
    </>
  )
}

// ── Offline game: no account, never recorded (D30) ───────────────────────────
function OfflineGame() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const username = user?.username ?? 'You'
  // An account shows its own picture; a guest the one saved on this device (opened from the button below).
  const [guestAvatar, setGuestAvatar] = useState<AvatarChoice | null>(() => (user === null ? loadGuestAvatar() : null))
  const [sheetOpen, setSheetOpen] = useState(false)

  useEffect(() => {
    startOfflineGame(username, user !== null ? (user.avatar ?? defaultAvatarFor(user.id)) : (guestAvatar ?? undefined))
    return () => useTableStore.getState().disconnect()
    // Start once per visit; a later username change must not restart the game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="w-full h-full relative">
      <GameRouter />
      <button
        data-testid="offline-leave"
        onClick={() => { useTableStore.getState().leave(); navigate('/') }}
        className="absolute left-3 top-[calc(58%+52px)] land:top-auto land:bottom-2 z-30 px-3 py-1 rounded-lg text-xs min-h-11"
        style={{ background: 'rgba(26,26,26,0.85)', border: '1px solid #444', color: '#a1a1aa', cursor: 'pointer' }}
      >
        Leave
      </button>
      {user === null && (
        <button
          data-testid="offline-avatar"
          onClick={() => setSheetOpen(true)}
          className="absolute right-3 top-[calc(58%+52px)] land:top-auto land:bottom-2 z-30 px-3 py-1 rounded-lg text-xs min-h-11"
          style={{ background: 'rgba(26,26,26,0.85)', border: '1px solid #444', color: '#a1a1aa', cursor: 'pointer' }}
        >
          {AVATAR_TEXT.edit}
        </button>
      )}
      {sheetOpen && (
        <AvatarSheet
          current={guestAvatar ?? { face: 0, color: 0 }}
          onSave={async (choice) => {
            saveGuestAvatar(choice)
            setGuestAvatar(choice)
            const t = useTableStore.getState().transport
            if (t instanceof LocalTransport) t.setAvatar(choice)
          }}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  )
}

// ── Entry flow: Splash → Home → Create/Join → Waiting → Game ─────────────────
function Entry() {
  const navigate  = useNavigate()
  const user      = useAuthStore((s) => s.user)
  const [splashDone, setSplashDone] = useState(user !== null)
  const roomPhase = useRoomPhase()
  const roomReset = useRoomStore((s) => s.reset)
  const sessionReady = useAuthStore((s) => s.sessionReady)
  const sessionUnreachable = useAuthStore((s) => s.sessionUnreachable)

  // A room that is already active when Home mounts means the player came Back here on purpose (a finished game's
  // scoreboard); only a room joined while Home is showing opens the table.
  const mountPhase = useRef(roomPhase)
  useEffect(() => {
    // Navigate to game as soon as a room is joined — GameTable handles
    // inviteFriends → dashCall → bidding → playing phases itself.
    if (mountPhase.current === roomPhase && useTableStore.getState().view?.final_result != null) return
    if (
      roomPhase === 'waiting'  ||
      roomPhase === 'starting' ||
      roomPhase === 'in_game'
    ) {
      navigate('/game')
    }
  }, [roomPhase, navigate])

  if (!splashDone) {
    return <SplashScreen onDone={() => setSplashDone(true)} />
  }

  // The splash never decides on login: wait for the stored session to be resolved first.
  if (!sessionReady || (sessionUnreachable && user === null)) {
    return <SessionGate><></></SessionGate>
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

  // A failed join says so plainly; it never pretends to be a waiting room
  if (roomPhase === 'error') {
    return <RoomErrorScreen />
  }

  return <HomeScreen />
}

export default function App() {
  useAppResume()
  const reduceMotion = useSettingsStore((s) => s.reduceMotion)
  const loadFromStorage = useAuthStore((s) => s.loadFromStorage)

  useEffect(() => {
    loadFromStorage()
  }, [loadFromStorage])

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
    <BrowserRouter>
      <InviteBanner />
      <Routes>
        <Route path="/"        element={<Entry />} />
        <Route path="/auth"    element={<SessionGate><AuthScreen /></SessionGate>} />
        <Route path="/auth/forgot-password" element={<ForgotPasswordScreen onBack={() => window.history.back()} onSubmit={async () => {}} />} />
        <Route path="/auth/callback" element={<OAuthCallback />} />
        <Route path="/profile" element={<ProtectedRoute><ProfileScreen /></ProtectedRoute>} />
        <Route path="/setup"   element={<ProtectedRoute><GameSetup /></ProtectedRoute>} />
        <Route path="/join/:roomId" element={<ProtectedRoute><JoinByCodeScreen /></ProtectedRoute>} />
        <Route path="/game"    element={<ProtectedRoute><GameRoute /></ProtectedRoute>} />
        <Route path="/clubs"   element={<ProtectedRoute><ClubsScreen /></ProtectedRoute>} />
        <Route path="/clubs/:id" element={<ProtectedRoute><ClubScreen /></ProtectedRoute>} />
        <Route path="/club/join/:code" element={<ProtectedRoute><JoinClubScreen /></ProtectedRoute>} />
        <Route path="/weekly" element={<ProtectedRoute><WeeklyScreen /></ProtectedRoute>} />
        <Route path="/friends" element={<ProtectedRoute><FriendsScreen /></ProtectedRoute>} />
        <Route path="/friend/:code" element={<ProtectedRoute><FriendLinkScreen /></ProtectedRoute>} />
        <Route path="/offline" element={<OfflineGame />} />
        <Route path="/rules"   element={<RulesScreen />} />
        <Route path="/sameh"   element={<SamehScreen />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/store"   element={<Store />} />
        {UNWIRED_UI && <Route path="/locker" element={<ProtectedRoute><LockerScreen /></ProtectedRoute>} />}
        {import.meta.env.DEV && (
          <Route path="/dev/avatars" element={<AvatarShowcase />} />
        )}
      </Routes>
    </BrowserRouter>
    </MotionConfig>
  )
}
