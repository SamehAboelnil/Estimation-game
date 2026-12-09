import type { ClientMsg } from '../types/generated/ClientMsg'
import type { ServerMsg } from '../types/generated/ServerMsg'
import type { GameTransport, TransportStatus } from './GameTransport'

const MAX_RETRIES = 5
const BASE_RETRY_MS = 1000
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
  token: string
  WebSocketImpl?: new (url: string) => SocketLike
}

const OPEN = 1

/** Server transport: `/ws?token&room_id` with exponential-backoff reconnect. */
export class WsTransport implements GameTransport {
  readonly kind = 'ws' as const
  private readonly o: WsTransportOptions
  private socket: SocketLike | null = null
  private retries = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private closedByUser = false
  private readonly msgHandlers = new Set<(m: ServerMsg) => void>()
  private readonly statusHandlers = new Set<(s: TransportStatus) => void>()

  constructor(o: WsTransportOptions) {
    this.o = o
  }

  /** Connects (idempotent while a socket exists). */
  open(): void {
    if (this.socket !== null) return
    this.closedByUser = false
    this.setStatus('connecting')
    this.connect()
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

  /** Closes for good: no further reconnects. */
  close(): void {
    this.closedByUser = true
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

  private url(): string {
    const base = this.o.baseUrl.replace(/^http/, 'ws').replace(/\/$/, '')
    return `${base}/ws?token=${encodeURIComponent(this.o.token)}&room_id=${encodeURIComponent(this.o.roomId)}`
  }

  private connect(): void {
    const ws: SocketLike =
      this.o.WebSocketImpl !== undefined ? new this.o.WebSocketImpl(this.url()) : new WebSocket(this.url())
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
      if (isServerMsg(parsed)) this.msgHandlers.forEach((h) => h(parsed))
    }
    ws.onerror = () => ws.close()
    ws.onclose = () => {
      this.socket = null
      if (this.closedByUser) return
      if (this.retries >= MAX_RETRIES) {
        this.setStatus('closed')
        return
      }
      const delay = BASE_RETRY_MS * 2 ** this.retries
      this.retries += 1
      this.setStatus('reconnecting')
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null
        this.connect()
      }, delay)
    }
  }
}
