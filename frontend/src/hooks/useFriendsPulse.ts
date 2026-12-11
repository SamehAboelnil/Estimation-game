import { useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { friendsApi } from '../lib/friendsApi'
import { friendKeys } from '../components/friends/friendKeys'
import { useAuthStore } from '../store/authStore'
import type { FriendsPulse } from '../types/generated/FriendsPulse'

/** Seconds between pulses: the heartbeat that shows me as Online, and the mailbox poll for invites. */
export const PULSE_MS = 15_000

/**
 * The friends pulse (FRIENDS1 F2): while signed in, `POST /api/friends/pulse` every 15 s, also in a background tab.
 * Returns the latest reply (`undefined` before the first). A changed request count refreshes the Friends page cache,
 * so the Home dot stays right. Errors are silent: the next pulse tries again.
 */
export function useFriendsPulse(): FriendsPulse | undefined {
  const uid = useAuthStore((s) => s.user?.id) ?? ''
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: friendKeys.pulse(uid),
    queryFn: friendsApi.pulse,
    enabled: uid !== '',
    retry: false,
    refetchInterval: PULSE_MS,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
    staleTime: 0,
    gcTime: 0,
  })
  const seen = useRef<number | null>(null)
  const requests = q.data?.requests
  useEffect(() => { seen.current = null }, [uid])
  useEffect(() => {
    if (requests === undefined) return
    if (seen.current !== null && seen.current !== requests) void qc.invalidateQueries({ queryKey: friendKeys.page(uid) })
    seen.current = requests
  }, [requests, uid, qc])
  return q.data
}
