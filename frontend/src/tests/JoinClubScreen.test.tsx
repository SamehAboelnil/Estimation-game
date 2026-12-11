import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import JoinClubScreen from '../components/clubs/JoinClubScreen'
import { ApiError } from '../lib/api'
import { clubsApi } from '../lib/clubsApi'
import { card } from './fixtures/clubs'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

function renderAt(code: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/club/join/${code}`]}><Routes><Route path="/club/join/:code" element={<JoinClubScreen />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('JoinClubScreen', () => {
  beforeEach(() => { vi.restoreAllMocks(); mockNavigate.mockReset() })

  it('loading says it is looking', () => {
    vi.spyOn(clubsApi, 'cardByCode').mockReturnValue(new Promise(() => undefined))
    renderAt('K7X92MQ4')
    expect(screen.getByTestId('join-loading').textContent).toBe('Looking for the club…')
  })

  it('unknown code and a malformed code say the same sentence', async () => {
    vi.spyOn(clubsApi, 'cardByCode').mockRejectedValue(new ApiError('x', 'NOT_FOUND', 404))
    const { unmount } = renderAt('K7X92MQ4')
    expect((await screen.findByTestId('join-not-found')).textContent).toBe('Club not found. Check the code with your friend.')
    unmount()
    renderAt('nope')
    expect(screen.getByTestId('join-not-found')).toBeTruthy()
  })

  it('other errors show a Retry', async () => {
    vi.spyOn(clubsApi, 'cardByCode').mockRejectedValue(new ApiError('x', 'NETWORK', 0))
    renderAt('K7X92MQ4')
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot reach the server')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it('filled: shows the club and Join opens it', async () => {
    vi.spyOn(clubsApi, 'cardByCode').mockResolvedValue(card({ id: 'c5', members: 3, owner_name: 'Ann' }))
    const join = vi.spyOn(clubsApi, 'joinByCode').mockResolvedValue({ id: 'c5' })
    renderAt('k7x9-2mq4')
    const btn = await screen.findByTestId('join-club')
    expect(screen.getByText('Golden Falcons 7')).toBeTruthy()
    expect(screen.getByText('by Ann · 3 members')).toBeTruthy()
    fireEvent.click(btn)
    await waitFor(() => expect(join).toHaveBeenCalledWith('K7X92MQ4'))
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/clubs/c5', { replace: true }))
  })

  it('CLUB_FULL on Join shows its sentence', async () => {
    vi.spyOn(clubsApi, 'cardByCode').mockResolvedValue(card())
    vi.spyOn(clubsApi, 'joinByCode').mockRejectedValue(new ApiError('x', 'CLUB_FULL', 409))
    renderAt('K7X92MQ4')
    fireEvent.click(await screen.findByTestId('join-club'))
    expect((await screen.findByTestId('join-error')).textContent).toBe('This club is full.')
  })

  it('already a member opens the club directly', async () => {
    vi.spyOn(clubsApi, 'cardByCode').mockResolvedValue(card({ id: 'c7', mine: 'Member' }))
    renderAt('K7X92MQ4')
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/clubs/c7', { replace: true }))
  })

  it('a pending ask leads with Asked and Withdraw, with no Join button', async () => {
    vi.spyOn(clubsApi, 'cardByCode').mockResolvedValue(card({ mine: 'Asked' }))
    renderAt('K7X92MQ4')
    await screen.findByTestId('asked-line')
    expect(screen.queryByTestId('join-club')).toBeNull()
    expect(screen.getByTestId('asked-line').textContent).toContain('waiting for the owner')
    const withdraw = vi.spyOn(clubsApi, 'withdraw').mockResolvedValue({ withdrawn: true })
    fireEvent.click(screen.getByTestId('withdraw'))
    await waitFor(() => expect(withdraw).toHaveBeenCalledWith('c1'))
  })

  it('a failed Withdraw shows the error', async () => {
    vi.spyOn(clubsApi, 'cardByCode').mockResolvedValue(card({ mine: 'Asked' }))
    vi.spyOn(clubsApi, 'withdraw').mockRejectedValue(new ApiError('x', 'RATE_LIMITED', 429))
    renderAt('K7X92MQ4')
    fireEvent.click(await screen.findByTestId('withdraw'))
    expect((await screen.findByTestId('withdraw-error')).textContent).toBe('Too many tries. Wait a little.')
  })

  it('does not refetch on window focus', async () => {
    const get = vi.spyOn(clubsApi, 'cardByCode').mockResolvedValue(card())
    renderAt('K7X92MQ4')
    await screen.findByTestId('join-club')
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise((r) => setTimeout(r, 100))
    expect(get).toHaveBeenCalledTimes(1)
  })
})
