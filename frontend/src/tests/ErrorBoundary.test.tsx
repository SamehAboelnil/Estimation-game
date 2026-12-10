import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ErrorBoundary } from '../components/ErrorBoundary'

function Boom(): never {
  throw new Error('boom')
}

describe('ErrorBoundary', () => {
  it('renders children when nothing throws', () => {
    render(<ErrorBoundary><div data-testid="ok" /></ErrorBoundary>)
    expect(screen.getByTestId('ok')).toBeTruthy()
  })

  it('shows Something went wrong with working Reload and Home buttons when a child throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onReload = vi.fn()
    const onHome = vi.fn()
    render(<ErrorBoundary onReload={onReload} onHome={onHome}><Boom /></ErrorBoundary>)
    expect(screen.getByTestId('error-boundary').textContent).toContain('Something went wrong')
    fireEvent.click(screen.getByTestId('error-reload'))
    fireEvent.click(screen.getByTestId('error-home'))
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(onHome).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })
})
