import type { ClientMsg } from '../types/generated/ClientMsg'
import type { ServerMsg } from '../types/generated/ServerMsg'
import type { GameTransport, TransportStatus } from './GameTransport'

const BASE_RETRY_MS = 1000
/** Reconnect delay ceiling: 1, 2, 4, 8, then every 10 s (AD48). Reconnect never gives up. */
export const MAX_RETRY_MS = 10_000
/** Close code the server sends to a connection replaced by the same user's newer one (another tab). */
export const CLOSE_REPLACED = 4001
const SERVER_TYPES = ['RoomState', 'View', 'Error', 'Phrase']

/** Narrowing guard for frames from the server. */
export function isServerMsg(x: unknown): x is ServerMsg {
  if (typeof x !== 'object' || x === null) return false
  const t = (x as { type?: unknown }).type
  return typeof t === 'string' && SERVER_TYPES.includes(t)
}

/** The subset of WebSocket used here (so tests can fake it). */
export interface SocketLike {
  onopen: ((ev: Event) => void) | null
  onmessage: ((ev: MessageEvent) => void) | null
  onclose: ((ev: CloseEvent) => void) | null
  onerror: ((ev: Event) => void) | null
  readyState: number
  send(data: string): void
  close(): void
}

/** Constructor options for WsTransport. */
export interface WsTransportOptions {
  baseUrl: string
  roomId: string
  /** Called before every connection attempt (access tokens expire); null counts as a failed attempt. */
  getToken: () => Promise<string | null>
  WebSocketImpl?: new (url: string) => SocketLike
}

const OPEN = 1
/** After this long hidden an "open" socket may be dead (phone asleep); it is replaced on return. */
export const STALE_HIDDEN_MS = 20_000

/** Server transport: `/ws?token&room_id` with exponential-backoff reconnect. */
export class WsTransport implements GameTransport {
  readonly kind = 'ws' as const
  private readonly o: WsTransportOptions
  private socket: SocketLike | null = null
  private retries = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private closedByUser = false
  /** Bumped by close(); an attempt whose token arrives after a close is discarded. */
  private generation = 0
  private pending = false
  private replacedByOther = false
  private readonly msgHandlers = new Set<(m: ServerMsg) => void>()
  private readonly statusHandlers = new Set<(s: TransportStatus) => void>()

  constructor(o: WsTransportOptions) {
    this.o = o
  }

  /** Connects (idempotent while a socket exists or a token is being fetched). */
  open(): void {
    if (this.socket !== null || this.pending) return
    this.closedByUser = false
    this.replacedByOther = false
    this.retries = 0
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.setStatus('connecting')
    void this.attempt()
  }

  /** Sends a client message when the socket is open. */
  send(msg: ClientMsg): void {
    if (this.socket !== null && this.socket.readyState === OPEN) {
      this.socket.send(JSON.stringify(msg))
    }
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

  /**
   * The app returned after `hiddenMs` hidden, or the network came back. A reconnect that is waiting for its timer
   * is tried now; after `STALE_HIDDEN_MS` or more the old socket (it may look open but be dead) is dropped and a
   * new one opened. Does nothing after close(), after the seat was taken by another tab, or while a token is fetched.
   */
  resume(hiddenMs: number): void {
    if (this.closedByUser || this.replacedByOther || this.pending) return
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
      this.retries = 0
      void this.attempt()
      return
    }
    if (this.socket !== null && hiddenMs >= STALE_HIDDEN_MS) {
      const old = this.socket
      this.socket = null
      old.onopen = null
      old.onmessage = null
      old.onclose = null
      old.onerror = null
      old.close()
      this.retries = 0
      this.setStatus('reconnecting')
      void this.attempt()
    }
  }

  /** Closes for good: no further reconnects. */
  close(): void {
    this.closedByUser = true
    this.generation += 1
    this.pending = false
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.retryTimer = null
    const s = this.socket
    this.socket = null
    if (s !== null) {
      s.onclose = null
      s.close()
    }
    this.setStatus('closed')
  }

  private setStatus(s: TransportStatus): void {
    this.statusHandlers.forEach((h) => h(s))
  }

  private url(token: string): string {
    const base = this.o.baseUrl.replace(/^http/, 'ws').replace(/\/$/, '')
    return `${base}/ws?token=${encodeURIComponent(token)}&room_id=${encodeURIComponent(this.o.roomId)}`
  }

  /** Fetches a fresh token, then opens a socket; any failure schedules the next attempt. */
  private async attempt(): Promise<void> {
    const gen = this.generation
    this.pending = true
    let token: string | null = null
    try {
      token = await this.o.getToken()
    } catch {
      token = null
    }
    if (gen !== this.generation) return // closed meanwhile
    this.pending = false
    if (token === null) {
      this.scheduleRetry()
      return
    }
    this.connect(token)
  }

  private scheduleRetry(): void {
    const delay = Math.min(BASE_RETRY_MS * 2 ** Math.min(this.retries, 30), MAX_RETRY_MS)
    this.retries += 1
    this.setStatus('reconnecting')
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.attempt()
    }, delay)
  }

  private connect(token: string): void {
    const ws: SocketLike =
      this.o.WebSocketImpl !== undefined ? new this.o.WebSocketImpl(this.url(token)) : new WebSocket(this.url(token))
    this.socket = ws
    ws.onopen = () => {
      this.retries = 0
      this.setStatus('open')
    }
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return
      let parsed: unknown
      try {
        parsed = JSON.parse(ev.data)
      } catch {
        return
      }
      if (isServerMsg(parsed)) {
        this.msgHandlers.forEach((h) => h(parsed))
        // The room is gone or not ours: reconnecting can never help (AD48).
        if (parsed.type === 'Error' && parsed.payload.code === 'NOT_IN_ROOM') this.close()
      }
    }
    ws.onerror = () => ws.close()
    ws.onclose = (ev) => {
      this.socket = null
      if (this.closedByUser) return
      // Another tab took the seat: stay down until the user chooses this tab again (open()).
      if (ev.code === CLOSE_REPLACED) {
        this.replacedByOther = true
        this.setStatus('replaced')
        return
      }
      this.scheduleRetry()
    }
  }
}
