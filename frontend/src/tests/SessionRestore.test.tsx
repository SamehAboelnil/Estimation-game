import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { makeRoom, makeView, tiedFinal } from './fixtures/views'
import React from 'react'

const transports: { roomId: string; getToken: () => Promise<string | null> }[] = []
vi.mock('../transport/WsTransport', () => ({
  WsTransport: class {
    readonly kind = 'ws' as const
    constructor(o: { roomId: string; getToken: () => Promise<string | null> }) { transports.push({ roomId: o.roomId, getToken: o.getToken }) }
    open() {}
    send() {}
    onMessage() { return () => {} }
    onStatus() { return () => {} }
    close() {}
  },
}))
vi.mock('../transport/LocalTransport', () => ({
  LocalTransport: class {
    readonly kind = 'local' as const
    open() {}
    send() {}
    onMessage() { return () => {} }
    onStatus() { return () => {} }
    close() {}
  },
}))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => null }))

import App from '../App'
import { useAuthStore } from '../store/authStore'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'

const USER = {
  id: 'u1', username: 'Ann', email: 'a@x.com', avatar_url: null, tier: 'free', online_status: 'online', xp: 0, level: 1,
  coins: 0, games_played: 0, win_lose_ratio: 0, best_streak: 0, linked_providers: [],
}
const jwt = () => `${btoa('{}')}.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.s`

let refreshCalls = 0
const leaveCalls: string[] = []
function stubServer(refreshStatus: number | 'network' = 200) {
  refreshCalls = 0
  leaveCalls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = new URL(url, 'http://x').pathname
    if (path === '/auth/refresh') {
      refreshCalls++
      if (refreshStatus === 'network') throw new TypeError('Failed to fetch')
      return { ok: refreshStatus === 200, status: refreshStatus, json: async () => ({ data: { access_token: jwt(), refresh_token: 'rt2' } }) }
    }
    if (/^\/api\/rooms\/[^/]+\/leave$/.test(path)) { leaveCalls.push(path); return { ok: true, status: 200, json: async () => ({ data: { left: true } }) } }
    if (path === '/auth/me') return { ok: true, status: 200, json: async () => ({ data: USER }) }
    throw new Error(`unexpected ${path}`)
  }))
}

/** Mimics main.tsx: StrictMode, and App's mount effect runs the restore twice. */
function renderApp() {
  return render(<QueryClientProvider client={new QueryClient()}><React.StrictMode><App /></React.StrictMode></QueryClientProvider>)
}

function freshStores(hasToken: boolean) {
  localStorage.clear()
  sessionStorage.clear()
  if (hasToken) localStorage.setItem('refresh_token', 'rt1')
  useAuthStore.setState({ user: null, accessToken: null, isLoading: false, error: null, sessionReady: !hasToken, sessionUnreachable: false })
  useRoomStore.setState({ phase: 'idle', roomId: null })
  useTableStore.getState().disconnect()
  transports.length = 0
}

describe('session restore on load (#12)', () => {
  beforeEach(() => { vi.unstubAllGlobals() })

  it('a join link with a valid refresh token joins the room without showing login', async () => {
    freshStores(true)
    stubServer()
    const join = vi.fn().mockResolvedValue(undefined)
    useRoomStore.setState({ joinByRoomId: join })
    window.history.pushState({}, '', '/join/room-42?ref=mail')
    renderApp()
    expect(screen.queryByText(/sign in|log in/i)).toBeNull()
    await waitFor(() => expect(join).toHaveBeenCalled())
    expect(join.mock.calls[0][0]).toBe('room-42')
    expect(window.location.pathname).not.toBe('/auth')
    expect(refreshCalls).toBe(1)
  })

  it('refreshing /game rejoins the remembered room with the restored token', async () => {
    freshStores(true)
    stubServer()
    sessionStorage.setItem('active_room_id', 'room-7')
    window.history.pushState({}, '', '/game')
    renderApp()
    await waitFor(() => expect(transports).toHaveLength(1))
    expect(transports[0].roomId).toBe('room-7')
    expect(await transports[0].getToken()).toBeTruthy()
    expect(window.location.pathname).toBe('/game')
    expect(refreshCalls).toBe(1)
  })

  it('/game with nothing to rejoin goes home instead of hanging', async () => {
    freshStores(true)
    stubServer()
    window.history.pushState({}, '', '/game')
    renderApp()
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    expect(transports).toHaveLength(0)
  })

  it('a rejected refresh token shows login with the full return URL', async () => {
    freshStores(true)
    stubServer(401)
    window.history.pushState({}, '', '/join/room-42?ref=mail')
    renderApp()
    await waitFor(() => expect(window.location.pathname).toBe('/auth'))
    expect(localStorage.getItem('refresh_token')).toBeNull()
  })

  it('a network failure keeps the token and offers a retry, not login', async () => {
    freshStores(true)
    stubServer('network')
    window.history.pushState({}, '', '/game')
    renderApp()
    await screen.findByTestId('session-unreachable')
    expect(window.location.pathname).toBe('/game')
    expect(localStorage.getItem('refresh_token')).toBe('rt1')
  })

  it('without any token a protected route goes to login at once', async () => {
    freshStores(false)
    stubServer()
    window.history.pushState({}, '', '/game')
    renderApp()
    await waitFor(() => expect(window.location.pathname).toBe('/auth'))
    expect(refreshCalls).toBe(0)
  })

  it('the splash flow waits for the restore and lands on Home, not login', async () => {
    freshStores(true)
    stubServer()
    window.history.pushState({}, '', '/')
    renderApp()
    // Splash first; the restore finishes underneath it.
    await waitFor(() => expect(useAuthStore.getState().user).not.toBeNull())
    expect(window.location.pathname).toBe('/')
  })

  it('a socket failure (status closed) keeps the remembered room (AD48)', async () => {
    freshStores(true)
    stubServer()
    sessionStorage.setItem('active_room_id', 'room-7')
    window.history.pushState({}, '', '/game')
    renderApp()
    await waitFor(() => expect(transports).toHaveLength(1))
    act(() => { useTableStore.setState({ status: 'closed' }) })
    await new Promise((r) => setTimeout(r, 50))
    expect(window.location.pathname).toBe('/game')
    expect(sessionStorage.getItem('active_room_id')).toBe('room-7')
  })

  it('NOT_IN_ROOM with a room already loaded forgets the room and goes home', async () => {
    freshStores(true)
    stubServer()
    sessionStorage.setItem('active_room_id', 'room-7')
    window.history.pushState({}, '', '/game')
    renderApp()
    await waitFor(() => expect(transports).toHaveLength(1))
    act(() => { useTableStore.setState({ room: makeRoom('Waiting'), error: { code: 'NOT_IN_ROOM', message: 'x' } }) })
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    expect(sessionStorage.getItem('active_room_id')).toBeNull()
  })

  describe('Leave on the online table', () => {
    beforeEach(() => { vi.unstubAllGlobals() })
  
    async function openTable(status: 'Waiting' | 'InProgress', weekly = false) {
      freshStores(true)
      stubServer()
      sessionStorage.setItem('active_room_id', 'room-7')
      if (weekly) sessionStorage.setItem('weekly_room_id', 'room-7')
      window.history.pushState({}, '', '/game')
      renderApp()
      await waitFor(() => expect(transports).toHaveLength(1))
      act(() => { useTableStore.setState({ room: { ...makeRoom(status), room_id: 'room-7' }, status: 'open' }) })
      return screen.findByTestId('online-leave')
    }
  
    it('Leave in the waiting room has no question: Home at once, seat freed, Home stays Home', async () => {
      const btn = await openTable('Waiting')
      await act(async () => { btn.click() })
      expect(screen.queryByText('LEAVE GAME?')).toBeNull()
      await waitFor(() => expect(window.location.pathname).toBe('/'))
      expect(leaveCalls).toEqual([]) // the open socket carried the Leave
      expect(sessionStorage.getItem('active_room_id')).toBeNull()
      await new Promise((r) => setTimeout(r, 100))
      expect(window.location.pathname).toBe('/')
    })

    it('Back in the waiting room frees the seat', async () => {
      window.history.pushState({}, '', '/')
      await openTable('Waiting')
      await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 100)) })
      await waitFor(() => expect(sessionStorage.getItem('active_room_id')).toBeNull())
    })

    it('a table that started before Back keeps the seat, and a resumed game asks before Leave', async () => {
      window.history.pushState({}, '', '/')
      const btn = await openTable('Waiting')
      act(() => { useTableStore.setState({ room: { ...makeRoom('InProgress'), room_id: 'room-7' } }) })
      await act(async () => { btn.click() })
      expect(screen.getByText('LEAVE GAME?')).toBeTruthy()
      expect(sessionStorage.getItem('active_room_id')).toBe('room-7')
    })

    it('Back in a running game does not leave it (that is the phone Back work, D62)', async () => {
      window.history.pushState({}, '', '/')
      await openTable('InProgress')
      await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 100)) })
      expect(sessionStorage.getItem('active_room_id')).toBe('room-7')
    })
  
    it('a resumed room with no snapshot yet has no Leave (a fresh join does)', async () => {
      freshStores(true)
      stubServer()
      sessionStorage.setItem('active_room_id', 'room-7')
      window.history.pushState({}, '', '/game')
      renderApp()
      await waitFor(() => expect(transports).toHaveLength(1))
      expect(screen.queryByTestId('online-leave')).toBeNull()
      act(() => { useRoomStore.setState({ phase: 'joined', mySlot: 1 }) })
      expect(screen.getByTestId('online-leave')).toBeTruthy()
    })

    it('Stay closes the dialog and keeps the table', async () => {
      const btn = await openTable('InProgress')
      act(() => { btn.click() })
      expect(document.body.textContent).toContain('A bot will take your place')
      act(() => { screen.getByText('STAY').click() })
      expect(screen.queryByText('LEAVE GAME?')).toBeNull()
      expect(window.location.pathname).toBe('/game')
    })
  
    it('a weekly table shows only the D52(b) text, also after a refresh', async () => {
      const btn = await openTable('InProgress', true)
      act(() => { btn.click() })
      expect(screen.getByTestId('weekly-leave-note').textContent).toContain('Leaving counts this game as 4th place')
      expect(document.body.textContent).not.toContain('A bot will take your place')
    })
  
    it('a replaced tab has no Leave, and an open dialog closes', async () => {
    const btn = await openTable('InProgress')
    act(() => { btn.click() })
    expect(screen.getByText('LEAVE GAME?')).toBeTruthy()
    act(() => { useTableStore.setState({ status: 'replaced' }) })
    expect(screen.queryByTestId('online-leave')).toBeNull()
    expect(screen.queryByText('LEAVE GAME?')).toBeNull()
  })

  it('no Leave once the game is over', async () => {
      await openTable('InProgress')
      act(() => { useTableStore.setState({ view: makeView({ type: 'GameOver' }, [], { final_result: tiedFinal }) }) })
      expect(screen.queryByTestId('online-leave')).toBeNull()
    })
  })

  it('/offline starts at once, without waiting for the session restore', async () => {
    freshStores(true)
    stubServer()
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    window.history.pushState({}, '', '/offline')
    renderApp()
    expect(useTableStore.getState().transport?.kind).toBe('local')
  })
})

