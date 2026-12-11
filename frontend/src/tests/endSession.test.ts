import { it, expect } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { endLocalSession } from '../lib/endSession'
import { REMEMBERED_ROOM_KEY, useRoomStore } from '../store/roomStore'

it('endLocalSession forgets the remembered room, resets the room store and empties the query cache', () => {
  localStorage.setItem(REMEMBERED_ROOM_KEY, JSON.stringify({ roomId: 'r', userId: 'u', at: Date.now() }))
  const qc = new QueryClient()
  qc.setQueryData(['friends'], [1])
  endLocalSession(qc)
  expect(localStorage.getItem(REMEMBERED_ROOM_KEY)).toBeNull()
  expect(qc.getQueryData(['friends'])).toBeUndefined()
  expect(useRoomStore.getState().phase).toBe('idle')
})
