import { useReducedMotion } from 'motion/react'

/** True when animation should be skipped (the device asks for reduced motion). */
export function useReduceMotion(): boolean {
  return useReducedMotion() === true
}