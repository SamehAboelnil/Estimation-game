import { create } from 'zustand'
import { wsClient } from '../lib/ws'
import { useUserStore } from './userStore'

export interface ChatMessage {
  id: string
  sender: string      // display name
  senderId: string    // uuid — used to determine isOwn
  text: string
  timestamp: Date
  isOwn: boolean
}

interface ChatStore {
  messages: ChatMessage[]
  unreadCount: number
  isPanelOpen: boolean

  sendMessage: (text: string) => void
  handleChatMessage: (payload: ChatMessagePayload) => void
  handleChatHistory: (payloads: ChatMessagePayload[]) => void
  openPanel: () => void
  closePanel: () => void
}

/** Shape of a ChatMessage payload as received from the server. */
interface ChatMessagePayload {
  id: string
  sender_id: string
  username: string
  text: string
  sent_at: string   // ISO-8601
}

function toMessage(p: ChatMessagePayload): ChatMessage {
  const currentUser = useUserStore.getState().user
  return {
    id: p.id,
    sender: p.username,
    senderId: p.sender_id,
    text: p.text,
    timestamp: new Date(p.sent_at),
    isOwn: currentUser?.id === p.sender_id,
  }
}

export const useChatStore = create<ChatStore>((set, _get) => ({
  messages: [],
  unreadCount: 0,
  isPanelOpen: false,

  sendMessage: (text: string) => {
    wsClient.send({ type: 'SendChatMessage', payload: { text } })
  },

  handleChatMessage: (payload: ChatMessagePayload) => {
    const msg = toMessage(payload)
    set((s) => ({
      messages: [...s.messages, msg],
      unreadCount: s.isPanelOpen ? s.unreadCount : s.unreadCount + 1,
    }))
  },

  handleChatHistory: (payloads: ChatMessagePayload[]) => {
    set({ messages: payloads.map(toMessage) })
  },

  openPanel: () => set({ isPanelOpen: true, unreadCount: 0 }),
  closePanel: () => set({ isPanelOpen: false }),
}))

// ── Global WS subscription ────────────────────────────────────────────────────
// Set up once at module load; routes ChatMessage / ChatHistory to the store.
wsClient.subscribe((msg) => {
  if (msg.type === 'ChatMessage') {
    useChatStore.getState().handleChatMessage(
      msg.payload as ChatMessagePayload
    )
  } else if (msg.type === 'ChatHistory') {
    const payload = msg.payload as { messages: ChatMessagePayload[] }
    useChatStore.getState().handleChatHistory(payload.messages)
  }
})
