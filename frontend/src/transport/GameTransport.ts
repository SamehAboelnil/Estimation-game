import type { ClientMsg } from '../types/generated/ClientMsg'
import type { ServerMsg } from '../types/generated/ServerMsg'
export type TransportStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'replaced'
export interface GameTransport {
  readonly kind: 'ws' | 'local'
  open(): void
  send(msg: ClientMsg): void
  onMessage(h: (msg: ServerMsg) => void): () => void
  onStatus(h: (s: TransportStatus) => void): () => void
  close(): void
}
