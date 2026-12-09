import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WsTransport, type SocketLike } from '../transport/WsTransport'
import type { TransportStatus } from '../transport/GameTransport'
import type { ServerMsg } from '../transport/../types/generated/ServerMsg'

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  readyState = 0
  sent: string[] = []
  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }
  send(d: string): void {
    this.sent.push(d)
  }
  close(): void {
    this.readyState = 3
    this.onclose?.(new CloseEvent('close'))
  }
  open(): void {
    this.readyState = 1
    this.onopen?.(new Event('open'))
  }
  frame(d: string): void {
    this.onmessage?.(new MessageEvent('message', { data: d }))
  }
}

describe('WsTransport', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakeSocket.all = []
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const make = (): WsTransport =>
    new WsTransport({ baseUrl: 'http://host:8080', roomId: 'r1', token: 't k', WebSocketImpl: FakeSocket })

  it('connects with token and room_id', () => {
    make().open()
    const u = new URL(FakeSocket.all[0]?.url ?? '')
    expect(u.protocol).toBe('ws:')
    expect(u.pathname).toBe('/ws')
    expect(u.searchParams.get('token')).toBe('t k')
    expect(u.searchParams.get('room_id')).toBe('r1')
  })

  it('ignores non-ServerMsg frames and delivers valid ones', () => {
    const t = make()
    const got: ServerMsg[] = []
    t.onMessage((m) => got.push(m))
    t.open()
    const s = FakeSocket.all[0]
    s?.open()
    s?.frame('not json')
    s?.frame('{"type":"Nope"}')
    s?.frame('{"type":"Phrase","payload":{"seat":1,"phrase":"Hello"}}')
    expect(got).toHaveLength(1)
    t.send({ type: 'Ping' })
    expect(s?.sent).toEqual(['{"type":"Ping"}'])
  })

  it('reconnects with 1 s then 2 s backoff and reports statuses', () => {
    const t = make()
    const st: TransportStatus[] = []
    t.onStatus((s) => st.push(s))
    t.open()
    FakeSocket.all[0]?.open()
    FakeSocket.all[0]?.close()
    vi.advanceTimersByTime(999)
    expect(FakeSocket.all).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.all).toHaveLength(2)
    FakeSocket.all[1]?.close() // never opened: retries not reset
    vi.advanceTimersByTime(1999)
    expect(FakeSocket.all).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.all).toHaveLength(3)
    FakeSocket.all[2]?.open()
    expect(st).toEqual(['connecting', 'open', 'reconnecting', 'reconnecting', 'open'])
  })

  it('status sequence connecting, open, reconnecting, open', () => {
    const t = make()
    const st: TransportStatus[] = []
    t.onStatus((s) => st.push(s))
    t.open()
    FakeSocket.all[0]?.open()
    FakeSocket.all[0]?.close()
    vi.advanceTimersByTime(1000)
    FakeSocket.all[1]?.open()
    expect(st).toEqual(['connecting', 'open', 'reconnecting', 'open'])
  })

  it('close() stops retries', () => {
    const t = make()
    t.open()
    FakeSocket.all[0]?.open()
    FakeSocket.all[0]?.close()
    t.close()
    vi.advanceTimersByTime(60000)
    expect(FakeSocket.all).toHaveLength(1)
  })
})
