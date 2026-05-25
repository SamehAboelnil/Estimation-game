import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { InviteSheet } from '../components/InviteSheet'

const mockOnClose = vi.fn()

function renderSheet(props: Partial<Parameters<typeof InviteSheet>[0]> = {}) {
  return render(
    <InviteSheet
      inviteCode="ABC-123"
      roomId="room-1"
      isOpen={true}
      onClose={mockOnClose}
      {...props}
    />
  )
}

describe('InviteSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      writable: true,
      configurable: true,
    })
  })

  it('renders invite code prominently', () => {
    renderSheet()
    expect(screen.getByText('ABC-123')).toBeTruthy()
  })

  it('copy button is always shown', () => {
    renderSheet()
    expect(screen.getByText('Copy invite link')).toBeTruthy()
  })

  it('copy button copies invite URL to clipboard', async () => {
    renderSheet()
    const copyButton = screen.getByText('Copy invite link').closest('button')!
    await act(async () => { fireEvent.click(copyButton) })
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      expect.stringContaining('/join/ABC-123')
    )
  })

  it('copy button shows Copied! then resets', async () => {
    vi.useFakeTimers()
    renderSheet()
    const copyButton = screen.getByText('Copy invite link').closest('button')!
    fireEvent.click(copyButton)
    // flush clipboard promise microtasks without advancing timers
    await act(async () => {})
    expect(screen.getByText('Copied!')).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(2001) })
    expect(screen.queryByText('Copied!')).toBeNull()
    vi.useRealTimers()
  })

  it('native share button not shown when navigator.share unavailable', () => {
    renderSheet()
    expect(screen.queryByText(/Share via WhatsApp/)).toBeNull()
  })

  it('native share button calls navigator.share with correct data', async () => {
    const mockShare = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', {
      value: mockShare, writable: true, configurable: true,
    })
    renderSheet()
    const shareButton = screen.getByText(/Share via WhatsApp/).closest('button')!
    await act(async () => { fireEvent.click(shareButton) })
    expect(mockShare).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/join/ABC-123') })
    )
  })
})
