import { initWasmBrowser, WasmEngine } from '../wasm/engine'
import { LocalHost, type Engine, type LocalPacing } from './localHost'
import { newRecordId } from '../lib/recordId'
import type { ClientMsg } from '../types/generated/ClientMsg'
import type { ServerMsg } from '../types/generated/ServerMsg'
import type { GameRecord } from '../types/generated/GameRecord'

/** Main to worker. */
export type ToWorker =
  | { kind: 'start'; username: string; pacing: LocalPacing }
  | { kind: 'client'; msg: ClientMsg }
  | { kind: 'stop' }
/** Worker to main. */
export type FromWorker =
  | { kind: 'server'; msg: ServerMsg }
  | { kind: 'record'; record: GameRecord }
  | { kind: 'fatal'; message: string }

const seedHex = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
const post = (m: FromWorker): void => self.postMessage(m)

let host: LocalHost | null = null
let ready: Promise<void> | null = null

async function handle(m: ToWorker): Promise<void> {
  if (m.kind === 'start') {
    await (ready ??= initWasmBrowser())
    const engine: Engine = new WasmEngine(seedHex(), seedHex())
    const emit = (msg: ServerMsg): void => post({ kind: 'server', msg })
    host = new LocalHost({
      engine,
      username: m.username,
      clock: self,
      pacing: m.pacing,
      newSeedHex: seedHex,
      emit,
      onRecord: (record) => post({ kind: 'record', record }),
      recordId: newRecordId(seedHex),
      recordDate: new Date().toISOString(),
    })
    host.start()
  } else if (m.kind === 'client') host?.receive(m.msg)
  else host?.stop()
}
let chain: Promise<void> = Promise.resolve()
self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data
  chain = chain.then(() => handle(m)).catch((e: unknown) =>
    post({ kind: 'fatal', message: e instanceof Error ? e.message : String(e) }))
}
