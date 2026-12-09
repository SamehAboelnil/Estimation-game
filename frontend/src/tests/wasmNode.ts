import { readFileSync } from 'node:fs'
import { initSync } from '../wasm/pkg/game_wasm'

let ready = false

/** Loads the wasm package synchronously in Node (idempotent). */
export function initWasmNode(): void {
  if (ready) return
  initSync({ module: readFileSync(new URL('../wasm/pkg/game_wasm_bg.wasm', import.meta.url)) })
  ready = true
}
