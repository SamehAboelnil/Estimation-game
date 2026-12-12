import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SAMEH_TEXT as T } from '../../config/samehText'
import {
  loadFileGames,
  localDate,
  loadHistory,
  mergeGames,
  summarize,
  toJsonl,
} from '../../lib/samehHistory'
import type { Action } from '../../types/generated/Action'
import type { Card } from '../../types/generated/Card'
import type { GameRecord } from '../../types/generated/GameRecord'
import type { Outcome } from '../../types/generated/Outcome'
import type { RoundRecord } from '../../types/generated/RoundRecord'
import type { Trump } from '../../types/generated/Trump'

const SUIT: Record<Card['suit'], string> = { Spades: '♠', Hearts: '♥', Diamonds: '♦', Clubs: '♣' }
const TRUMP: Record<Trump, string> = { Spades: '♠', Hearts: '♥', Diamonds: '♦', Clubs: '♣', NoTrump: 'NT' }
const RANK: Record<Card['rank'], string> = {
  Two: '2', Three: '3', Four: '4', Five: '5', Six: '6', Seven: '7', Eight: '8', Nine: '9', Ten: '10',
  Jack: 'J', Queen: 'Q', King: 'K', Ace: 'A',
}
const OUTCOME_TEXT: Record<Outcome, string> = {
  Unfinished: T.unfinished, Win: T.win, Tie: T.tie, Loss: T.loss,
}

const cardText = (c: Card): string => `${RANK[c.rank]}${SUIT[c.suit]}`

function actionText(a: Action): string {
  switch (a.type) {
    case 'DashDecision': return a.payload.dash ? 'Dash' : 'Continue'
    case 'Call': return `Call ${a.payload.call.num}${TRUMP[a.payload.call.trump]}`
    case 'Pass': return 'Pass'
    case 'Confirm': return 'Confirm'
    case 'Raise': return `Raise ${a.payload.num}`
    case 'Estimate': return `Estimate ${a.payload.num}`
    case 'Play': return cardText(a.payload.card)
  }
}

function RoundRow({ r, seat }: { r: RoundRecord; seat: number }) {
  const mine = r.result?.players.find((p) => p.seat === seat)
  return (
    <div data-testid={`sameh-round-${r.round}`} className="py-2 border-t border-white/10 text-sm">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="font-semibold">{T.round} {r.round}</span>
        <span>{T.trump}: {r.trump === null ? '–' : TRUMP[r.trump]}</span>
        {r.result === null ? (
          <span>{T.void}</span>
        ) : (
          <>
            {r.result.saaydeh && <span data-testid="sameh-saaydeh">{T.saaydeh}</span>}
            <span>{T.promise}: {mine?.estimate ?? '–'}</span>
            <span>{T.tricks}: {mine?.tricks ?? '–'}</span>
            <span>{T.points}: {mine?.total ?? '–'}</span>
          </>
        )}
      </div>
      <div className="text-gray-300">{T.hand}: {r.hand.map(cardText).join(' ')}</div>
      <div className="text-gray-400">{T.actions}: {r.actions.map(actionText).join(', ') || '–'}</div>
    </div>
  )
}

function GameRow({ g }: { g: GameRecord }) {
  const [open, setOpen] = useState(false)
  const scores = g.final_result?.scores
  return (
    <div data-testid={`sameh-game-${g.id}`} className="bg-white/5 rounded-xl px-4 py-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="w-full text-left flex flex-wrap gap-x-4 gap-y-1 items-center" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
        <span>{localDate(g.date)}</span>
        <span>{g.source === 'Online' ? T.online : T.offline}</span>
        <span className="font-semibold">{OUTCOME_TEXT[g.outcome]}</span>
        {scores !== undefined && (
          <span>
            {scores[g.seat] ?? '–'} <span className="text-gray-400">({scores.filter((_, i) => i !== g.seat).join(', ')})</span>
          </span>
        )}
        {scores === undefined && <span className="text-gray-400">{g.rounds.length}/18</span>}
      </button>
      {open && g.rounds.map((r) => <RoundRow key={r.round} r={r} seat={g.seat} />)}
    </div>
  )
}

function download(games: GameRecord[]): void {
  const url = URL.createObjectURL(new Blob([toJsonl(games)], { type: 'application/x-ndjson' }))
  const a = document.createElement('a')
  a.href = url
  a.download = T.exportFile
  a.click()
  URL.revokeObjectURL(url)
}

/** `/sameh`: SamehTheBot's games, offline (this browser) and online/offline from the dev file when available. */
export function SamehScreen() {
  const navigate = useNavigate()
  const [state, setState] = useState<
    { s: 'loading' } | { s: 'error' } | { s: 'ready'; games: GameRecord[]; dropped: ReturnType<typeof loadHistory>['dropped'] }
  >({ s: 'loading' })

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const h = loadHistory()
        const file = await loadFileGames()
        if (live) setState({ s: 'ready', games: mergeGames(h.games, file), dropped: h.dropped })
      } catch {
        if (live) setState({ s: 'error' })
      }
    })()
    return () => { live = false }
  }, [])

  const sum = state.s === 'ready' ? summarize(state.games, state.dropped) : null
  return (
    <div className="min-h-app bg-blue-950 text-white px-4 py-6 flex flex-col items-center" style={{ fontFamily: 'var(--font-display)' }}>
      <div className="w-full max-w-xl flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl">{T.title} <span className="text-gray-400 text-base">{T.subtitle}</span></h1>
          <button data-testid="sameh-back" onClick={() => navigate(-1)} className="px-4 py-2 rounded-lg bg-gray-700">{T.back}</button>
        </div>
        {state.s === 'loading' && <p data-testid="sameh-loading">{T.loading}</p>}
        {state.s === 'error' && <p data-testid="sameh-error">{T.error}</p>}
        {state.s === 'ready' && sum !== null && (
          state.games.length === 0 && sum.played === 0 && sum.unfinished === 0 ? (
            <p data-testid="sameh-empty" className="text-gray-300">{T.empty}</p>
          ) : (
            <>
              <p data-testid="sameh-summary">
                Played {sum.played}, won {sum.won}, shared {sum.shared}, lost {sum.lost}
              </p>
              <p data-testid="sameh-unfinished" className="text-gray-400 text-sm">Unfinished {sum.unfinished}</p>
              <button data-testid="sameh-export" onClick={() => download(state.games)} className="self-start px-4 py-2 rounded-lg bg-green-700">{T.export}</button>
              <div className="flex flex-col gap-2">
                {state.games.map((g) => <GameRow key={g.id} g={g} />)}
              </div>
            </>
          )
        )}
      </div>
    </div>
  )
}
