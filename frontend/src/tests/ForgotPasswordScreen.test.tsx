import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ForgotPasswordScreen } from '../components/screens/ForgotPasswordScreen'

describe('ForgotPasswordScreen', () => {
  it('says plainly that reset is not available and never claims a link was sent', () => {
    const onBack = vi.fn()
    render(<ForgotPasswordScreen onBack={onBack} />)
    expect(screen.getByTestId('reset-unavailable').textContent).toBe('Password reset by email is not available yet.')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.body.textContent).not.toMatch(/sent|inbox/i)
    fireEvent.click(screen.getByRole('button', { name: 'BACK TO LOGIN' }))
    expect(onBack).toHaveBeenCalled()
  })
})
