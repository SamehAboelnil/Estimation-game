import { useEffect } from 'react'
import { wsClient } from '../lib/ws'
import type { WsMessage } from '../types/ws'
import { useGameStore } from '../store/gameStore'

/**
 * Connects to the WebSocket server when the component mounts and
 * disconnects on unmount. Dispatches incoming GameState updates to
 * the Zustand store automatically.
 */
export function useWebSocket(roomId: string, token: string): void {
  const setGameState = useGameStore((s) => s.setGameState)

  useEffect(() => {
    wsClient.connect(roomId, token)

    const unsub = wsClient.subscribe((msg: WsMessage) => {
      if (msg.type === 'GameState') {
        setGameState(msg.payload.game_state)
      }
    })

    return () => {
      unsub()
      wsClient.disconnect()
    }
  }, [roomId, token, setGameState])
}

/**
 * Subscribes to all incoming WebSocket messages without managing the
 * connection lifecycle (use `useWebSocket` for that).
 */
export function useWsMessages(handler: (msg: WsMessage) => void): void {
  useEffect(() => {
    return wsClient.subscribe(handler)
  }, [handler])
}
