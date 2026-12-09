import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RulesScreen } from '../components/screens/RulesScreen'

describe('RulesScreen', () => {
  it('renders headings and the scoring table from docs/rules.md', () => {
    render(<MemoryRouter><RulesScreen /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: 'How to play' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Scoring' })).toBeTruthy()
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0)
  })
})
