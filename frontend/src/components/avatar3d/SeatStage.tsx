import { Canvas } from '@react-three/fiber'
import { PerspectiveCamera, View } from '@react-three/drei'
import { Character, type Action } from './Character'
import type { AvatarLook } from '../../lib/avatarLook'

/**
 * ONE WebGL canvas for the whole table; each human seat is a <View> scissored into it. Several canvases would cost
 * a GPU context each and drain phones (AD63d). The canvas never takes pointer events; events go to the table root.
 */
export function SeatStage({ eventSource }: { eventSource: HTMLElement }) {
  return (
    <Canvas
      eventSource={eventSource}
      className="!pointer-events-none"
      style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}
      dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
    >
      <View.Port />
    </Canvas>
  )
}

/** One seat's head-and-shoulders bust. `action` plays whenever `runId` changes; the placeholder div takes the className. */
export function SeatBust({ look, action, runId, className }: { look: AvatarLook; action: Action; runId: number; className?: string }) {
  return (
    <View className={className}>
      <PerspectiveCamera makeDefault position={[0, 1.9, 3.05]} fov={30} />
      <hemisphereLight args={['#fff6e0', '#0f2a1a', 0.8]} />
      <directionalLight position={[2, 4, 4]} intensity={1.5} color="#fff1d6" />
      <directionalLight position={[-3, 2, -2]} intensity={1} color="#E8C96A" />
      <Character look={look} action={action} runId={runId} />
    </View>
  )
}