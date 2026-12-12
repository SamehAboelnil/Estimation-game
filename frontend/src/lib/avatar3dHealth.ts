import { create } from 'zustand'

interface Health {
  /** The 3D chunk failed to load or crashed; every avatar falls back to 2D for the rest of the session. */
  broken: boolean
  markBroken: () => void
  /** Tests only. */
  reset: () => void
}

/** Shared flag so one failure switches all seats to 2D at once. */
export const useAvatar3dHealth = create<Health>((set) => ({
  broken: false,
  markBroken: () => set({ broken: true }),
  reset: () => set({ broken: false }),
}))