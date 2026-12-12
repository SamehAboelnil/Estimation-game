import { useSettingsStore } from '../store/settingsStore'

/** Short buzz on a phone, only when vibration is on in the settings and the device can do it. Never throws. */
export function buzz(pattern: number | number[] = 30): void {
  if (!useSettingsStore.getState().vibration) return
  try {
    navigator.vibrate?.(pattern)
  } catch {
    // A device that refuses to vibrate is fine.
  }
}