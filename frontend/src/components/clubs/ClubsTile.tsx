import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { CLUB_TEXT } from '../../config/clubText'
import { clubsApi } from '../../lib/clubsApi'
import { clubKeys, useKeyUserId } from './clubKeys'

/** Home tile: "Clubs" with "N clubs" or "Create one" (nothing while the count is unknown). Opens the clubs page. */
export function ClubsTile({ onOpen }: { onOpen: () => void }) {
  const uid = useKeyUserId()
  const list = useQuery({ queryKey: clubKeys.list(uid), queryFn: clubsApi.list, retry: false, staleTime: 30_000 })
  const count = list.data?.mine.length
  return (
    <button
      data-testid="clubs-tile" onClick={onOpen}
      className="flex-1 rounded-xl py-4 px-2 flex items-center justify-center gap-3"
      style={{ background: '#1a1a1a', border: '1px solid #333', cursor: 'pointer' }}
    >
      <Users className="w-8 h-8 shrink-0" style={{ color: '#a78bfa' }} />
      <div className="text-left">
        <p style={{ fontSize: 17, fontFamily: 'var(--font-display)' }}>{CLUB_TEXT.clubsTitle}</p>
        {count !== undefined && (
          <p data-testid="clubs-tile-line" style={{ fontSize: 12, color: '#a1a1aa' }}>
            {count === 0 ? CLUB_TEXT.createOne : CLUB_TEXT.clubCount(count)}
          </p>
        )}
      </div>
    </button>
  )
}
