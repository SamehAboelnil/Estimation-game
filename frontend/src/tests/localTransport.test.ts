import { describe, expect, it } from 'vitest'
import { LocalTransport, type WorkerLike } from '../transport/LocalTransport'
import { FAST_PACING } from '../transport/localHost'
import type { ToWorker } from '../transport/local.worker'
import type { TransportStatus } from '../transport/GameTransport'

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null
  posted: ToWorker[] = []
  terminated = false
  postMessage(m: ToWorker): void {
    this.posted.push(m)
  }
  terminate(): void {
    this.terminated = true
  }
}

describe('LocalTransport', () => {
  it('starts the worker, forwards messages both ways and closes', () => {
    const w = new FakeWorker()
    const t = new LocalTransport({ username: 'Me', pacing: FAST_PACING, workerFactory: () => w })
    const st: TransportStatus[] = []
    const got: string[] = []
    t.onStatus((s) => st.push(s))
    t.onMessage((m) => got.push(m.type))
    t.open()
    expect(w.posted[0]).toEqual({ kind: 'start', username: 'Me', pacing: FAST_PACING })
    w.onmessage?.(
      new MessageEvent('message', {
        data: { kind: 'server', msg: { type: 'Phrase', payload: { seat: 0, phrase: 'Hello' } } },
      }),
    )
    expect(got).toEqual(['Phrase'])
    t.send({ type: 'Ping' })
    expect(w.posted[1]).toEqual({ kind: 'client', msg: { type: 'Ping' } })
    t.close()
    expect(w.terminated).toBe(true)
    expect(st).toEqual(['connecting', 'open', 'closed'])
  })
})
