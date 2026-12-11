import { useState } from 'react'
import { CLUB_TEXT } from '../../config/clubText'
import { useCopy } from '../../lib/clipboard'
import type { ClubPage } from '../../types/generated/ClubPage'
import type { ClubPerson } from '../../types/generated/ClubPerson'
import type { MemberAction } from '../../types/generated/MemberAction'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { MENU_ITEM_CLASS, MENU_STYLE, menuItemStyle } from './clubUi'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  page: ClubPage
  /** The signed-in user's id. */
  meId: string | undefined
  /** Plain actions the owner can start (approve / decline run at once; the rest ask first). */
  onAction: (person: ClubPerson, action: MemberAction) => void
  /** Link people can open to join with the code. */
  inviteLink: string
  /** Error of the last owner action, shown inside the sheet. */
  error?: string | null
}

const quiet = { fontSize: 12, color: '#a1a1aa' } as const

/** Sheet with the people, the invite block, and (for the owner) requests and per-person actions. */
export function MembersSheet({ open, onOpenChange, page, meId, onAction, inviteLink, error }: Props) {
  const isOwner = page.card.mine === 'Owner'
  const { status, copy } = useCopy()
  const { status: linkStatus, copy: copyLink } = useCopy()
  const [shared, setShared] = useState(false)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const share = async () => {
    try {
      await navigator.share({ text: CLUB_TEXT.shareText(inviteLink), url: inviteLink })
      setShared(true)
    } catch (e) {
      // The player closed the sheet: nothing to copy and nothing to flash.
      if (e instanceof DOMException && e.name === 'AbortError') return
      await copyLink(inviteLink)
      setShared(true)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom" data-testid="members-sheet"
        className="max-h-[85%] overflow-y-auto gap-0 p-4 max-w-xl mx-auto sm:rounded-t-2xl"
        style={{ background: '#141414', color: '#e4e4e7', borderTop: '1px solid #333' }}
      >
        <SheetTitle style={{ fontFamily: "'Cinzel', serif", fontSize: 18 }}>
          {CLUB_TEXT.membersTitle} ({page.members.length})
        </SheetTitle>
        <SheetDescription className="sr-only">{CLUB_TEXT.membersTitle}</SheetDescription>

        {error && <p role="alert" data-testid="members-error" className="mt-3" style={{ color: '#f87171', fontSize: 13 }}>{error}</p>}

        {isOwner && page.requests.length > 0 && (
          <div data-testid="requests" className="mt-4 flex flex-col gap-2">
            <p style={quiet}>{CLUB_TEXT.requestLine}</p>
            <h3 style={{ fontSize: 12, color: '#888', letterSpacing: 2 }}>{CLUB_TEXT.askingToJoin}</h3>
            {page.requests.map((p) => (
              <div key={p.user_id} className="flex items-center justify-between gap-2" style={{ minHeight: 48 }}>
                <span className="truncate">{p.username}</span>
                <div className="flex gap-2">
                  <button onClick={() => onAction(p, 'approve')} className="px-3 rounded-lg" style={{ minHeight: 44, background: '#22c55e', color: '#fff' }}>
                    {CLUB_TEXT.sayYes}
                  </button>
                  <button onClick={() => onAction(p, 'decline')} className="px-3 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>
                    {CLUB_TEXT.sayNo}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <ul className="mt-4 flex flex-col" data-testid="member-list">
          {page.members.map((p) => (
            <li key={p.user_id} className="flex items-center justify-between gap-2" style={{ minHeight: 48, borderBottom: '1px solid #222' }}>
              <span className="truncate">
                {p.username}{p.user_id === meId ? ` (${CLUB_TEXT.you})` : ''}
              </span>
              <span className="flex items-center gap-1">
                {p.is_owner && <span style={{ fontSize: 12, color: '#eab308' }}>{CLUB_TEXT.owner}</span>}
                {isOwner && !p.is_owner && p.user_id !== meId && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={CLUB_TEXT.moreFor(p.username)}
                      className="w-11 h-11 rounded-lg" style={{ color: '#a1a1aa' }}
                    >
                      ⋯
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" style={MENU_STYLE}>
                      <DropdownMenuItem className={MENU_ITEM_CLASS} style={menuItemStyle()} onSelect={() => onAction(p, 'make_owner')}>{CLUB_TEXT.makeOwner}</DropdownMenuItem>
                      <DropdownMenuItem className={MENU_ITEM_CLASS} style={menuItemStyle(true)} onSelect={() => onAction(p, 'remove')}>{CLUB_TEXT.removeFromClub}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex flex-col gap-2">
          <h3 style={{ fontSize: 12, color: '#888', letterSpacing: 2 }}>{CLUB_TEXT.inviteFriends}</h3>
          <div className="flex items-center justify-between gap-2">
            <span data-testid="invite-code" style={{ letterSpacing: 2, fontSize: 16 }}>{page.code}</span>
            <div className="flex gap-2">
              <button
                data-testid="copy-code" onClick={() => void copy(page.code)}
                className="px-3 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}
              >
                {status === 'idle' ? CLUB_TEXT.copy : CLUB_TEXT.copied}
              </button>
              {canShare ? (
                <button onClick={() => void share()} className="px-3 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>
                  {shared ? CLUB_TEXT.copied : CLUB_TEXT.share}
                </button>
              ) : (
                <button data-testid="copy-link" onClick={() => void copyLink(inviteLink)} className="px-3 rounded-lg" style={{ minHeight: 44, background: '#222', border: '1px solid #333' }}>
                  {linkStatus === 'idle' ? CLUB_TEXT.copyLink : CLUB_TEXT.copied}
                </button>
              )}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
