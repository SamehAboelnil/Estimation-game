/** Words of the built-but-unwired UI (D74): emotes, connection banner, rematch, rewards. Shown only when UNWIRED_UI is on. */
export const UNWIRED_TEXT = {
  emoteLabel: 'Send an emote',
  emotes: [
    { id: 'thumbs-up', glyph: '\u{1F44D}', name: 'Thumbs up' },
    { id: 'laugh', glyph: '\u{1F602}', name: 'Laugh' },
    { id: 'wow', glyph: '\u{1F62E}', name: 'Wow' },
    { id: 'clap', glyph: '\u{1F44F}', name: 'Clap' },
    { id: 'fire', glyph: '\u{1F525}', name: 'Fire' },
  ],
  lostConnection: (name: string) => `${name} lost connection`,
  backOnline: (name: string) => `${name} is back`,
  rematch: 'Rematch',
  rewardsTitle: 'Rewards',
  coins: (n: number) => `+${n} coins`,
  xp: (n: number) => `+${n} XP`,
} as const