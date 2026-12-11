import type { ClientMsg } from '../types/generated/ClientMsg'
import type { ServerMsg } from '../types/generated/ServerMsg'
export type TransportStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'replaced'
export interface GameTransport {
  readonly kind: 'ws' | 'local'
  open(): void
  send(msg: ClientMsg): void
  onMessage(h: (msg: ServerMsg) => void): () => void
  onStatus(h: (s: TransportStatus) => void): () => void
  /** The app came back to the foreground after `hiddenMs` hidden (or the network returned): reconnect now if needed. */
  resume?(hiddenMs: number): void
  close(): void
}
