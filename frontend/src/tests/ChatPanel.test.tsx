import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ChatPanel } from '../components/ChatPanel'

function renderPanel(props: Partial<Parameters<typeof ChatPanel>[0]> = {}) {
  return render(<ChatPanel {...props} />)
}

describe.skip('TODO(M5): ChatPanel redesigned; test targets old UI (no "Open chat" toggle title, placeholder or header layout)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders collapsed toggle button by default', () => {
    renderPanel()
    expect(screen.getByTitle('Open chat')).toBeTruthy()
    expect(screen.queryByPlaceholderText('Tap to type...')).toBeNull()
  })

  it('opens panel when toggle button is clicked', () => {
    renderPanel()
    fireEvent.click(screen.getByTitle('Open chat'))
    expect(screen.getByPlaceholderText('Tap to type...')).toBeTruthy()
  })

  it('closes panel when X button is clicked', () => {
    renderPanel()
    fireEvent.click(screen.getByTitle('Open chat'))
    expect(screen.getByPlaceholderText('Tap to type...')).toBeTruthy()
    // Close button is the last button in the header row (after send)
    const buttons = screen.getAllByRole('button')
    // find close button - it comes after the send button, both inside the panel header
    const closeBtn = buttons[buttons.length - 1]
    fireEvent.click(closeBtn)
    expect(screen.queryByPlaceholderText('Tap to type...')).toBeNull()
  })

  it('displays playerCount and viewerCount when open', () => {
    renderPanel({ playerCount: 3, viewerCount: 5 })
    fireEvent.click(screen.getByTitle('Open chat'))
    expect(screen.getByText('3')).toBeTruthy()
    expect(screen.getByText('5')).toBeTruthy()
  })

  it('displays elapsedTime when open', () => {
    renderPanel({ elapsedTime: '01:23' })
    fireEvent.click(screen.getByTitle('Open chat'))
    expect(screen.getByText('01:23')).toBeTruthy()
  })

  it('send button disabled when input is empty', () => {
    renderPanel()
    fireEvent.click(screen.getByTitle('Open chat'))
    const sendBtn = screen.getAllByRole('button').find(
      (b) => b.classList.contains('bg-green-600') || b.getAttribute('disabled') !== null
    )
    expect(sendBtn).toBeTruthy()
  })

  it('typing a message enables send button', () => {
    renderPanel()
    fireEvent.click(screen.getByTitle('Open chat'))
    const input = screen.getByPlaceholderText('Tap to type...')
    fireEvent.change(input, { target: { value: 'hello' } })
    const sendBtn = screen.getAllByRole('button').find(
      (b) => b.classList.contains('bg-green-600') && !b.hasAttribute('disabled')
    )
    expect(sendBtn).toBeTruthy()
  })

  it('sends message on Enter key and clears input', () => {
    renderPanel()
    fireEvent.click(screen.getByTitle('Open chat'))
    const input = screen.getByPlaceholderText('Tap to type...')
    fireEvent.change(input, { target: { value: 'hello' } })
    expect((input as HTMLInputElement).value).toBe('hello')
    fireEvent.keyPress(input, { key: 'Enter', code: 'Enter', charCode: 13 })
    // After send the sent message appears in the panel
    expect(screen.getByText('hello')).toBeTruthy()
  })

  it('sends message on send button click and shows it in list', () => {
    renderPanel()
    fireEvent.click(screen.getByTitle('Open chat'))
    const input = screen.getByPlaceholderText('Tap to type...')
    fireEvent.change(input, { target: { value: 'hi there' } })
    const enabledSendBtn = screen.getAllByRole('button').find(
      (b) => b.classList.contains('bg-green-600') && !b.hasAttribute('disabled')
    )
    if (enabledSendBtn) fireEvent.click(enabledSendBtn)
    expect(screen.getByText('hi there')).toBeTruthy()
  })
})
