import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import { ClubSettingsSheet } from '../components/clubs/ClubSettingsSheet'

function Parent({ onSubmit }: { onSubmit: () => Promise<void> }) {
  const [tick, setTick] = useState(0)
  return (
    <>
      <button data-testid="rerender" onClick={() => setTick(tick + 1)}>rerender</button>
      {/* a new object on every render, like ClubScreen passes */}
      <ClubSettingsSheet open onOpenChange={() => undefined} onSubmit={onSubmit}
        initial={{ name_a: 0, name_b: 0, number: 7, emblem: 0, join_mode: 'Public' }} />
    </>
  )
}

describe('ClubSettingsSheet', () => {
  it('shows the current name when editing', () => {
    render(<Parent onSubmit={vi.fn()} />)
    expect(screen.getByTestId('club-preview').textContent).toBe('Golden Falcons 7')
  })

  it('unsaved edits survive a parent re-render', () => {
    render(<Parent onSubmit={vi.fn()} />)
    fireEvent.click(screen.getByTestId('change-name'))
    fireEvent.change(screen.getByLabelText('First word'), { target: { value: '5' } })
    expect(screen.getByTestId('club-preview').textContent).toBe('Bright Falcons 7')
    fireEvent.click(screen.getByTestId('rerender'))
    expect(screen.getByTestId('club-preview').textContent).toBe('Bright Falcons 7')
  })
})
