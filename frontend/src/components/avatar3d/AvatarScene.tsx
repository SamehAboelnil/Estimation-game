import { Canvas } from '@react-three/fiber'
import { ContactShadows, OrbitControls } from '@react-three/drei'
import { Character, type Action } from './Character'
import type { AvatarLook } from '../../lib/avatarLook'

/** One full-body canvas for Home and the locker (never mounted together with the table's canvas). */
export function AvatarScene({ look, action, runId, className, orbit = false }: { look: AvatarLook; action: Action; runId: number; className?: string; orbit?: boolean }) {
  return (
    <div className={className} data-testid="avatar-3d-canvas">
      <Canvas shadows dpr={[1, 1.5]} camera={{ position: [0.7, 1.75, 5.9], fov: 34 }} gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}>
        <hemisphereLight args={['#fff6e0', '#0f2a1a', 0.7]} />
        <directionalLight position={[3, 5, 4]} intensity={1.6} color="#fff1d6" castShadow shadow-mapSize={[1024, 1024]} />
        <directionalLight position={[-3, 2.5, -3]} intensity={1.1} color="#E8C96A" />
        <pointLight position={[0, 1.6, 2.5]} intensity={0.5} color="#ffffff" />
        <Character look={look} action={action} runId={runId} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} receiveShadow>
          <circleGeometry args={[2.1, 64]} />
          <meshStandardMaterial color="#174a2e" roughness={0.95} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
          <ringGeometry args={[2.08, 2.16, 64]} />
          <meshStandardMaterial color="#C9A84C" metalness={0.7} roughness={0.3} />
        </mesh>
        <ContactShadows position={[0, 0.002, 0]} opacity={0.55} scale={5} blur={2.4} far={3} />
        {orbit && <OrbitControls target={[-0.2, 1.25, 0]} enablePan={false} minDistance={2.6} maxDistance={8} minPolarAngle={0.5} maxPolarAngle={1.65} />}
      </Canvas>
    </div>
  )
}