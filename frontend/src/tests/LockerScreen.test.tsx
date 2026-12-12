import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import LockerScreen, { shopItemFor } from '../components/screens/LockerScreen'
import { HomeScreen } from '../components/screens/HomeScreen'
import App from '../App'
import { useAuthStore } from '../store/authStore'
import type { StoreItem } from '../lib/api'

const flag = vi.hoisted(() => ({ on: true }))
vi.mock('../config/features', () => ({ get UNWIRED_UI() { return flag.on } }))
const mockItems = vi.hoisted(() => vi.fn())
vi.mock('../lib/api', async (importActual) => {
  const actual = await importActual<typeof import('../lib/api')>()
  return { ...actual, api: { ...actual.api, store: { ...actual.api.store, items: mockItems } } }
})
const mockSave = vi.hoisted(() => vi.fn())
vi.mock('../lib/avatarSave', () => ({ saveMyAvatar: mockSave }))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => <i /> }))

const frame: StoreItem = { id: 'f1', name: 'Gold Avatar Frame', type: 'avatar_item', price_coins: 1000, price_usd: null, metadata: { frame: 'gold' } }
const shisha: StoreItem = { id: 's1', name: 'Shisha', type: 'avatar_item', price_coins: 750, price_usd: null, metadata: { accessory: 'shisha' } }

function renderLocker(owned?: ReadonlySet<'shisha' | 'tea'>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}><MemoryRouter><LockerScreen owned={owned} /></MemoryRouter></QueryClientProvider>,
  )
}

beforeEach(() => {
  flag.on = true
  mockItems.mockReset().mockResolvedValue([frame])
  mockSave.mockReset().mockResolvedValue(undefined)
  useAuthStore.setState({ user: { id: '00112233-4455-6677-8899-aabbccddeeff', username: 'Sam', coins: 1234, avatar: { face: 2, color: 1 } } as never })
})

describe('shopItemFor', () => {
  it('finds an avatar item by its accessory metadata only', () => {
    expect(shopItemFor([frame, shisha], 'shisha')).toBe(shisha)
    expect(shopItemFor([frame], 'shisha')).toBeNull()
    expect(shopItemFor([{ ...shisha, type: 'background' }], 'shisha')).toBeNull()
  })
})

describe('LockerScreen', () => {
  it('shows every accessory as Coming soon and disabled when the shop does not sell it', async () => {
    renderLocker()
    for (const id of ['shisha', 'cigar', 'tea', 'misbaha', 'sunglasses', 'chain']) {
      expect(screen.getByTestId(`locker-acc-${id}-status`).textContent).toBe('Coming soon')
      expect((screen.getByTestId(`locker-acc-${id}`) as HTMLButtonElement).disabled).toBe(true)
    }
    await waitFor(() => expect(mockItems).toHaveBeenCalled())
  })

  it('shows the existing shop price ("N coins") for a catalogue item that is not owned; the card opens the shop and never equips', async () => {
    mockItems.mockResolvedValue([shisha, { ...shisha, id: 'c1', price_coins: 1500, metadata: { accessory: 'cigar' } }, { ...shisha, id: 'u1', price_coins: null, metadata: { accessory: 'tea' } }])
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/locker']}>
          <Routes><Route path="/locker" element={<LockerScreen />} /><Route path="/store" element={<p data-testid="shop-page">shop</p>} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('locker-acc-shisha-status').textContent).toBe('750 coins'))
    expect(screen.getByTestId('locker-acc-cigar-status').textContent).toBe('1,500 coins')
    expect(screen.getByTestId('locker-acc-tea-status').textContent).toBe('In the shop')
    expect(screen.getByTestId('locker-acc-misbaha-status').textContent).toBe('Coming soon')
    expect(screen.getByTestId('locker-acc-shisha').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByTestId('locker-acc-shisha'))
    expect(screen.getByTestId('shop-page')).toBeTruthy()
    expect(mockSave).not.toHaveBeenCalled()
  })

  it('draws the majlis picture behind the stage and one picture card per accessory, in three columns, with a gold tick on the equipped one', async () => {
    mockItems.mockResolvedValue([shisha])
    renderLocker(new Set(['shisha']))
    const stage = screen.getByTestId('locker-stage')
    expect(within(stage).getByTestId('majlis-art').getAttribute('style')).toContain('/art/majlis.webp')
    await waitFor(() => expect(screen.getByTestId('locker-acc-shisha-status').textContent).toBe('Owned'))
    const card = screen.getByTestId('locker-acc-shisha')
    expect(card.parentElement?.className).toContain('grid-cols-3')
    expect(card.querySelector('img')?.getAttribute('src')).toBe('/art/shisha.webp')
    expect(card.textContent).toContain('Shisha')
    expect(card.querySelector('svg')).toBeNull()
    fireEvent.click(card)
    expect(screen.getByTestId('locker-acc-shisha-status').textContent).toBe('Equipped')
    expect(card.querySelector('svg')).not.toBeNull()
  })

  it('equips an owned catalogue item, keeping one item per hand', async () => {
    mockItems.mockResolvedValue([shisha, { ...shisha, id: 't1', metadata: { accessory: 'tea' } }])
    renderLocker(new Set(['shisha', 'tea']))
    await waitFor(() => expect(screen.getByTestId('locker-acc-shisha-status').textContent).toBe('Owned'))
    fireEvent.click(screen.getByTestId('locker-acc-shisha'))
    expect(screen.getByTestId('locker-acc-shisha-status').textContent).toBe('Equipped')
    expect((screen.getByTestId('locker-action-shisha') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByTestId('locker-acc-shisha'))
    expect(screen.getByTestId('locker-acc-shisha-status').textContent).toBe('Owned')
  })

  it('saves only face and colour through the existing path', async () => {
    renderLocker()
    expect((screen.getByTestId('locker-save') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('locker-face-9'))
    fireEvent.click(screen.getByTestId('locker-color-4'))
    fireEvent.click(screen.getByTestId('locker-save'))
    await waitFor(() => expect(mockSave).toHaveBeenCalledWith({ face: 9, color: 4 }))
    await waitFor(() => expect(screen.getByTestId('locker-note').textContent).toBe('Avatar saved'))
  })

  it('shows a plain error when saving fails', async () => {
    mockSave.mockRejectedValue(new Error('x'))
    renderLocker()
    fireEvent.click(screen.getByTestId('locker-face-9'))
    fireEvent.click(screen.getByTestId('locker-save'))
    await waitFor(() => expect(screen.getByTestId('locker-note').textContent).toBe('Could not save. Try again.'))
  })

  it('falls back to the 2D portrait when WebGL is missing', () => {
    renderLocker()
    expect(screen.getByTestId('locker-portrait')).toBeTruthy()
    expect(screen.getByTestId('locker-no-webgl')).toBeTruthy()
  })
})

describe('the flag', () => {
  it('Home shows the majlis behind the avatar with the flag OFF (D79); it opens nothing', () => {
    flag.on = false
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HomeScreen /></MemoryRouter></QueryClientProvider>)
    const panel = screen.getByTestId('home-avatar-panel')
    expect(within(panel).getByTestId('majlis-art').getAttribute('style')).toContain('/art/majlis.webp')
    expect(within(panel).getByTestId('home-portrait')).toBeTruthy()
    expect(panel.querySelector('button, a')).toBeNull()
  })

  const home = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HomeScreen /></MemoryRouter></QueryClientProvider>)

  it('adds a Locker link on Home only when on', () => {
    flag.on = false
    const off = home()
    expect(screen.queryByText('Locker')).toBeNull()
    off.unmount()
    flag.on = true
    home()
    expect(screen.getByText('Locker')).toBeTruthy()
  })

  it('does not register /locker when off', () => {
    flag.on = false
    window.history.pushState({}, '', '/locker')
    render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>)
    expect(screen.queryByTestId('locker-page')).toBeNull()
    window.history.pushState({}, '', '/')
  })
})