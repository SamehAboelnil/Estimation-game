// Web Audio API sound system — no external files required.
// All sounds are synthesised from oscillators and noise buffers.

import { useSettingsStore } from '../store/settingsStore'

let ctx: AudioContext | null = null

function getCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext()
  return ctx
}

/** Unblocks the AudioContext: call on user gestures and after the app returns (any state but 'running' is resumed). */
export function resumeAudio(): void {
  try {
    const c = getCtx()
    if (c.state !== 'running') void c.resume().catch(() => undefined)
  } catch {
    // Silently ignore if Web Audio API is unavailable (e.g. SSR).
  }
}

export type SoundName = 'deal' | 'play' | 'trick' | 'tick' | 'avoid' | 'win' | 'fail'

/** Plays one table sound, unless the player turned sound off (device setting). */
export function playSound(name: SoundName): void {
  if (!useSettingsStore.getState().sound) return
  try {
    const c = getCtx()
    if (c.state === 'suspended') return
    switch (name) {
      case 'deal':  synthDeal(c);  break
      case 'play':  synthPlay(c);  break
      case 'trick': synthTrick(c); break
      case 'tick':  synthTick(c);  break
      case 'avoid': synthAvoid(c); break
      case 'win':   synthWin(c);   break
      case 'fail':  synthFail(c);  break
    }
  } catch {
    // Never let sound errors bubble up and break gameplay.
  }
}

// ── Individual synthesisers ──────────────────────────────────────────────────

function synthDeal(c: AudioContext) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.connect(g); g.connect(c.destination)
  o.type = 'sine'
  const t = c.currentTime
  o.frequency.setValueAtTime(880, t)
  o.frequency.exponentialRampToValueAtTime(440, t + 0.08)
  g.gain.setValueAtTime(0.18, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.1)
  o.start(t); o.stop(t + 0.1)
}

function synthPlay(c: AudioContext) {
  const bufSize = Math.floor(c.sampleRate * 0.055)
  const buf = c.createBuffer(1, bufSize, c.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1
  const src = c.createBufferSource()
  src.buffer = buf
  const g = c.createGain()
  src.connect(g); g.connect(c.destination)
  const t = c.currentTime
  g.gain.setValueAtTime(0.28, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.055)
  src.start(t)
}

function synthTrick(c: AudioContext) {
  [523, 659, 784].forEach((freq, i) => {
    const o = c.createOscillator()
    const g = c.createGain()
    o.connect(g); g.connect(c.destination)
    o.type = 'sine'
    const t = c.currentTime + i * 0.15
    o.frequency.setValueAtTime(freq, t)
    g.gain.setValueAtTime(0.2, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3)
    o.start(t); o.stop(t + 0.3)
  })
}

function synthTick(c: AudioContext) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.connect(g); g.connect(c.destination)
  o.type = 'square'
  const t = c.currentTime
  o.frequency.setValueAtTime(1100, t)
  g.gain.setValueAtTime(0.12, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.05)
  o.start(t); o.stop(t + 0.05)
}

function synthAvoid(c: AudioContext) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.connect(g); g.connect(c.destination)
  o.type = 'triangle'
  const t = c.currentTime
  o.frequency.setValueAtTime(440, t)
  g.gain.setValueAtTime(0.25, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.3)
  o.start(t); o.stop(t + 0.3)
}

function synthWin(c: AudioContext) {
  [523, 659, 784, 1047].forEach((freq, i) => {
    const o = c.createOscillator()
    const g = c.createGain()
    o.connect(g); g.connect(c.destination)
    o.type = 'sine'
    const t = c.currentTime + i * 0.18
    o.frequency.setValueAtTime(freq, t)
    g.gain.setValueAtTime(0.2, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35)
    o.start(t); o.stop(t + 0.35)
  })
}

function synthFail(c: AudioContext) {
  [523, 440, 370, 294].forEach((freq, i) => {
    const o = c.createOscillator()
    const g = c.createGain()
    o.connect(g); g.connect(c.destination)
    o.type = 'sawtooth'
    const t = c.currentTime + i * 0.18
    o.frequency.setValueAtTime(freq, t)
    g.gain.setValueAtTime(0.15, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3)
    o.start(t); o.stop(t + 0.3)
  })
}
