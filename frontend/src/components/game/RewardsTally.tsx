import { UNWIRED_UI } from '../../config/features'
import { UNWIRED_TEXT } from '../../config/unwiredText'

/** What a finished game earned (shown only when the unwired-UI flag is on and the numbers exist). */
export interface Rewards {
  coins: number
  xp: number
}

/** Coins and XP earned. Renders nothing unless the flag is on; the numbers come from the owner, never computed here. */
export function RewardsTally({ rewards }: { rewards: Rewards | undefined }) {
  if (!UNWIRED_UI || rewards === undefined) return null
  return (
    <div data-testid="rewards-tally" className="mx-5 mb-3 flex items-center justify-between rounded-xl px-4 py-2" style={{ background: 'rgba(232,201,106,0.08)', border: '1px solid rgba(232,201,106,0.3)' }}>
      <span className="text-sm text-mist">{UNWIRED_TEXT.rewardsTitle}</span>
      <span className="font-num text-sm text-gold"><span data-testid="rewards-coins">{UNWIRED_TEXT.coins(rewards.coins)}</span> · <span data-testid="rewards-xp">{UNWIRED_TEXT.xp(rewards.xp)}</span></span>
    </div>
  )
}