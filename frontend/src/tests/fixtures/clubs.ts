import type { ClubCard } from '../../types/generated/ClubCard'
import type { ClubPage } from '../../types/generated/ClubPage'

/** A club card for tests. */
export function card(over: Partial<ClubCard> = {}): ClubCard {
  return { id: 'c1', name_a: 0, name_b: 0, number: 7, emblem: 0, join_mode: 'Public', members: 3, owner_name: 'Ann', mine: null, ...over }
}

/** A club page for tests; the caller (id `me`) is the owner unless `mine` says otherwise. */
export function page(over: Partial<ClubPage> = {}, mine: ClubCard['mine'] = 'Owner'): ClubPage {
  return {
    card: card({ mine }),
    code: 'K7X92MQ4',
    members: [
      { user_id: 'me', username: 'Ann', is_owner: mine === 'Owner', avatar: { face: 0, color: 0 } },
      { user_id: 'u2', username: 'Bo', is_owner: false, avatar: { face: 0, color: 0 } },
    ],
    requests: [],
    tables: [],
    rank: [],
    history: [],
    ...over,
  }
}
