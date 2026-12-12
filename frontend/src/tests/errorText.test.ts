import { describe, expect, it } from 'vitest'
import { ERROR_FALLBACK, errorText } from '../config/errorText'

describe('errorText', () => {
  it('maps a known code to a sentence', () => {
    expect(errorText('NOT_HOST')).toBe('Only the host can start.')
    expect(errorText('NETWORK')).toBe("Can't reach the server. Try again.")
  })

  it('falls back for unknown, empty and prototype-key codes without showing the code', () => {
    for (const code of ['SOMETHING_ELSE', '', 'constructor', 'toString', null, undefined]) {
      const t = errorText(code)
      expect(t).toBe(ERROR_FALLBACK)
    }
    expect(ERROR_FALLBACK).toBe('Something went wrong. Try again.')
  })
})
