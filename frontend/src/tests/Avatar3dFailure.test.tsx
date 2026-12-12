import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { SeatPicture } from '../components/Avatar3dLazy'
import { useAvatar3dHealth } from '../lib/avatar3dHealth'

vi.mock('../components/avatar3d/SeatStage', () => {
  throw new Error('chunk failed to load')
})

beforeEach(() => {
  useAvatar3dHealth.getState().reset()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('a failed 3D chunk', () => {
  it('falls back to the 2D picture and marks 3D broken for the session', async () => {
    render(<SeatPicture seat={0} choice={{ face: 0, color: 0 }} fallback={<i data-testid="fallback-2d" />} />)
    await waitFor(() => expect(useAvatar3dHealth.getState().broken).toBe(true))
    expect(screen.getByTestId('fallback-2d')).toBeTruthy()
  })
})