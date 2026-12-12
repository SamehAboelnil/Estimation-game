import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** Card size choices; the table's `cardMetrics` reads it. */
export type CardSize = 'normal' | 'large' | 'xl'
/** How avatars are drawn: 3D busts or the 2D portraits. */
export type AvatarMode = '3d' | '2d'

/** Device-local settings (AD65b). Never sent to the server; they work offline and for guests. */
export interface Settings {
  sound: boolean
  vibration: boolean
  cardSize: CardSize
  /** Mirrors control rows only; the seat order never changes (D74). */
  leftHanded: boolean
  reduceMotion: boolean
  avatars: AvatarMode
  /** The first-game coach tips have been seen or dismissed. */
  coachSeen: boolean
}

/** Storage key of the settings (versioned). */
export const SETTINGS_KEY = 'thirteen.settings.v1'

/** The settings a new device starts with. */
export const DEFAULT_SETTINGS: Settings = {
  sound: true,
  vibration: true,
  cardSize: 'normal',
  leftHanded: false,
  reduceMotion: false,
  avatars: '3d',
  coachSeen: false,
}

interface SettingsState extends Settings {
  /** Changes one setting. */
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  /** Puts every setting back to its default. */
  reset: () => void
}

/** Local settings store (Zustand persist, localStorage only). */
export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (key, value) => set({ [key]: value } as Pick<Settings, typeof key>),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: SETTINGS_KEY,
      partialize: (s): Settings => ({
        sound: s.sound, vibration: s.vibration, cardSize: s.cardSize, leftHanded: s.leftHanded,
        reduceMotion: s.reduceMotion, avatars: s.avatars, coachSeen: s.coachSeen,
      }),
    },
  ),
)