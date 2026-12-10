import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Store from '../pages/Store'
import { api, parsePriceUsd } from '../lib/api'

vi.mock('../store/authStore', async () => {
  const { selectorMock } = await import('./mockStore')
  return { useAuthStore: (sel?: (s: unknown) => unknown) => selectorMock({ user: { coins: 10 }, accessToken: 't', refreshProfile: vi.fn() })(sel) }
})

describe('Store', () => {
  beforeEach(() => { vi.restoreAllMocks() })

  it('parses string and number prices, rejects junk', () => {
    expect(parsePriceUsd('4.99')).toBe(4.99)
    expect(parsePriceUsd(2)).toBe(2)
    expect(parsePriceUsd(null)).toBeNull()
    expect(parsePriceUsd('abc')).toBeNull()
  })

  it('renders a price that arrives as a string', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      text: async () => JSON.stringify({ data: [{ id: '1', name: 'Gold deck', type: 'card_deck', price_coins: null, price_usd: '4.99', metadata: {} }], error: null }),
      ok: true, status: 200,
    }))
    render(<MemoryRouter><Store /></MemoryRouter>)
    expect(await screen.findByText('$4.99')).toBeTruthy()
  })

  it('shows an error state with retry when loading fails', async () => {
    vi.spyOn(api.store, 'items').mockRejectedValue(new Error('boom'))
    render(<MemoryRouter><Store /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not load the store'))
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})
