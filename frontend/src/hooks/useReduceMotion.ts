import { useReducedMotion } from 'motion/react'
import { useSettingsStore } from '../store/settingsStore'

/** True when animation should be skipped: the device asks for reduced motion, or the player turned it on in settings. */
export function useReduceMotion(): boolean {
  const device = useReducedMotion() === true
  const chosen = useSettingsStore((s) => s.reduceMotion)
  return device || chosen
}