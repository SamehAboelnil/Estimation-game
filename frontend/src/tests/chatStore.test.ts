import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mock wsClient before importing the store ──────────────────────────────────

// vi.hoisted ensures these fns are available when the mock factory and module-level
// chatStore code (wsClient.subscribe at module load) run before variable declarations.
const { mockWsSend, mockWsSubscribe } = vi.hoisted(() => ({
  mockWsSend: vi.fn(),
  mockWsSubscribe: vi.fn(() => () => {}),
}))

vi.mock('../lib/ws', () => ({
  wsClient: {
    send: mockWsSend,
    subscribe: mockWsSubscribe,
  },
}))

vi.mock('../store/userStore', () => ({
  useUserStore: {
    getState: () => ({ user: { id: 'current-user-id' } }),
  },
}))

// ── Import store after mocks ───────────────────────────────────────────────────

import { useChatStore } from '../store/chatStore'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makePayload(overrides = {}) {
  return {
    id: 'msg-1',
    sender_id: 'other-user',
    username: 'Bob',
    text: 'Hey!',
    sent_at: new Date().toISOString(),
    ...overrides,
  }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('chatStore', () => {
  beforeEach(() => {
    // Reset store to initial state between tests
    useChatStore.setState({ messages: [], unreadCount: 0, isPanelOpen: false })
    vi.clearAllMocks()
  })

  it('handleChatMessage appends to messages', () => {
    useChatStore.getState().handleChatMessage(makePayload())
    expect(useChatStore.getState().messages).toHaveLength(1)
    expect(useChatStore.getState().messages[0].text).toBe('Hey!')
  })

  it('handleChatMessage increments unreadCount when panel is closed', () => {
    useChatStore.setState({ isPanelOpen: false })
    useChatStore.getState().handleChatMessage(makePayload())
    expect(useChatStore.getState().unreadCount).toBe(1)
  })

  it('handleChatMessage does NOT increment unreadCount when panel is open', () => {
    useChatStore.setState({ isPanelOpen: true })
    useChatStore.getState().handleChatMessage(makePayload())
    expect(useChatStore.getState().unreadCount).toBe(0)
  })

  it('handleChatHistory replaces messages array', () => {
    useChatStore.setState({ messages: [{ id: 'old', sender: 'X', senderId: 'x', text: 'old', timestamp: new Date(), isOwn: false }] })
    useChatStore.getState().handleChatHistory([makePayload({ id: 'new-1', text: 'new' }), makePayload({ id: 'new-2', text: 'newer' })])
    const { messages } = useChatStore.getState()
    expect(messages).toHaveLength(2)
    expect(messages[0].text).toBe('new')
  })

  it('openPanel resets unreadCount to 0', () => {
    useChatStore.setState({ unreadCount: 5, isPanelOpen: false })
    useChatStore.getState().openPanel()
    expect(useChatStore.getState().unreadCount).toBe(0)
    expect(useChatStore.getState().isPanelOpen).toBe(true)
  })

  it('sendMessage calls ws.send with correct payload', () => {
    useChatStore.getState().sendMessage('test message')
    expect(mockWsSend).toHaveBeenCalledWith({
      type: 'SendChatMessage',
      payload: { text: 'test message' },
    })
  })
})
