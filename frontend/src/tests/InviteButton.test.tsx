import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { InviteButton } from '../components/InviteButton'

const URL_ = 'https://play.example/join/r1'

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share')
  Reflect.deleteProperty(navigator, 'clipboard')
  vi.restoreAllMocks()
})

describe('InviteButton', () => {
  it('opens the device share sheet where there is one, and shows no menu', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    render(<InviteButton message="Join my game" url={URL_} />)
    fireEvent.click(screen.getByTestId('invite-button'))
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: 'Join my game', url: URL_ })))
    expect(screen.queryByTestId('invite-menu')).toBeNull()
  })

  it('a cancelled share shows nothing', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('x', 'AbortError'))
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    render(<InviteButton message="m" url={URL_} />)
    fireEvent.click(screen.getByTestId('invite-button'))
    await waitFor(() => expect(share).toHaveBeenCalled())
    expect(screen.queryByTestId('invite-menu')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('without a share sheet it shows WhatsApp, Email and Copy link with the link in each', () => {
    render(<InviteButton message="Join my game" url={URL_} />)
    expect(screen.queryByTestId('invite-menu')).toBeNull()
    fireEvent.click(screen.getByTestId('invite-button'))
    const text = encodeURIComponent(`Join my game ${URL_}`)
    expect(screen.getByTestId('invite-whatsapp').getAttribute('href')).toBe(`https://wa.me/?text=${text}`)
    expect(screen.getByTestId('invite-email').getAttribute('href')).toContain(`mailto:?subject=`)
    expect(screen.getByTestId('invite-email').getAttribute('href')).toContain(`body=${text}`)
    expect(screen.getByTestId('invite-copy').textContent).toBe('Copy link')
  })

  it('Copy link copies the link and says so', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    render(<InviteButton message="m" url={URL_} />)
    fireEvent.click(screen.getByTestId('invite-button'))
    fireEvent.click(screen.getByTestId('invite-copy'))
    await waitFor(() => expect(screen.getByTestId('invite-copy').textContent).toBe('Link copied'))
    expect(write).toHaveBeenCalledWith(URL_)
  })

  it('a failed copy shows the link to press and hold', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('no')) }, configurable: true })
    Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true })
    render(<InviteButton message="m" url={URL_} />)
    fireEvent.click(screen.getByTestId('invite-button'))
    fireEvent.click(screen.getByTestId('invite-copy'))
    expect((await screen.findByTestId('invite-manual')).textContent).toContain('Could not copy. Press and hold the link.')
  })
})
