import { useTableStore } from '../store/tableStore'
import { LocalTransport } from '../transport/LocalTransport'
import { saveRecord } from './samehHistory'

/** Starts a fresh offline game (one human at seat 0 vs three bots) on the table store (D30). */
export function startOfflineGame(username: string): void {
  useTableStore.getState().connect(new LocalTransport({ username, onRecord: saveRecord }))
}
