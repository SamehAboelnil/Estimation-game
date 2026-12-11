import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ClubsScreen from '../components/clubs/ClubsScreen'
import { ApiError } from '../lib/api'
import { clubsApi } from '../lib/clubsApi'
import { NAME_A_WORDS, NAME_B_WORDS, EMBLEMS, NAME_A_COUNT, NAME_B_COUNT, EMBLEM_COUNT } from '../config/clubText'
import { card } from './fixtures/clubs'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><ClubsScreen /></MemoryRouter></QueryClientProvider>)
}

describe('word lists match the server constants', () => {
  it('has 16 + 16 words and 12 emblems', () => {
    expect(NAME_A_WORDS).toHaveLength(NAME_A_COUNT)
    expect(NAME_B_WORDS).toHaveLength(NAME_B_COUNT)
    expect(EMBLEMS).toHaveLength(EMBLEM_COUNT)
    expect([NAME_A_COUNT, NAME_B_COUNT, EMBLEM_COUNT]).toEqual([16, 16, 12])
  })
})

describe('ClubsScreen', () => {
  beforeEach(() => { vi.restoreAllMocks(); mockNavigate.mockReset() })

  it('loading shows grey rows', () => {
    vi.spyOn(clubsApi, 'list').mockReturnValue(new Promise(() => undefined))
    renderScreen()
    expect(screen.getByTestId('loading-rows').textContent).toContain('Loading')
  })

  it('error shows a sentence and Retry reloads', async () => {
    const list = vi.spyOn(clubsApi, 'list').mockRejectedValueOnce(new Error('x')).mockRejectedValueOnce(new Error('x')).mockResolvedValue({ mine: [], public: [] })
    renderScreen()
    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain('Could not load clubs.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByTestId('clubs-empty')
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('empty shows the welcome line and the Create button', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [] })
    renderScreen()
    expect((await screen.findByTestId('clubs-empty')).textContent).toMatch(/small groups of friends/)
    expect(screen.getByTestId('create-club')).toBeTruthy()
  })

  it('filled: my clubs open, public rows show Join / Ask / Asked', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({
      mine: [card({ id: 'm1', mine: 'Owner' })],
      public: [
        card({ id: 'p1', name_a: 4, name_b: 2, number: 0, join_mode: 'Public', owner_name: 'Rana', members: 12 }),
        card({ id: 'p2', join_mode: 'Request', owner_name: 'Omar' }),
        card({ id: 'p3', join_mode: 'Request', mine: 'Asked' }),
      ],
    })
    renderScreen()
    expect((await screen.findAllByTestId('my-club-row'))[0].textContent).toContain('Golden Falcons 7')
    expect(screen.getAllByTestId('find-club-row')).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ask' })).toBeTruthy()
    expect(screen.getByText('Asked')).toBeTruthy()
    fireEvent.click(screen.getByTestId('my-club-row'))
    expect(mockNavigate).toHaveBeenCalledWith('/clubs/m1')
  })

  it('Join joins at once and opens the club; Ask shows the hint once', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [card({ id: 'p1' }), card({ id: 'p2', join_mode: 'Request' })] })
    const join = vi.spyOn(clubsApi, 'join').mockResolvedValueOnce({ status: 'Joined' }).mockResolvedValueOnce({ status: 'Asked' })
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Join' }))
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/clubs/p1'))
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    expect(await screen.findByText(/owner has to say yes/)).toBeTruthy()
    expect(join).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['TOO_MANY_CLUBS', 409, 'You are already in 5 clubs, the most you can join. Leave one first.'],
    ['TOO_MANY_OWNED', 409, 'You already own 2 clubs, the most you can own. Hand one over or delete one first.'],
    ['CLUB_FULL', 409, 'This club is full.'],
    ['RATE_LIMITED', 429, 'Too many tries. Wait a little.'],
    ['NOT_FOUND', 404, 'Club not found.'],
  ])('join error %s reads as a plain sentence', async (code, status, text) => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [card()] })
    vi.spyOn(clubsApi, 'join').mockRejectedValue(new ApiError(code, code, status))
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Join' }))
    expect((await screen.findByTestId('find-row-error')).textContent).toBe(text)
  })

  it('the error sits on the tapped row, not the other one', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [card({ id: 'p1' }), card({ id: 'p2', name_a: 1 })] })
    vi.spyOn(clubsApi, 'join').mockRejectedValue(new ApiError('x', 'CLUB_FULL', 409))
    renderScreen()
    const rows = await screen.findAllByTestId('find-club-row')
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Join' }))
    const err = await screen.findByTestId('find-row-error')
    expect(err.textContent).toBe('This club is full.')
    expect(rows[1].parentElement?.contains(err)).toBe(true)
    expect(rows[0].parentElement?.contains(err)).toBe(false)
  })

  it('a filter box narrows open clubs by name words', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [card({ id: 'p1', name_a: 0, name_b: 0 }), card({ id: 'p2', name_a: 1, name_b: 2 })] })
    renderScreen()
    await screen.findAllByTestId('find-club-row')
    fireEvent.change(screen.getByTestId('club-search'), { target: { value: 'silver lio' } })
    expect(screen.getAllByTestId('find-club-row')).toHaveLength(1)
    expect(screen.getByTestId('find-club-row').textContent).toContain('Silver Lions')
    fireEvent.change(screen.getByTestId('club-search'), { target: { value: 'zzz' } })
    expect(screen.queryAllByTestId('find-club-row')).toHaveLength(0)
    expect(screen.getByTestId('search-none')).toBeTruthy()
  })

  it('Asked row offers Withdraw, which calls the server and reloads', async () => {
    const list = vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [card({ id: 'p3', join_mode: 'Request', mine: 'Asked' })] })
    const withdraw = vi.spyOn(clubsApi, 'withdraw').mockResolvedValue({ withdrawn: true })
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw' }))
    await waitFor(() => expect(withdraw).toHaveBeenCalledWith('p3'))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  })

  it('the PM word lists are in order', () => {
    expect(NAME_A_WORDS[0]).toBe('Golden')
    expect(NAME_A_WORDS[15]).toBe('Merry')
    expect(NAME_B_WORDS[0]).toBe('Falcons')
    expect(NAME_B_WORDS[15]).toBe('Oryx')
    expect(EMBLEMS.map((e) => e.name).slice(0, 2)).toEqual(['Spade', 'Heart'])
  })

  it('a code opens the join page; junk is rejected', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [] })
    renderScreen()
    fireEvent.change(await screen.findByTestId('club-code-input'), { target: { value: 'k7x9 2mq4' } })
    fireEvent.click(screen.getByTestId('club-code-open'))
    expect(mockNavigate).toHaveBeenCalledWith('/club/join/K7X92MQ4')
    fireEvent.change(screen.getByTestId('club-code-input'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByTestId('club-code-open'))
    expect(screen.getByTestId('clubs-notice').textContent).toBe('Club not found. Check the code with your friend.')
  })

  it('Create shows one suggested name; Create sends it and opens the club', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [] })
    const create = vi.spyOn(clubsApi, 'create').mockResolvedValue({ id: 'new1' })
    renderScreen()
    fireEvent.click(await screen.findByTestId('create-club'))
    expect((await screen.findByTestId('club-preview')).textContent).toBe('Golden Falcons')
    expect(screen.queryByTestId('name-editor')).toBeNull()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    fireEvent.click(screen.getByTestId('club-settings-submit'))
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name_a: 0, name_b: 0, number: 0, emblem: 0, join_mode: 'Public' }))
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/clubs/new1'))
  })

  it('Shuffle changes the suggestion', async () => {
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [] })
    renderScreen()
    fireEvent.click(await screen.findByTestId('create-club'))
    await screen.findByTestId('club-preview')
    rnd.mockReturnValue(0.99)
    fireEvent.click(screen.getByTestId('shuffle'))
    expect(screen.getByTestId('club-preview').textContent).toBe('Merry Oryx')
  })

  it('Change name reveals dropdowns with all words, a number and the 12 emblems', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [] })
    const create = vi.spyOn(clubsApi, 'create').mockResolvedValue({ id: 'n' })
    renderScreen()
    fireEvent.click(await screen.findByTestId('create-club'))
    fireEvent.click(await screen.findByTestId('change-name'))
    const first = screen.getByLabelText('First word') as HTMLSelectElement
    const second = screen.getByLabelText('Second word') as HTMLSelectElement
    expect(first.options).toHaveLength(16)
    expect(second.options).toHaveLength(16)
    expect(screen.getByRole('group', { name: 'Emblem' }).querySelectorAll('button')).toHaveLength(12)
    expect(screen.getByTestId('club-number').textContent).toBe('None')
    fireEvent.change(first, { target: { value: '3' } })
    fireEvent.change(second, { target: { value: '6' } })
    fireEvent.click(screen.getByLabelText('Number up'))
    fireEvent.click(screen.getByRole('button', { name: 'Emblem Rocket' }))
    fireEvent.click(screen.getByRole('radio', { name: /By request/ }))
    expect(screen.getByTestId('club-preview').textContent).toBe('Brave Owls 1')
    fireEvent.click(screen.getByTestId('club-settings-submit'))
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name_a: 3, name_b: 6, number: 1, emblem: 10, join_mode: 'Request' }))
  })

  it('a server error stays inside the sheet', async () => {
    vi.spyOn(clubsApi, 'list').mockResolvedValue({ mine: [], public: [] })
    vi.spyOn(clubsApi, 'create').mockRejectedValue(new ApiError('x', 'TOO_MANY_CLUBS', 409))
    renderScreen()
    fireEvent.click(await screen.findByTestId('create-club'))
    fireEvent.click(await screen.findByTestId('club-settings-submit'))
    await waitFor(() => expect(screen.getAllByRole('alert').some((e) => e.textContent?.startsWith('You are already in 5 clubs'))).toBe(true))
  })
})
