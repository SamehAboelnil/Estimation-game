import { Canvas } from '@react-three/fiber'
import { PerspectiveCamera, View } from '@react-three/drei'
import { Character, type Action } from './Character'
import type { AvatarLook } from '../../lib/avatarLook'

/**
 * ONE WebGL canvas for the whole table; each human seat is a <View> scissored into it. Several canvases would cost
 * a GPU context each and drain phones (AD63d).
 *
 * Stacking: z-index 5 — above the felt pattern, below the seats (z-10). Each seat frame has overflow:hidden and
 * rounded corners; the View track is transparent, so the bust shows through the rounded hole. Putting the canvas
 * above the seats drew a sharp square that ignored the frame's radius.
 *
 * dpr is locked to 1: drei's View scissor uses CSS-pixel getBoundingClientRect against the drawing buffer, so a
 * devicePixelRatio above 1 drew the bust into the wrong place (empty seat hole).
 */
export function SeatStage({ eventSource }: { eventSource: HTMLElement }) {
  return (
    <Canvas
      eventSource={eventSource}
      className="!pointer-events-none"
      style={{ position: 'absolute', inset: 0, zIndex: 5, pointerEvents: 'none' }}
      dpr={1}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
    >
      <View.Port />
    </Canvas>
  )
}

/** Camera of a normal seat: close on the head. */
const BUST_CAMERA = { position: [0, 1.62, 2.15], look: 1.55 } as const
/** Camera of the viewer's big sideways seat card (D80): pulled back so head, shoulders and the hands show. */
const WIDE_CAMERA = { position: [0, 1.5, 3.6], look: 1.3 } as const

/** Aims the seat camera at the character's head so a short frame shows a bust, not the feet. wide pulls it back. */
function BustCamera({ wide }: { wide: boolean }) {
  const cam = wide ? WIDE_CAMERA : BUST_CAMERA
  return <PerspectiveCamera makeDefault position={[...cam.position]} fov={30} onUpdate={(c) => c.lookAt(0, cam.look, 0)} />
}

/** One seat's head-and-shoulders bust. `action` plays whenever `runId` changes; the placeholder div takes the className. */
export function SeatBust({ look, action, runId, className, wide = false }: { look: AvatarLook; action: Action; runId: number; className?: string; wide?: boolean }) {
  return (
    // Transparent track: the canvas under the seats paints the bust; scene background fills the hole.
    <View className={className} style={{ background: 'transparent' }}>
      <color attach="background" args={['#142616']} />
      <BustCamera wide={wide} />
      <hemisphereLight args={['#fff6e0', '#0f2a1a', 0.8]} />
      <directionalLight position={[2, 4, 4]} intensity={1.5} color="#fff1d6" />
      <directionalLight position={[-3, 2, -2]} intensity={1} color="#E8C96A" />
      <Character look={look} action={action} runId={runId} />
    </View>
  )
}