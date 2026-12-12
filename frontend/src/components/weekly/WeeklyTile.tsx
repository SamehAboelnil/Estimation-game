import { useQuery } from '@tanstack/react-query'
import { Trophy } from 'lucide-react'
import { WEEKLY_TEXT, endsInAmount } from '../../config/weeklyText'
import { weeklyApi } from '../../lib/weeklyApi'
import { useAuthStore } from '../../store/authStore'
import { weeklyKey } from './WeeklyScreen'

/** Home tile: "Weekly" with "Ends in 3 d" (nothing until the page has loaded). Opens `/weekly`. */
export function WeeklyTile({ onOpen }: { onOpen: () => void }) {
  const uid = useAuthStore((s) => s.user?.id) ?? ''
  const q = useQuery({ queryKey: weeklyKey(uid), queryFn: weeklyApi.get, retry: false, staleTime: 60_000 })
  const amount = q.data ? endsInAmount(q.data.ends_at) : null
  return (
    <button
      data-testid="weekly-tile" onClick={onOpen}
      className="flex-1 rounded-xl py-4 px-2 flex items-center justify-center gap-3"
      style={{ background: '#1a1a1a', border: '1px solid #333', cursor: 'pointer' }}
    >
      <Trophy className="w-8 h-8 shrink-0" style={{ color: '#eab308' }} />
      <div className="text-left">
        <p style={{ fontSize: 17, fontFamily: 'var(--font-display)' }}>{WEEKLY_TEXT.tile}</p>
        {q.data && (
          <p data-testid="weekly-tile-line" style={{ fontSize: 12, color: '#a1a1aa' }}>
            {amount ? WEEKLY_TEXT.endsIn(amount) : WEEKLY_TEXT.ended}
          </p>
        )}
        {q.data && q.data.champions.length > 0 && (
          <p data-testid="weekly-tile-champion" className="truncate" style={{ fontSize: 12, color: '#eab308', maxWidth: 120 }}>
            {WEEKLY_TEXT.tileChampion(q.data.champions)}
          </p>
        )}
      </div>
    </button>
  )
}
