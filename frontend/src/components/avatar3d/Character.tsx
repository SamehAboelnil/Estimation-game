import { useEffect, useMemo, useRef, type ComponentRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { QuadraticBezierLine } from '@react-three/drei'
import * as THREE from 'three'
import type { Accessory, AvatarLook } from '../../lib/avatarLook'

/* The 3D character of an avatar look. Everything under components/avatar3d is lazy-loaded (AD63c); nothing outside imports three. */

/** A short animation the character can play. */
export type Action = 'idle' | 'shisha' | 'cigar' | 'wave' | 'celebrate' | 'think' | 'tea'
/** Length of each action in seconds (idle never ends). */
export const ACTION_LENGTH: Record<Action, number> = { idle: 0, shisha: 5.2, cigar: 4.4, wave: 2.4, celebrate: 2.4, think: 3, tea: 3.4 }
/* ---------- Small math helpers ---------- */
type V3 = [number, number, number]
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
const seg = (t: number, a: number, b: number) => ease(clamp01((t - a) / (b - a)))
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]

const SHOULDER_R: V3 = [-0.46, 1.42, 0]
const SHOULDER_L: V3 = [0.46, 1.42, 0]
const REST_R: V3 = [-0.66, 0.7, 0.12]
const REST_L: V3 = [0.66, 0.7, 0.12]
const HOLD_R: V3 = [-0.6, 1.05, 0.48]
const HOLD_L: V3 = [0.6, 1.05, 0.48]
const MOUTH_R: V3 = [-0.3, 1.79, 0.56]
const MOUTH_L: V3 = [0.12, 1.84, 0.62]
const MOUTH_WORLD = new THREE.Vector3(0, 1.79, 0.55)
const LIMB = 0.44

/* ---------- Pose for a moment of an action ---------- */
interface Pose { r: V3; l: V3; tilt: number; nod: number; lift: number; puff: number; o: number; glow: number; inhale: boolean; exhale: boolean; rings: boolean }
function poseAt(action: Action, t: number, look: AvatarLook): Pose {
  const has = (a: Accessory) => look.accessories.includes(a)
  const restR = has('shisha') || has('cigar') ? HOLD_R : REST_R
  const restL = has('tea') || has('misbaha') ? HOLD_L : REST_L
  const p: Pose = { r: restR, l: restL, tilt: 0, nod: 0, lift: 0, puff: 0, o: 0, glow: 0, inhale: false, exhale: false, rings: false }
  if (action === 'shisha' || action === 'cigar') {
    const shisha = action === 'shisha'
    const inEnd = shisha ? 2.3 : 1.9
    const up = seg(t, 0, 0.9)
    const away = seg(t, inEnd, inEnd + 0.4)
    const back = seg(t, inEnd + 1.9, inEnd + 2.8)
    const atMouth = mix(restR, MOUTH_R, up)
    const off: V3 = [-0.5, 1.45, 0.62]
    p.r = back > 0 ? mix(off, restR, back) : mix(atMouth, off, away)
    p.inhale = t > 0.9 && t < inEnd
    p.puff = p.inhale ? seg(t, 0.9, inEnd) : Math.max(0, 1 - seg(t, inEnd, inEnd + 0.5))
    p.glow = p.inhale ? 0.4 + 0.6 * Math.abs(Math.sin(t * 9)) : 0
    p.exhale = t > inEnd + 0.25 && t < inEnd + 1.8
    p.o = p.exhale ? 1 : 0
    p.rings = shisha && t > inEnd + 1.1 && t < inEnd + 1.8
    p.tilt = p.exhale ? -0.18 : 0
    p.nod = p.inhale ? 0.05 : p.exhale ? -0.12 : 0
  } else if (action === 'wave') {
    const up = seg(t, 0, 0.4) * (1 - seg(t, 2.0, 2.4))
    const wiggle = Math.sin(t * 12) * 0.16 * up
    p.r = mix(restR, [-0.88 + wiggle, 2.05, 0.2], up)
    p.tilt = 0.12 * up
  } else if (action === 'celebrate') {
    const up = seg(t, 0, 0.35) * (1 - seg(t, 2.0, 2.4))
    p.r = mix(restR, [-0.7, 2.5, 0.15], up)
    p.l = mix(restL, [0.7, 2.5, 0.15], up)
    p.lift = Math.max(0, Math.sin(t * 6.5)) * 0.22 * up
    p.nod = -0.15 * up
  } else if (action === 'think') {
    const up = seg(t, 0, 0.5) * (1 - seg(t, 2.5, 3))
    p.r = mix(restR, [-0.08, 1.6, 0.6], up)
    p.tilt = 0.2 * up
    p.nod = -0.1 * up
  } else if (action === 'tea') {
    const up = seg(t, 0, 0.8) * (1 - seg(t, 2.4, 3.2))
    p.l = mix(restL, MOUTH_L, up)
    p.nod = -0.08 * up
  }
  return p
}

/* ---------- Smoke, rings, bubbles: small pools updated per frame ---------- */
interface Puff { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; vel: THREE.Vector3; life: number; max: number; grow: number }
function usePool(size: number, make: () => THREE.Mesh) {
  return useMemo(() => {
    const items: Puff[] = []
    for (let i = 0; i < size; i++) {
      const mesh = make()
      mesh.visible = false
      items.push({ mesh, mat: mesh.material as THREE.MeshStandardMaterial, vel: new THREE.Vector3(), life: 0, max: 1, grow: 1 })
    }
    return items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size])
}
const smokeGeo = new THREE.SphereGeometry(0.07, 10, 10)
const ringGeo = new THREE.TorusGeometry(0.09, 0.022, 8, 28)
const bubbleGeo = new THREE.SphereGeometry(0.018, 8, 8)
const smokeMat = () => new THREE.MeshStandardMaterial({ color: '#e9ece8', transparent: true, opacity: 0, depthWrite: false, roughness: 1 })

function emit(pool: Puff[], at: THREE.Vector3, vel: THREE.Vector3, max: number, grow: number, spread = 0.03) {
  const p = pool.find((x) => x.life <= 0)
  if (!p) return
  p.mesh.position.set(at.x + (Math.random() - 0.5) * spread, at.y + (Math.random() - 0.5) * spread, at.z + (Math.random() - 0.5) * spread)
  p.vel.copy(vel)
  p.life = max
  p.max = max
  p.grow = grow
  p.mesh.scale.setScalar(1)
  p.mesh.visible = true
}
function stepPool(pool: Puff[], dt: number, peak: number, drag = 0.6) {
  for (const p of pool) {
    if (p.life <= 0) continue
    p.life -= dt
    if (p.life <= 0) { p.mesh.visible = false; p.mat.opacity = 0; continue }
    const k = 1 - p.life / p.max
    p.mesh.position.addScaledVector(p.vel, dt)
    p.vel.multiplyScalar(1 - drag * dt)
    p.vel.y += 0.12 * dt
    p.mesh.scale.setScalar(1 + k * p.grow)
    p.mat.opacity = peak * Math.sin(Math.PI * Math.min(1, k * 1.15))
  }
}

/* ---------- Limb placement (2-bone IK, cylinder segments) ---------- */
const Y = new THREE.Vector3(0, 1, 0)
const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tD = new THREE.Vector3(), tP = new THREE.Vector3(), tE = new THREE.Vector3()
function placeSegment(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  tD.subVectors(b, a)
  const len = tD.length()
  mesh.position.addVectors(a, b).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(Y, tD.normalize())
  mesh.scale.set(1, len, 1)
}
function solveElbow(s: THREE.Vector3, h: THREE.Vector3, pole: THREE.Vector3, out: THREE.Vector3) {
  tD.subVectors(h, s)
  let d = tD.length()
  if (d > 2 * LIMB - 0.001) { tD.setLength(2 * LIMB - 0.001); h.copy(s).add(tD); d = 2 * LIMB - 0.001 }
  const dir = tD.clone().normalize()
  tP.copy(pole).addScaledVector(dir, -dir.dot(pole)).normalize()
  const lift = Math.sqrt(Math.max(0, LIMB * LIMB - (d / 2) * (d / 2)))
  out.copy(s).addScaledVector(dir, d / 2).addScaledVector(tP, lift)
}

/* ---------- The character ---------- */
export function Character({ look, action, runId }: { look: AvatarLook; action: Action; runId: number }) {
  const has = (a: Accessory) => look.accessories.includes(a)
  const body = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const handR = useRef<THREE.Group>(null)
  const handL = useRef<THREE.Group>(null)
  const upR = useRef<THREE.Mesh>(null), loR = useRef<THREE.Mesh>(null), elR = useRef<THREE.Mesh>(null)
  const upL = useRef<THREE.Mesh>(null), loL = useRef<THREE.Mesh>(null), elL = useRef<THREE.Mesh>(null)
  const smile = useRef<THREE.Mesh>(null), mouthO = useRef<THREE.Mesh>(null)
  const cheekL = useRef<THREE.Mesh>(null), cheekR = useRef<THREE.Mesh>(null)
  const eyes = useRef<THREE.Group>(null)
  const tipMat = useRef<THREE.MeshStandardMaterial>(null)
  const coalMat = useRef<THREE.MeshStandardMaterial>(null)
  const hose = useRef<ComponentRef<typeof QuadraticBezierLine>>(null)
  const fx = useRef<THREE.Group>(null)

  const smoke = usePool(70, () => new THREE.Mesh(smokeGeo, smokeMat()))
  const rings = usePool(6, () => new THREE.Mesh(ringGeo, smokeMat()))
  const bubbles = usePool(14, () => new THREE.Mesh(bubbleGeo, new THREE.MeshStandardMaterial({ color: '#d9f5ff', transparent: true, opacity: 0, depthWrite: false })))
  useEffect(() => {
    const g = fx.current
    if (!g) return
    ;[...smoke, ...rings, ...bubbles].forEach((p) => g.add(p.mesh))
    return () => { [...smoke, ...rings, ...bubbles].forEach((p) => g.remove(p.mesh)) }
  }, [smoke, rings, bubbles])

  const anim = useRef({ name: 'idle' as Action, start: 0, pending: false, lastEmit: 0, lastRing: 0, lastWisp: 0, blinkAt: 2 })
  useEffect(() => { anim.current.name = action; anim.current.pending = true }, [action, runId])

  const sR = useMemo(() => new THREE.Vector3(...SHOULDER_R), [])
  const sL = useMemo(() => new THREE.Vector3(...SHOULDER_L), [])
  const poleR = useMemo(() => new THREE.Vector3(-1, -0.7, -0.5).normalize(), [])
  const poleL = useMemo(() => new THREE.Vector3(1, -0.7, -0.5).normalize(), [])
  const hR = useMemo(() => new THREE.Vector3(), [])
  const hL = useMemo(() => new THREE.Vector3(), [])
  const curR = useMemo(() => new THREE.Vector3(...REST_R), [])
  const curL = useMemo(() => new THREE.Vector3(...REST_L), [])
  const mouthPos = useMemo(() => new THREE.Vector3(), [])
  const tmp = useMemo(() => new THREE.Vector3(), [])

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const now = state.clock.elapsedTime
    const a = anim.current
    if (a.pending) { a.start = now; a.pending = false }
    let t = now - a.start
    let name = a.name
    if (name !== 'idle' && t > ACTION_LENGTH[name]) { name = 'idle'; t = 0 }
    const p = poseAt(name, t, look)

    // breathing + jump
    const breath = Math.sin(now * 1.8) * 0.015
    if (body.current) body.current.position.y = p.lift + breath
    if (head.current) {
      head.current.rotation.z = THREE.MathUtils.lerp(head.current.rotation.z, p.tilt, 0.12)
      head.current.rotation.x = THREE.MathUtils.lerp(head.current.rotation.x, p.nod, 0.12)
      head.current.rotation.y = Math.sin(now * 0.6) * 0.06
      const s = 1 + p.puff * 0.035
      head.current.scale.set(s, 1, 1)
    }
    // blink
    if (eyes.current) {
      if (now > a.blinkAt) a.blinkAt = now + 2.5 + Math.random() * 2.5
      const closing = a.blinkAt - now < 0.12
      eyes.current.scale.y = THREE.MathUtils.lerp(eyes.current.scale.y, closing ? 0.1 : 1, 0.5)
    }
    // face
    if (smile.current) smile.current.visible = p.o < 0.5
    if (mouthO.current) mouthO.current.visible = p.o >= 0.5
    const cheek = 1 + p.puff * 0.9
    cheekL.current?.scale.set(cheek, 0.6 * cheek, 0.35 * cheek)
    cheekR.current?.scale.set(cheek, 0.6 * cheek, 0.35 * cheek)
    if (tipMat.current) tipMat.current.emissiveIntensity = 0.8 + (name === 'cigar' ? p.glow * 4 : 0)
    if (coalMat.current) coalMat.current.emissiveIntensity = 1 + (name === 'shisha' ? p.glow * 3 : 0) + Math.sin(now * 3) * 0.2

    // hands (smoothed), arms by IK
    curR.lerp(tmp.set(...p.r), 0.2)
    curL.lerp(tmp.set(...p.l), 0.2)
    hR.copy(curR); hL.copy(curL)
    hR.y -= p.lift * 0; hL.y -= p.lift * 0
    tE.set(0, 0, 0)
    solveElbow(sR, hR, poleR, tE)
    if (upR.current && loR.current && elR.current) { placeSegment(upR.current, sR, tE); placeSegment(loR.current, tE, hR); elR.current.position.copy(tE) }
    handR.current?.position.copy(hR)
    solveElbow(sL, hL, poleL, tE)
    if (upL.current && loL.current && elL.current) { placeSegment(upL.current, sL, tE); placeSegment(loL.current, tE, hL); elL.current.position.copy(tE) }
    handL.current?.position.copy(hL)

    // shisha hose follows the hand
    if (hose.current && handR.current) {
      tA.set(-1.02, 0.5 - p.lift, 0.55)
      tB.copy(hR).add(tmp.set(-0.13, -0.02, 0))
      const mid = tmp.set((tA.x + tB.x) / 2 - 0.1, Math.min(tA.y, tB.y) - 0.35, (tA.z + tB.z) / 2 + 0.25)
      hose.current.setPoints(tA, tB, mid)
    }

    // smoke out of the mouth
    mouthPos.copy(MOUTH_WORLD)
    mouthPos.y += p.lift + breath
    if (p.exhale && now - a.lastEmit > 0.035) {
      a.lastEmit = now
      emit(smoke, mouthPos, tmp.set(0.08 + (Math.random() - 0.5) * 0.15, 0.25 + Math.random() * 0.15, 0.75 + Math.random() * 0.3), 2.4, 5)
    }
    if (p.rings && now - a.lastRing > 0.32) {
      a.lastRing = now
      const r = rings.find((x) => x.life <= 0)
      if (r) r.mesh.lookAt(state.camera.position)
      emit(rings, mouthPos, tmp.set(0.02, 0.18, 0.55), 2.6, 3, 0)
    }
    // idle wisps from the coal, bubbles while inhaling, smoke from the cigar tip
    if (has('shisha') && now - a.lastWisp > 0.45) {
      a.lastWisp = now
      emit(smoke, tmp.set(-1.1, 1.18, 0.35), new THREE.Vector3(0.02, 0.35, 0.02), 2, 2.2, 0.05)
    }
    if (has('shisha') && name === 'shisha' && p.inhale && Math.random() < 0.5) {
      emit(bubbles, tmp.set(-1.1 + (Math.random() - 0.5) * 0.18, 0.12, 0.35 + (Math.random() - 0.5) * 0.18), new THREE.Vector3(0, 0.55, 0), 0.45, 0.2, 0)
    }
    if (has('cigar') && handR.current && Math.random() < 0.08) {
      handR.current.localToWorld(tA.set(-0.2, 0, 0))
      emit(smoke, tA, new THREE.Vector3(0, 0.3, 0.02), 1.6, 1.6, 0.01)
    }
    stepPool(smoke, dt, 0.55)
    stepPool(rings, dt, 0.75, 0.9)
    for (const b of bubbles) {
      if (b.life <= 0) continue
      b.life -= dt
      b.mesh.position.addScaledVector(b.vel, dt)
      b.mat.opacity = b.life > 0 ? 0.8 : 0
      if (b.life <= 0) b.mesh.visible = false
    }
  })

  const skin = look.skin
  const outfit = look.outfit
  const hair = look.hair
  const showHair = look.headwear === 'none' || look.headwear === 'cap'

  return (
    <group>
      <group ref={body}>
        {/* legs */}
        {[-0.2, 0.2].map((x) => (
          <group key={x}>
            <mesh position={[x, 0.3, 0]} castShadow><cylinderGeometry args={[0.13, 0.12, 0.5, 16]} /><meshStandardMaterial color="#2b2f36" roughness={0.7} /></mesh>
            <mesh position={[x, 0.07, 0.07]} scale={[1, 0.6, 1.4]} castShadow><sphereGeometry args={[0.13, 16, 12]} /><meshStandardMaterial color="#1b1d21" roughness={0.5} /></mesh>
          </group>
        ))}
        {/* torso */}
        <mesh position={[0, 0.98, 0]} castShadow><capsuleGeometry args={[0.44, 0.42, 8, 24]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh position={[0, 1.5, 0]}><cylinderGeometry args={[0.13, 0.15, 0.18, 16]} /><meshStandardMaterial color={skin} roughness={0.6} /></mesh>
        {has('chain') && (
          <group position={[0, 1.42, 0.08]} rotation={[1.25, 0, 0]}>
            <mesh><torusGeometry args={[0.26, 0.022, 10, 40]} /><meshStandardMaterial color="#E8C96A" metalness={0.9} roughness={0.25} /></mesh>
            <mesh position={[0, 0.26, -0.02]} rotation={[-1.25, 0, 0]}><octahedronGeometry args={[0.055]} /><meshStandardMaterial color="#E8C96A" metalness={0.9} roughness={0.2} /></mesh>
          </group>
        )}

        {/* arms */}
        <mesh ref={upR} castShadow><cylinderGeometry args={[0.1, 0.095, 1, 14]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh ref={loR} castShadow><cylinderGeometry args={[0.095, 0.085, 1, 14]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh ref={elR}><sphereGeometry args={[0.1, 14, 12]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh ref={upL} castShadow><cylinderGeometry args={[0.1, 0.095, 1, 14]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh ref={loL} castShadow><cylinderGeometry args={[0.095, 0.085, 1, 14]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh ref={elL}><sphereGeometry args={[0.1, 14, 12]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh position={SHOULDER_R}><sphereGeometry args={[0.13, 14, 12]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>
        <mesh position={SHOULDER_L}><sphereGeometry args={[0.13, 14, 12]} /><meshStandardMaterial color={outfit} roughness={0.75} /></mesh>

        {/* right hand (+ cigar or shisha mouthpiece) */}
        <group ref={handR}>
          <mesh castShadow><sphereGeometry args={[0.12, 16, 14]} /><meshStandardMaterial color={skin} roughness={0.6} /></mesh>
          {has('cigar') && (
            <group rotation={[0, 0, 0.12]}>
              <mesh rotation={[0, 0, Math.PI / 2]} position={[-0.02, 0.03, 0.08]}><cylinderGeometry args={[0.03, 0.033, 0.34, 12]} /><meshStandardMaterial color="#5a3a22" roughness={0.8} /></mesh>
              <mesh rotation={[0, 0, Math.PI / 2]} position={[0.08, 0.03, 0.08]}><cylinderGeometry args={[0.034, 0.034, 0.04, 12]} /><meshStandardMaterial color="#C9A84C" metalness={0.6} roughness={0.3} /></mesh>
              <mesh position={[-0.195, 0.03, 0.08]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.032, 0.032, 0.015, 12]} /><meshStandardMaterial ref={tipMat} color="#ff7a3a" emissive="#ff4a10" emissiveIntensity={0.8} /></mesh>
            </group>
          )}
          {has('shisha') && (
            <mesh rotation={[0, 0, Math.PI / 2]} position={[0.05, 0.02, 0.06]}><cylinderGeometry args={[0.022, 0.03, 0.28, 12]} /><meshStandardMaterial color="#E8C96A" metalness={0.85} roughness={0.25} /></mesh>
          )}
        </group>
        {/* left hand (+ tea glass or misbaha) */}
        <group ref={handL}>
          <mesh castShadow><sphereGeometry args={[0.12, 16, 14]} /><meshStandardMaterial color={skin} roughness={0.6} /></mesh>
          {has('tea') && (
            <group position={[-0.04, 0.12, 0.06]}>
              <mesh><cylinderGeometry args={[0.065, 0.05, 0.17, 18, 1, true]} /><meshPhysicalMaterial color="#ffffff" transparent opacity={0.35} roughness={0.05} side={THREE.DoubleSide} /></mesh>
              <mesh position={[0, -0.015, 0]}><cylinderGeometry args={[0.058, 0.047, 0.12, 18]} /><meshStandardMaterial color="#b4451c" transparent opacity={0.85} roughness={0.2} /></mesh>
            </group>
          )}
          {has('misbaha') && (
            <group position={[0, -0.2, 0.05]}>
              {Array.from({ length: 18 }, (_, i) => {
                const ang = (i / 18) * Math.PI * 2
                return <mesh key={i} position={[Math.sin(ang) * 0.1, Math.cos(ang) * 0.13, 0]}><sphereGeometry args={[0.022, 10, 8]} /><meshStandardMaterial color="#7a1d14" roughness={0.3} /></mesh>
              })}
              <mesh position={[0, -0.18, 0]}><coneGeometry args={[0.025, 0.09, 10]} /><meshStandardMaterial color="#E8C96A" /></mesh>
            </group>
          )}
        </group>

        {/* head */}
        <group ref={head} position={[0, 2.0, 0]}>
          <mesh castShadow><sphereGeometry args={[0.5, 32, 28]} /><meshStandardMaterial color={skin} roughness={0.55} /></mesh>
          {[-1, 1].map((s) => <mesh key={`ear${s}`} position={[0.49 * s, -0.02, 0]} scale={[0.6, 1, 1]}><sphereGeometry args={[0.1, 14, 12]} /><meshStandardMaterial color={skin} roughness={0.6} /></mesh>)}
          <mesh position={[0, -0.02, 0.5]}><sphereGeometry args={[0.065, 14, 12]} /><meshStandardMaterial color={skin} roughness={0.5} /></mesh>
          <group ref={eyes}>
            {[-1, 1].map((s) => (
              <group key={`eye${s}`} position={[0.17 * s, 0.09, 0.42]}>
                <mesh><sphereGeometry args={[0.085, 18, 16]} /><meshStandardMaterial color="#ffffff" roughness={0.3} /></mesh>
                <mesh position={[0, 0, 0.065]}><sphereGeometry args={[0.042, 14, 12]} /><meshStandardMaterial color="#1a1410" roughness={0.2} /></mesh>
                <mesh position={[0.015, 0.018, 0.1]}><sphereGeometry args={[0.012, 8, 8]} /><meshBasicMaterial color="#ffffff" /></mesh>
              </group>
            ))}
          </group>
          {[-1, 1].map((s) => <mesh key={`brow${s}`} position={[0.17 * s, 0.22, 0.45]} rotation={[0, 0, -0.12 * s]}><boxGeometry args={[0.14, 0.028, 0.03]} /><meshStandardMaterial color={hair} /></mesh>)}
          <mesh ref={cheekL} position={[0.28, -0.07, 0.37]}><sphereGeometry args={[0.07, 12, 10]} /><meshStandardMaterial color="#f08c8c" transparent opacity={0.45} /></mesh>
          <mesh ref={cheekR} position={[-0.28, -0.07, 0.37]}><sphereGeometry args={[0.07, 12, 10]} /><meshStandardMaterial color="#f08c8c" transparent opacity={0.45} /></mesh>
          <mesh ref={smile} position={[0, -0.18, 0.47]} rotation={[0, 0, Math.PI]}><torusGeometry args={[0.08, 0.018, 8, 20, Math.PI]} /><meshStandardMaterial color="#5a1f1a" /></mesh>
          <mesh ref={mouthO} position={[0, -0.2, 0.48]} scale={[1, 1, 0.5]} visible={false}><sphereGeometry args={[0.045, 12, 10]} /><meshStandardMaterial color="#3a1210" /></mesh>

          {look.facial === 'mustache' && <mesh position={[0, -0.11, 0.48]} rotation={[0, 0, Math.PI / 2]} scale={[0.7, 1, 0.7]}><capsuleGeometry args={[0.04, 0.16, 6, 12]} /><meshStandardMaterial color={hair} roughness={0.9} /></mesh>}
          {look.facial === 'beard' && (
            <>
              <mesh position={[0, -0.3, 0.12]} scale={[1.05, 0.75, 0.85]}><sphereGeometry args={[0.38, 24, 18]} /><meshStandardMaterial color={hair} roughness={0.95} /></mesh>
              <mesh position={[0, -0.11, 0.48]} rotation={[0, 0, Math.PI / 2]} scale={[0.7, 1, 0.7]}><capsuleGeometry args={[0.04, 0.16, 6, 12]} /><meshStandardMaterial color={hair} roughness={0.9} /></mesh>
            </>
          )}
          {showHair && <mesh position={[0, 0.06, -0.04]}><sphereGeometry args={[0.52, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.42]} /><meshStandardMaterial color={hair} roughness={0.9} /></mesh>}
          {look.headwear === 'cap' && (
            <>
              <mesh position={[0, 0.08, 0]}><sphereGeometry args={[0.53, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.45]} /><meshStandardMaterial color="#1f3a5f" roughness={0.7} /></mesh>
              <mesh position={[0, 0.27, 0.42]} rotation={[0.25, 0, 0]} scale={[1, 1, 0.75]}><cylinderGeometry args={[0.3, 0.3, 0.035, 24, 1, false, -Math.PI / 2, Math.PI]} /><meshStandardMaterial color="#1f3a5f" roughness={0.7} /></mesh>
            </>
          )}
          {(look.headwear === 'ghutra' || look.headwear === 'scarf') && (
            <>
              <mesh position={[0, 0.03, -0.01]}><sphereGeometry args={[0.55, 30, 22, 0, Math.PI * 2, 0, Math.PI * (look.headwear === 'scarf' ? 0.5 : 0.46)]} /><meshStandardMaterial color={look.scarfColor} roughness={0.85} side={THREE.DoubleSide} /></mesh>
              <mesh position={[0, -0.32, -0.05]}><cylinderGeometry args={[0.55, look.headwear === 'scarf' ? 0.58 : 0.72, 0.75, 30, 1, true, Math.PI * 0.18, Math.PI * 1.64]} /><meshStandardMaterial color={look.scarfColor} roughness={0.85} side={THREE.DoubleSide} /></mesh>
              {look.headwear === 'ghutra' && <mesh position={[0, 0.25, -0.02]} rotation={[Math.PI / 2 - 0.12, 0, 0]}><torusGeometry args={[0.47, 0.045, 12, 40]} /><meshStandardMaterial color="#141414" roughness={0.5} /></mesh>}
            </>
          )}
          {has('sunglasses') && (
            <group position={[0, 0.09, 0.5]}>
              {[-1, 1].map((s) => <mesh key={`lens${s}`} position={[0.17 * s, 0, 0]} scale={[1, 0.75, 0.3]}><sphereGeometry args={[0.11, 18, 14]} /><meshStandardMaterial color="#0b0b0b" metalness={0.6} roughness={0.15} /></mesh>)}
              <mesh><boxGeometry args={[0.14, 0.025, 0.02]} /><meshStandardMaterial color="#E8C96A" metalness={0.8} roughness={0.3} /></mesh>
            </group>
          )}
        </group>
      </group>

      {/* shisha on the floor beside the player */}
      {has('shisha') && (
        <group position={[-1.1, 0, 0.35]}>
          <mesh position={[0, 0.2, 0]} castShadow><sphereGeometry args={[0.22, 24, 20]} /><meshPhysicalMaterial color="#2f8f6a" transparent opacity={0.55} roughness={0.05} /></mesh>
          <mesh position={[0, 0.15, 0]}><sphereGeometry args={[0.17, 20, 16, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55]} /><meshStandardMaterial color="#9be0ff" transparent opacity={0.35} /></mesh>
          <mesh position={[0, 0.66, 0]}><cylinderGeometry args={[0.03, 0.05, 0.6, 14]} /><meshStandardMaterial color="#C9A84C" metalness={0.85} roughness={0.25} /></mesh>
          <mesh position={[0, 0.48, 0]}><sphereGeometry args={[0.07, 14, 12]} /><meshStandardMaterial color="#C9A84C" metalness={0.85} roughness={0.25} /></mesh>
          <mesh position={[0, 0.98, 0]}><cylinderGeometry args={[0.17, 0.17, 0.02, 24]} /><meshStandardMaterial color="#C9A84C" metalness={0.85} roughness={0.25} /></mesh>
          <mesh position={[0, 1.06, 0]}><cylinderGeometry args={[0.09, 0.05, 0.12, 18]} /><meshStandardMaterial color="#8a3b22" roughness={0.7} /></mesh>
          {[-0.035, 0.035].map((x) => <mesh key={x} position={[x, 1.14, 0]}><boxGeometry args={[0.05, 0.03, 0.05]} /><meshStandardMaterial ref={x < 0 ? coalMat : undefined} color="#3a1a10" emissive="#ff5a1f" emissiveIntensity={1} /></mesh>)}
          <mesh position={[0.1, 0.5, 0.2]} rotation={[0.6, 0, -0.5]}><cylinderGeometry args={[0.018, 0.018, 0.2, 10]} /><meshStandardMaterial color="#C9A84C" metalness={0.85} roughness={0.25} /></mesh>
        </group>
      )}
      {has('shisha') && <QuadraticBezierLine ref={hose} start={[-1.02, 0.5, 0.55]} end={[-0.6, 1, 0.5]} color="#3a2a1e" lineWidth={7} />}

      <group ref={fx} />
    </group>
  )
}
