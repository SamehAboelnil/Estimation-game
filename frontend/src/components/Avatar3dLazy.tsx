import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { lookFor, type AvatarLook } from '../lib/avatarLook'
import type { AvatarChoice } from '../lib/avatarArt'
import { webglAvailable } from '../lib/webgl'
import { useAvatar3dHealth } from '../lib/avatar3dHealth'
import { useSettingsStore } from '../store/settingsStore'
import { useReduceMotion } from '../hooks/useReduceMotion'
import type { Action } from './avatar3d/Character'

/*
 * The only door to the 3D avatars. Everything under ./avatar3d (three.js) is reached through React.lazy, so the
 * 2D path never downloads it (AD63c). A load error or a crash falls back to 2D for the whole session.
 */
const Stage = lazy(() => import('./avatar3d').then((m) => ({ default: m.SeatStage })))
const Bust = lazy(() => import('./avatar3d').then((m) => ({ default: m.SeatBust })))
const Scene = lazy(() => import('./avatar3d').then((m) => ({ default: m.AvatarScene })))

/** True when avatars should be drawn in 3D: the setting allows it, WebGL exists, and nothing has broken yet. */
export function useAvatars3d(): boolean {
  const mode = useSettingsStore((s) => s.avatars)
  const broken = useAvatar3dHealth((s) => s.broken)
  return mode !== '2d' && !broken && webglAvailable()
}

interface BoundaryProps {
  fallback: ReactNode
  children: ReactNode
}

/** Catches a failed chunk load or a render crash of the 3D code and shows the 2D fallback instead. */
class Avatar3dBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(): void {
    useAvatar3dHealth.getState().markBroken()
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** The one shared canvas of a table; each seat's SeatPicture draws into it. Renders nothing until the table root exists. */
export function SeatCanvas({ eventSource }: { eventSource: HTMLElement | null }) {
  if (eventSource === null) return null
  return (
    <Avatar3dBoundary fallback={null}>
      <Suspense fallback={null}>
        <Stage eventSource={eventSource} />
      </Suspense>
    </Avatar3dBoundary>
  )
}

/** Milliseconds between idle habits of a seat: 9 to 15 s, offset per seat so the four never move together. */
export function habitDelay(seat: number, round: number): number {
  return 9000 + ((seat * 1700 + round * 2300) % 6000)
}

interface SeatPictureProps {
  seat: number
  choice: AvatarChoice
  /** Tricks won this round; a rise makes the seat celebrate. */
  tricks?: number
  /** Round result for this seat once scored: made celebrates, missed thinks. */
  made?: boolean
  /** The 2D picture, shown while the 3D chunk loads and if it fails. */
  fallback: ReactNode
  /** Camera pulled back for the viewer's big sideways seat card (D80). */
  wide?: boolean
}

/** A human seat's picture drawn as a 3D bust inside the shared canvas (the placeholder takes the size of its frame). */
export function SeatPicture({ seat, choice, tricks, made, fallback, wide = false }: SeatPictureProps) {
  const reduce = useReduceMotion()
  const look = useMemo(() => lookFor(choice), [choice])
  const [play, setPlay] = useState<{ action: Action; runId: number }>({ action: 'idle', runId: 0 })
  const [prevTricks, setPrevTricks] = useState(tricks)
  const [prevMade, setPrevMade] = useState(made)
  const [habits, setHabits] = useState(0)

  const trigger = (action: Action) => setPlay((p) => ({ action, runId: p.runId + 1 }))
  // Reactions come only from data already in the view: a trick count that went up, or the scored round result.
  if (tricks !== prevTricks) {
    setPrevTricks(tricks)
    if (!reduce && tricks !== undefined && prevTricks !== undefined && tricks > prevTricks) trigger('celebrate')
  }
  if (made !== prevMade) {
    setPrevMade(made)
    if (!reduce && made !== undefined) trigger(made ? 'celebrate' : 'think')
  }

  useEffect(() => {
    if (reduce) return
    const t = setTimeout(() => {
      setPlay((p) => ({ action: 'think', runId: p.runId + 1 }))
      setHabits((n) => n + 1)
    }, habitDelay(seat, habits))
    return () => clearTimeout(t)
  }, [reduce, seat, habits])

  return (
    <Avatar3dBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <Bust look={look} action={reduce ? 'idle' : play.action} runId={play.runId} className="w-full h-full" wide={wide} />
      </Suspense>
    </Avatar3dBoundary>
  )
}

interface AvatarStageProps {
  look: AvatarLook
  /** Action to play whenever `runId` changes. */
  action?: Action
  runId?: number
  className?: string
  /** The 2D picture shown while loading and if 3D fails. */
  fallback: ReactNode
  /** Let the player turn the character with a finger (the locker). */
  orbit?: boolean
}

/** A full-length 3D character with its own canvas, for Home and the locker (only one of these is mounted at a time). */
export function AvatarStage({ look, action = 'wave', runId = 0, className, fallback, orbit = false }: AvatarStageProps) {
  const reduce = useReduceMotion()
  return (
    <Avatar3dBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <Scene look={look} action={reduce ? 'idle' : action} runId={runId} className={className} orbit={orbit} />
      </Suspense>
    </Avatar3dBoundary>
  )
}