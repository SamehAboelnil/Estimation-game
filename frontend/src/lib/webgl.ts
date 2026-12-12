let cached: boolean | null = null

/** True when this device can make a WebGL context. Checked once; test environments have no canvas, so it is false there. */
export function webglAvailable(): boolean {
  if (cached !== null) return cached
  try {
    const canvas = document.createElement('canvas')
    cached = canvas.getContext('webgl2') !== null || canvas.getContext('webgl') !== null
  } catch {
    cached = false
  }
  return cached
}

/** Forgets the cached answer (tests only). */
export function resetWebglCheck(): void {
  cached = null
}