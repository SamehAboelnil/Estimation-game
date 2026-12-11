import type { Avatar } from '../types/generated/Avatar'
import type { ClientMsg } from '../types/generated/ClientMsg'
import type { GameRecord } from '../types/generated/GameRecord'
import type { ServerMsg } from '../types/generated/ServerMsg'
import type { GameTransport, TransportStatus } from './GameTransport'
import { DEFAULT_PACING, FAST_PACING, type LocalPacing } from './localHost'
import type { FromWorker, ToWorker } from './local.worker'

/** Minimal worker surface (a fake in tests). */
export interface WorkerLike {
  onmessage: ((ev: MessageEvent<FromWorker>) => void) | null
  postMessage(m: ToWorker): void
  terminate(): void
}

/** Constructor options for LocalTransport. */
export interface LocalTransportOptions {
  username: string
  /** The human's picture at the table. */
  avatar?: Avatar
  pacing?: LocalPacing
  /** Receives SamehTheBot's record after every round (D46). */
  onRecord?: (r: GameRecord) => void
  workerFactory?: () => WorkerLike
}

const defaultFactory = (): WorkerLike =>
  new Worker(new URL('./local.worker.ts', import.meta.url), { type: 'module' })

/** Offline transport: LocalHost + WASM engine inside a module Worker. */
export class LocalTransport implements GameTransport {
  readonly kind = 'local' as const
  private readonly o: LocalTransportOptions
  private worker: WorkerLike | null = null
  private readonly msgHandlers = new Set<(m: ServerMsg) => void>()
  private readonly statusHandlers = new Set<(s: TransportStatus) => void>()

  constructor(o: LocalTransportOptions) {
    this.o = o
  }

  /** Starts the worker and the offline game. */
  open(): void {
    if (this.worker !== null) return
    this.setStatus('connecting')
    const w = (this.o.workerFactory ?? defaultFactory)()
    this.worker = w
    w.onmessage = (ev) => {
      const d = ev.data
      if (d.kind === 'server') this.msgHandlers.forEach((h) => h(d.msg))
      else if (d.kind === 'record') this.o.onRecord?.(d.record)
      else this.close()
    }
    const pacing =
      this.o.pacing ?? (import.meta.env.VITE_LOCAL_PACE === 'fast' ? FAST_PACING : DEFAULT_PACING)
    w.postMessage({ kind: 'start', username: this.o.username, avatar: this.o.avatar, pacing })
    this.setStatus('open')
  }

  /** Changes the human's picture while the game runs. */
  setAvatar(avatar: Avatar): void {
    this.worker?.postMessage({ kind: 'avatar', avatar })
  }

  /** Forwards a client message to the host. */
  send(msg: ClientMsg): void {
    this.worker?.postMessage({ kind: 'client', msg })
  }

  /** Subscribes to server messages. */
  onMessage(h: (msg: ServerMsg) => void): () => void {
    this.msgHandlers.add(h)
    return () => this.msgHandlers.delete(h)
  }

  /** Subscribes to status changes. */
  onStatus(h: (s: TransportStatus) => void): () => void {
    this.statusHandlers.add(h)
    return () => this.statusHandlers.delete(h)
  }

  /** Stops the host and terminates the worker. */
  close(): void {
    const w = this.worker
    this.worker = null
    if (w !== null) {
      w.postMessage({ kind: 'stop' })
      w.terminate()
    }
    this.setStatus('closed')
  }

  private setStatus(s: TransportStatus): void {
    this.statusHandlers.forEach((h) => h(s))
  }
}
