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
  closeWith(code: number): void {
    this.readyState = 3
    this.onclose?.(new CloseEvent('close', { code }))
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

  let tokens: (string | null)[] = []
  let calls = 0
  const getToken = (): Promise<string | null> => {
    calls += 1
    return Promise.resolve(tokens.length > 0 ? (tokens.shift() as string | null) : 't k')
  }
  const make = (g: () => Promise<string | null> = getToken): WsTransport =>
    new WsTransport({ baseUrl: 'http://host:8080', roomId: 'r1', getToken: g, WebSocketImpl: FakeSocket })
  const tick = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }
  beforeEach(() => { tokens = []; calls = 0 })

  it('connects with token and room_id', async () => {
    make().open()
    await tick(0)
    const u = new URL(FakeSocket.all[0]?.url ?? '')
    expect(u.protocol).toBe('ws:')
    expect(u.pathname).toBe('/ws')
    expect(u.searchParams.get('token')).toBe('t k')
    expect(u.searchParams.get('room_id')).toBe('r1')
  })

  it('ignores non-ServerMsg frames and delivers valid ones', async () => {
    const t = make()
    const got: ServerMsg[] = []
    t.onMessage((m) => got.push(m))
    t.open()
    await tick(0)
    const s = FakeSocket.all[0]
    s?.open()
    s?.frame('not json')
    s?.frame('{"type":"Nope"}')
    s?.frame('{"type":"Phrase","payload":{"seat":1,"phrase":"Hello"}}')
    expect(got).toHaveLength(1)
    t.send({ type: 'Ping' })
    expect(s?.sent).toEqual(['{"type":"Ping"}'])
  })

  it('reconnects with 1 s then 2 s backoff, fetching the token again each time', async () => {
    tokens = ['a', 'b', 'c']
    const t = make()
    const st: TransportStatus[] = []
    t.onStatus((s) => st.push(s))
    t.open()
    await tick(0)
    FakeSocket.all[0]?.open()
    FakeSocket.all[0]?.close()
    await tick(999)
    expect(FakeSocket.all).toHaveLength(1)
    await tick(1)
    expect(FakeSocket.all).toHaveLength(2)
    expect(new URL(FakeSocket.all[1]?.url ?? '').searchParams.get('token')).toBe('b')
    FakeSocket.all[1]?.close() // never opened: retries not reset
    await tick(1999)
    expect(FakeSocket.all).toHaveLength(2)
    await tick(1)
    expect(FakeSocket.all).toHaveLength(3)
    expect(new URL(FakeSocket.all[2]?.url ?? '').searchParams.get('token')).toBe('c')
    expect(calls).toBe(3)
    FakeSocket.all[2]?.open()
    expect(st).toEqual(['connecting', 'open', 'reconnecting', 'reconnecting', 'open'])
  })

  it('a null token is a failed attempt: no socket, retried with backoff', async () => {
    tokens = [null, null, 'ok']
    const st: TransportStatus[] = []
    const t = make()
    t.onStatus((s) => st.push(s))
    t.open()
    await tick(0)
    expect(FakeSocket.all).toHaveLength(0)
    await tick(1000)
    expect(FakeSocket.all).toHaveLength(0)
    await tick(2000)
    expect(FakeSocket.all).toHaveLength(1)
    expect(st).toEqual(['connecting', 'reconnecting', 'reconnecting'])
  })

  it('open() is idempotent while the token is pending', async () => {
    const t = make()
    t.open()
    t.open()
    await tick(0)
    expect(calls).toBe(1)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('close() while the token is pending opens no socket', async () => {
    let release: (v: string) => void = () => {}
    const t = make(() => new Promise<string | null>((r) => { release = r }))
    t.open()
    t.close()
    release('late')
    await tick(60000)
    expect(FakeSocket.all).toHaveLength(0)
  })

  it('never gives up and caps the delay at 10 s', async () => {
    const t = make()
    t.open()
    await tick(0)
    for (let i = 0; i < 8; i++) {
      FakeSocket.all[FakeSocket.all.length - 1]?.close()
      const before = FakeSocket.all.length
      await tick(10_000)
      expect(FakeSocket.all.length).toBe(before + 1)
    }
    expect(FakeSocket.all.length).toBeGreaterThan(6)
    // A further failure is still retried after at most 10 s.
    FakeSocket.all[FakeSocket.all.length - 1]?.close()
    await tick(9_999)
    const n = FakeSocket.all.length
    await tick(1)
    expect(FakeSocket.all.length).toBe(n + 1)
  })

  it('NOT_IN_ROOM is delivered, then the transport closes for good', async () => {
    const t = make()
    const got: ServerMsg[] = []
    const st: TransportStatus[] = []
    t.onMessage((m) => got.push(m))
    t.onStatus((s) => st.push(s))
    t.open()
    await tick(0)
    FakeSocket.all[0]?.open()
    FakeSocket.all[0]?.frame('{"type":"Error","payload":{"code":"NOT_IN_ROOM","message":"no such room"}}')
    expect(got).toHaveLength(1)
    expect(st[st.length - 1]).toBe('closed')
    await tick(60_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('close code 4001 (replaced by another tab) is terminal until open() is called again', async () => {
    const t = make()
    const st: TransportStatus[] = []
    t.onStatus((x) => st.push(x))
    t.open()
    await tick(0)
    FakeSocket.all[0]?.open()
    FakeSocket.all[0]?.closeWith(4001)
    expect(st[st.length - 1]).toBe('replaced')
    await tick(60_000)
    expect(FakeSocket.all).toHaveLength(1)
    t.open()
    await tick(0)
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('close() stops retries', async () => {
    const t = make()
    t.open()
    await tick(0)
    FakeSocket.all[0]?.open()
    FakeSocket.all[0]?.close()
    t.close()
    await tick(60000)
    expect(FakeSocket.all).toHaveLength(1)
  })
})
