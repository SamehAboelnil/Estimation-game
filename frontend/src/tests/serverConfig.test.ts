import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiBase, publicUrl, wsBase } from '../config/server'

function page(url: string): void {
  const u = new URL(url)
  vi.stubGlobal('location', { protocol: u.protocol, host: u.host, origin: u.origin })
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('apiBase', () => {
  it('is empty without VITE_SERVER_URL (same origin)', () => {
    vi.stubEnv('VITE_SERVER_URL', '')
    expect(apiBase()).toBe('')
  })
  it('is the variable without a trailing slash', () => {
    vi.stubEnv('VITE_SERVER_URL', 'https://api.example.com/')
    expect(apiBase()).toBe('https://api.example.com')
  })
})

describe('wsBase', () => {
  it('turns http into ws and https into wss', () => {
    vi.stubEnv('VITE_SERVER_URL', 'http://10.0.0.5:8080')
    expect(wsBase()).toBe('ws://10.0.0.5:8080')
    vi.stubEnv('VITE_SERVER_URL', 'https://api.example.com')
    expect(wsBase()).toBe('wss://api.example.com')
  })
  it('without the variable uses the page host and protocol (keeps the port)', () => {
    vi.stubEnv('VITE_SERVER_URL', '')
    page('http://localhost:5173/x')
    expect(wsBase()).toBe('ws://localhost:5173')
    page('https://play.example.com/x')
    expect(wsBase()).toBe('wss://play.example.com')
  })
})

describe('publicUrl', () => {
  it('uses VITE_PUBLIC_URL when set', () => {
    vi.stubEnv('VITE_PUBLIC_URL', 'https://play.example.com/')
    page('http://tauri.localhost/')
    expect(publicUrl('/join/abc')).toBe('https://play.example.com/join/abc')
  })
  it('falls back to the page origin', () => {
    vi.stubEnv('VITE_PUBLIC_URL', '')
    page('http://192.168.1.4:5173/')
    expect(publicUrl('/club/join/CODE')).toBe('http://192.168.1.4:5173/club/join/CODE')
  })
})
