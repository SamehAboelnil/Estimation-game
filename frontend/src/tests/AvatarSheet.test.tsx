import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AvatarSheet } from '../components/profile/AvatarSheet'
import { avatarUrl } from '../lib/avatars'

const current = { face: 2, color: 3 }

function setup(onSave = vi.fn().mockResolvedValue(undefined)) {
  const onClose = vi.fn()
  render(<AvatarSheet current={current} onSave={onSave} onClose={onClose} />)
  return { onSave, onClose }
}

describe('AvatarSheet', () => {
  it('starts on the current avatar: preview shows it, Save is disabled, 24 faces and 8 colours with names', () => {
    setup()
    expect(screen.getByTestId('avatar-preview').getAttribute('src')).toBe(avatarUrl(current))
    expect((screen.getByTestId('avatar-save') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('avatar-face-2').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('avatar-color-3').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByRole('button', { name: /^Face \d+$/ })).toHaveLength(24)
    expect(screen.getAllByRole('button', { name: /background$/ })).toHaveLength(8)
    expect(screen.getByRole('img', { name: 'Your avatar' })).toBeTruthy()
  })

  it('picking a face and colour updates the preview and enables Save; Save sends exactly {face,color} then closes', async () => {
    const { onSave, onClose } = setup()
    fireEvent.click(screen.getByTestId('avatar-face-10'))
    fireEvent.click(screen.getByTestId('avatar-color-6'))
    expect(screen.getByTestId('avatar-preview').getAttribute('src')).toBe(avatarUrl({ face: 10, color: 6 }))
    fireEvent.click(screen.getByTestId('avatar-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onSave).toHaveBeenCalledWith({ face: 10, color: 6 })
  })

  it('a failed Save keeps the sheet open, shows the error and allows another try', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(undefined)
    const { onClose } = setup(onSave)
    fireEvent.click(screen.getByTestId('avatar-face-0'))
    fireEvent.click(screen.getByTestId('avatar-save'))
    await waitFor(() => expect(screen.getByTestId('avatar-error').textContent).toBe('Could not save. Try again.'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('avatar-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('Shuffle changes the choice within range; x and Escape close without saving', () => {
    const { onSave, onClose } = setup()
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0.99)
    fireEvent.click(screen.getByTestId('avatar-shuffle'))
    expect(screen.getByTestId('avatar-face-23').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('avatar-color-7').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByTestId('avatar-close'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onSave).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

})
