import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyText } from '@/lib/clipboard'

type ExecCommandHost = { execCommand?: (cmd: string) => boolean }
const doc = document as unknown as ExecCommandHost

afterEach(() => {
  vi.unstubAllGlobals()
  delete doc.execCommand
})

describe('copyText', () => {
  it('uses navigator.clipboard when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await copyText('K7X92M')).toBe('copied')
    expect(writeText).toHaveBeenCalledWith('K7X92M')
  })

  it('falls back to execCommand when navigator.clipboard is undefined (plain http)', async () => {
    vi.stubGlobal('navigator', {})
    const exec = vi.fn().mockReturnValue(true)
    doc.execCommand = exec
    expect(await copyText('K7X92M')).toBe('copied')
    expect(exec).toHaveBeenCalledWith('copy')
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('falls back when clipboard.writeText rejects', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    doc.execCommand = vi.fn().mockReturnValue(true)
    expect(await copyText('X')).toBe('copied')
  })

  it('reports manual when nothing works and never throws', async () => {
    vi.stubGlobal('navigator', {})
    doc.execCommand = vi.fn().mockReturnValue(false)
    expect(await copyText('X')).toBe('manual')
    delete doc.execCommand
    expect(await copyText('X')).toBe('manual')
  })
})
