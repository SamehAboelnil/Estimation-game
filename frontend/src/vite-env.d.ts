/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Address of the game server for API calls and the WebSocket; empty or unset means the page's own origin. */
  readonly VITE_SERVER_URL?: string
  /** Address put into invite links; unset means the page's origin. */
  readonly VITE_PUBLIC_URL?: string
  /** 'true' turns on the built-but-unwired UI (locker, emotes, rematch, ...); unset or anything else keeps it off. */
  readonly VITE_UNWIRED_UI?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
