import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { TableShell } from '../components/TableShell'
import { SeatPicture } from '../components/Avatar3dLazy'
import { useSettingsStore, DEFAULT_SETTINGS } from '../store/settingsStore'
import { useAvatar3dHealth } from '../lib/avatar3dHealth'
import { resetWebglCheck } from '../lib/webgl'
import { useTableStore } from '../store/tableStore'
import { makeRoom, makeView, seedTable } from './fixtures/views'

const loaded = vi.hoisted(() => ({ count: 0 }))
vi.mock('../components/ChatPanel', () => ({ ChatPanel: () => <i data-testid="chat" /> }))
vi.mock('../components/avatar3d/SeatStage', () => {
  loaded.count += 1
  return {
    SeatStage: () => <i data-testid="seat-stage" />,
    SeatBust: ({ look, action }: { look: { headwear: string }; action: string }) => <i data-testid="seat-bust" data-headwear={look.headwear} data-action={action} />,
  }
})
vi.mock('../components/avatar3d/AvatarScene', () => ({ AvatarScene: () => <i data-testid="avatar-scene" /> }))
const playing = { type: 'Playing', payload: { turn: 0 } } as const
const fallback = <i data-testid="fallback-2d" />

function withWebgl(on: boolean): void {
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', { value: () => (on ? {} : null), configurable: true })
  resetWebglCheck()
}

beforeEach(() => {
  loaded.count = 0
  useTableStore.getState().disconnect()
  useSettingsStore.setState({ ...DEFAULT_SETTINGS })
  useAvatar3dHealth.getState().reset()
})
afterEach(() => withWebgl(false))

describe('3D avatars are opt-in at run time', () => {
  it('never loads the three.js chunk when WebGL is missing', async () => {
    withWebgl(false)
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.queryByTestId('seat-stage')).toBeNull()
    expect(loaded.count).toBe(0)
  })

  it('never loads the three.js chunk when the setting is 2D', async () => {
    withWebgl(true)
    useSettingsStore.setState({ avatars: '2d' })
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    expect(screen.queryByTestId('seat-stage')).toBeNull()
    expect(loaded.count).toBe(0)
  })

  it('draws one shared canvas and a bust per human seat when WebGL exists and the setting is 3D', async () => {
    withWebgl(true)
    await seedTable(makeView(playing), makeRoom('InProgress'))
    render(<TableShell testId="t" />)
    await waitFor(() => expect(screen.getByTestId('seat-stage')).toBeTruthy())
    expect(screen.getAllByTestId('seat-stage')).toHaveLength(1)
    expect(loaded.count).toBe(1)
  })
})

describe('SeatPicture', () => {
  it('draws the bust once the 3D chunk has loaded', async () => {
    render(<SeatPicture seat={0} choice={{ face: 0, color: 0 }} fallback={fallback} />)
    await waitFor(() => expect(screen.getByTestId('seat-bust')).toBeTruthy())
  })

  it('celebrates when the trick count rises and does nothing under reduced motion', async () => {
    const { rerender } = render(<SeatPicture seat={1} choice={{ face: 0, color: 0 }} tricks={0} fallback={fallback} />)
    await waitFor(() => expect(screen.getByTestId('seat-bust').getAttribute('data-action')).toBe('idle'))
    rerender(<SeatPicture seat={1} choice={{ face: 0, color: 0 }} tricks={1} fallback={fallback} />)
    await waitFor(() => expect(screen.getByTestId('seat-bust').getAttribute('data-action')).toBe('celebrate'))
  })

  it('stays idle under reduced motion', async () => {
    useSettingsStore.setState({ reduceMotion: true })
    const { rerender } = render(<SeatPicture seat={1} choice={{ face: 0, color: 0 }} tricks={0} fallback={fallback} />)
    await waitFor(() => expect(screen.getByTestId('seat-bust')).toBeTruthy())
    rerender(<SeatPicture seat={1} choice={{ face: 0, color: 0 }} tricks={1} fallback={fallback} />)
    expect(screen.getByTestId('seat-bust').getAttribute('data-action')).toBe('idle')
  })
})