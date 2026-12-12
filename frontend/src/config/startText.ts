/** Words of the "Start now" button and the countdown line of the waiting tables. */
export const START_TEXT = {
  waitingForHost: 'Waiting for the host.',
  button: 'Start now with bots',
  /** Button label while the server still refuses an early start: "in 14s". */
  buttonIn: (seconds: number) => `Start now with bots in ${seconds}s`,
  starting: 'Starting…',
  /** "Bots join in 0:42": the server fills the empty seats at 0. */
  botsJoin: (clock: string) => `Bots join in ${clock}`,
  /** "Waiting for friends (2 of 4)". */
  waitingForFriends: (humans: number) => `Waiting for friends (${humans} of 4)`,
  /** Headline of the waiting room: how many seats are still open. */
  waitingFor: (n: number) => (n === 1 ? 'Waiting for 1 more player' : `Waiting for ${n} more players`),
  /** Headline once every seat is taken and the game is about to start. */
  tableFull: 'All seats are taken',
  /** Toast when someone takes a seat. */
  satDown: (name: string) => `${name} sat down`,
  connecting: 'Connecting…',
  errors: {
    NOT_HOST: 'Only the host can start.',
    TOO_EARLY: 'Not yet. Try again in a moment.',
  } as Readonly<Record<string, string>>,
  fallbackError: 'Could not start. Try again.',
}
