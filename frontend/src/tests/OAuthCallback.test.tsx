import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { OAuthCallback } from '../components/screens/OAuthCallback'
import { stashReturnPath } from '../lib/returnPath'

const mockNavigate = vi.fn()
vi.mock('react-router', async () => {
  const actual = await vi.importActual<typeof import('react-router')>('react-router')
  return { ...actual, useNavigate: () => mockNavigate }
})
const loginOAuth = vi.fn()
vi.mock('../store/authStore', async () => {
  const { selectorMock } = await import('./mockStore')
  return { useAuthStore: (sel?: (s: unknown) => unknown) => selectorMock({ loginOAuth })(sel) }
})

describe('OAuthCallback return path', () => {
  beforeEach(() => {
    mockNavigate.mockReset(); loginOAuth.mockReset().mockResolvedValue(undefined); sessionStorage.clear()
    window.history.replaceState(null, '', '/auth/callback#id_token=t&state=google')
  })

  it('goes to the page the visitor came for', async () => {
    stashReturnPath('/club/join/K7X-92M')
    render(<MemoryRouter><OAuthCallback /></MemoryRouter>)
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/club/join/K7X-92M', { replace: true }))
  })

  it('under StrictMode (effects twice) every navigation still goes to the stored page', async () => {
    stashReturnPath('/join/abc')
    render(<React.StrictMode><MemoryRouter><OAuthCallback /></MemoryRouter></React.StrictMode>)
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 30))
    for (const c of mockNavigate.mock.calls) expect(c[0]).toBe('/join/abc')
  })

  it('goes Home when nothing or something unsafe was stored', async () => {
    sessionStorage.setItem('estimation.returnPath', 'https://evil.com')
    render(<MemoryRouter><OAuthCallback /></MemoryRouter>)
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true }))
  })
})
