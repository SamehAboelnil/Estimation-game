import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STALE_HIDDEN_MS, WsTransport, type SocketLike } from '../transport/WsTransport'
import type { TransportStatus } from '../transport/GameTransport'

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  readyState = 0
  closed = false
  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }
  send(): void {}
  close(): void {
    this.closed = true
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
}

describe('WsTransport.resume (MOBILE1 P2)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakeSocket.all = []
  })
  afterEach(() => { vi.useRealTimers() })

  const make = (): { t: WsTransport; statuses: TransportStatus[] } => {
    const t = new WsTransport({ baseUrl: 'http://h', roomId: 'r', getToken: () => Promise.resolve('tok'), WebSocketImpl: FakeSocket })
    const statuses: TransportStatus[] = []
    t.onStatus((s) => statuses.push(s))
    return { t, statuses }
  }
  const tick = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }

  it('a waiting retry is tried now instead of after its delay', async () => {
    const { t } = make()
    t.open()
    await tick(0)
    FakeSocket.all[0]?.closeWith(1006)
    await tick(500) // retry waits 1 s
    expect(FakeSocket.all).toHaveLength(1)
    t.resume(0)
    await tick(0)
    expect(FakeSocket.all).toHaveLength(2)
    await tick(5_000) // the old timer must not open a third socket
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('hidden 20 s or more replaces an open socket and detaches the old one', async () => {
    const { t, statuses } = make()
    t.open()
    await tick(0)
    const old = FakeSocket.all[0]
    old?.open()
    t.resume(STALE_HIDDEN_MS)
    await tick(0)
    expect(old?.closed).toBe(true)
    expect(old?.onclose).toBeNull()
    expect(FakeSocket.all).toHaveLength(2)
    expect(statuses).toContain('reconnecting')
    await tick(5_000) // the old socket's close must not have scheduled another retry
    expect(FakeSocket.all).toHaveLength(2)
  })

  it('hidden under 20 s leaves a healthy socket alone', async () => {
    const { t } = make()
    t.open()
    await tick(0)
    FakeSocket.all[0]?.open()
    t.resume(STALE_HIDDEN_MS - 1)
    await tick(0)
    expect(FakeSocket.all).toHaveLength(1)
    expect(FakeSocket.all[0]?.closed).toBe(false)
  })

  it('does nothing after close()', async () => {
    const { t } = make()
    t.open()
    await tick(0)
    FakeSocket.all[0]?.open()
    t.close()
    t.resume(60_000)
    await tick(0)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('does nothing after the seat was taken by another tab (4001)', async () => {
    const { t } = make()
    t.open()
    await tick(0)
    FakeSocket.all[0]?.closeWith(4001)
    t.resume(60_000)
    await tick(2_000)
    expect(FakeSocket.all).toHaveLength(1)
  })
})
