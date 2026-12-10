import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { SessionGate } from '../components/SessionGate'
import { useAuthStore } from '../store/authStore'
import { SESSION_TEXT } from '../config/sessionText'

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

function renderGate() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="*" element={<SessionGate><div data-testid="child">app</div></SessionGate>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const loadFromStorage = vi.fn(async () => {})

describe('SessionGate', () => {
  beforeEach(() => {
    loadFromStorage.mockClear()
    useAuthStore.setState({ user: null, sessionReady: true, sessionUnreachable: false, loadFromStorage })
  })

  it('renders a spinner until the session is resolved', () => {
    useAuthStore.setState({ sessionReady: false })
    renderGate()
    expect(screen.getByTestId('session-loading')).toBeTruthy()
    expect(screen.queryByTestId('child')).toBeNull()
  })

  it('renders children once ready', () => {
    renderGate()
    expect(screen.getByTestId('child')).toBeTruthy()
  })

  it('unreachable screen offers retry and Play offline (D30)', () => {
    useAuthStore.setState({ sessionUnreachable: true })
    renderGate()
    expect(screen.getByTestId('session-unreachable')).toBeTruthy()
    fireEvent.click(screen.getByText(SESSION_TEXT.retry))
    expect(loadFromStorage).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText(SESSION_TEXT.playOffline))
    expect(screen.getByTestId('where').textContent).toBe('/offline')
  })
})
