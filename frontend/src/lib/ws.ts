import type { WsMessage } from '../types/ws'

type MessageHandler = (msg: WsMessage) => void

const SERVER_WS_URL = import.meta.env.VITE_SERVER_URL
  ? `${import.meta.env.VITE_SERVER_URL.replace(/^http/, 'ws')}/ws`
  : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:8080/ws`

const MAX_RETRIES = 5
const BASE_RETRY_MS = 1_000

class WsClient {
  private socket: WebSocket | null = null
  private handlers: Set<MessageHandler> = new Set()
  private roomId: string | null = null
  private token: string | null = null
  private retries = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private manualClose = false

  /** Connect to a room. Reconnects automatically with exponential backoff.
   *  No-ops if already connected to the same room (prevents duplicate sockets
   *  caused by React StrictMode / unstable effect deps re-running connect). */
  connect(roomId: string, token: string): void {
    if (
      this.roomId === roomId &&
      this.socket !== null &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return
    }
    this.roomId = roomId
    this.token = token
    this.manualClose = false
    this.retries = 0
    this._open()
  }

  private _open(): void {
    if (!this.roomId || !this.token) return

    const url = `${SERVER_WS_URL}?token=${encodeURIComponent(this.token)}&room_id=${this.roomId}`
    const ws = new WebSocket(url)
    this.socket = ws

    ws.onopen = () => {
      this.retries = 0
    }

    ws.onmessage = (ev) => {
      try {
        const msg: WsMessage = JSON.parse(ev.data as string)
        this.handlers.forEach((h) => h(msg))
      } catch {
        // Ignore malformed frames.
      }
    }

    ws.onclose = () => {
      this.socket = null
      if (!this.manualClose && this.retries < MAX_RETRIES) {
        const delay = BASE_RETRY_MS * 2 ** this.retries
        this.retries++
        this.retryTimer = setTimeout(() => this._open(), delay)
      }
    }

    ws.onerror = () => {
      ws.close()
    }
  }

  send(msg: WsMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(msg))
    }
  }

  subscribe(handler: MessageHandler): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  disconnect(): void {
    this.manualClose = true
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.socket?.close()
    this.socket = null
    this.roomId = null
    this.token = null
  }

  get isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }
}

export const wsClient = new WsClient()
