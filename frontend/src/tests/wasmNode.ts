import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { initSync } from '../wasm/pkg/game_wasm'

let ready = false

/** Loads the wasm package synchronously in Node (idempotent). */
export function initWasmNode(): void {
  if (ready) return
  initSync({ module: readFileSync(join(process.cwd(), 'src', 'wasm', 'pkg', 'game_wasm_bg.wasm')) })
  ready = true
}
