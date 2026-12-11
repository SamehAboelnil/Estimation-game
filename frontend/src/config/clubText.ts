import { Bird, Cat, Club, Crown, Diamond, Flame, Heart, Rocket, Spade, Star, Sun, TreePalm, type LucideIcon } from 'lucide-react'

/**
 * Everything the club screens say or draw: strings (one place, ready for i18n) plus the name words and
 * emblems. Word and emblem ids are stored on the server; the lists here must be as long as the server
 * constants (NAME_A = NAME_B = 16, EMBLEMS = 12). The PM's final words go here and nowhere else.
 */

/** Server limit: first-word ids are `0..NAME_A_COUNT`. */
export const NAME_A_COUNT = 16
/** Server limit: second-word ids are `0..NAME_B_COUNT`. */
export const NAME_B_COUNT = 16
/** Server limit: emblem ids are `0..EMBLEM_COUNT`. */
export const EMBLEM_COUNT = 12
/** Largest club number; 0 means no number. */
export const MAX_CLUB_NUMBER = 99

/** First name words (D52, docs/product/clubs.md), indexed by `name_a`. */
export const NAME_A_WORDS: readonly string[] = [
  'Golden', 'Silver', 'Swift', 'Brave', 'Calm', 'Bright', 'Clever', 'Happy',
  'Sunny', 'Mighty', 'Quick', 'Wise', 'Bold', 'Gentle', 'Cool', 'Merry',
]

/** Second name words (D52), indexed by `name_b`. */
export const NAME_B_WORDS: readonly string[] = [
  'Falcons', 'Eagles', 'Lions', 'Tigers', 'Foxes', 'Hawks', 'Owls', 'Stars',
  'Palms', 'Dunes', 'Waves', 'Comets', 'Rockets', 'Horses', 'Gazelles', 'Oryx',
]

/** Emblems (D52), indexed by `emblem`: a name for screen readers and an icon that looks the same everywhere. */
export const EMBLEMS: readonly { name: string; Icon: LucideIcon }[] = [
  { name: 'Spade', Icon: Spade }, { name: 'Heart', Icon: Heart }, { name: 'Diamond', Icon: Diamond },
  { name: 'Club', Icon: Club }, { name: 'Star', Icon: Star }, { name: 'Crown', Icon: Crown },
  { name: 'Eagle', Icon: Bird }, { name: 'Lion', Icon: Cat }, { name: 'Sun', Icon: Sun },
  { name: 'Palm tree', Icon: TreePalm }, { name: 'Rocket', Icon: Rocket }, { name: 'Flame', Icon: Flame },
]

/** Plain sentence for each error code the club endpoints can return. */
export const CLUB_ERRORS: Readonly<Record<string, string>> = {
  TOO_MANY_CLUBS: 'You are already in 5 clubs, the most you can join. Leave one first.',
  TOO_MANY_OWNED: 'You already own 2 clubs, the most you can own. Hand one over or delete one first.',
  TOO_MANY_REQUESTS: 'You have too many open requests. Wait for an answer first.',
  CLUB_FULL: 'This club is full.',
  RATE_LIMITED: 'Too many tries. Wait a little.',
  NOT_FOUND: 'Club not found.',
  BAD_CLUB: 'Pick two words and an emblem.',
  NOT_IN_CLUB: 'You are not in this club.',
  NOT_OWNER: 'Only the owner can do that.',
  NOT_YOURSELF: 'You cannot do that to yourself.',
  OWNER_MUST_HAND_OVER: 'Make someone else owner first.',
  GAME_STARTED: 'That table has already started.',
  ROOM_FULL: 'That table is full.',
  ROOM_NOT_FOUND: 'That table is gone.',
}
/** Used when the code is not in CLUB_ERRORS. */
export const CLUB_ERROR_FALLBACK = 'Something went wrong. Try again.'
/** Shown for a join-by-code 404 (wrong, old or blocked codes look the same). */
export const CODE_NOT_FOUND = 'Club not found. Check the code with your friend.'

export const CLUB_TEXT = {
  back: 'Back',
  retry: 'Retry',
  // Clubs list
  clubsTitle: 'Clubs',
  createOne: 'Create one',
  clubCount: (n: number) => (n === 1 ? '1 club' : `${n} clubs`),
  myClubs: 'MY CLUBS',
  findClub: 'FIND A CLUB',
  createClub: 'Create a club',
  byOwner: (name: string) => `by ${name}`,
  members: (n: number) => (n === 1 ? '1 member' : `${n} members`),
  owner: 'Owner',
  member: 'Member',
  join: 'Join',
  ask: 'Ask',
  asked: 'Asked',
  withdraw: 'Withdraw',
  askHint: 'The owner has to say yes. You will see the club here when they do.',
  clubsEmpty: 'Clubs are small groups of friends with their own tables and ranking. Start one, even alone.',
  findEmpty: 'No open clubs right now.',
  clubsLoadError: 'Could not load clubs.',
  searchPlaceholder: 'Search open clubs',
  searchNone: 'No open club matches that.',
  haveCode: 'Have a club code?',
  codePlaceholder: 'K7X92MQ4',
  open: 'Open',
  // Create / settings sheet
  createTitle: 'Create a club',
  settingsTitle: 'Club settings',
  nameLabel: 'Name',
  shuffle: 'Shuffle',
  changeName: 'Change name',
  loading: 'Loading…',
  firstWord: 'First word',
  secondWord: 'Second word',
  numberLabel: 'Number (none, 1-99)',
  numberNone: 'None',
  emblemLabel: 'Emblem',
  whoCanJoin: 'Who can join?',
  modes: {
    Public: { title: 'Anyone', hint: 'They join at once.' },
    Request: { title: 'By request', hint: 'People ask and you say yes.' },
    Private: { title: 'Only with a code', hint: 'Share the code with friends.' },
  },
  createButton: 'Create club',
  saveButton: 'Save',
  // Club page
  clubLoadError: 'Could not load this club.',
  notInClub: 'You are not in this club.',
  backToClubs: 'Back to clubs',
  startTable: 'Start a table',
  startingTable: 'Starting…',
  tabs: { tables: 'Tables', rank: 'Rank', history: 'History' },
  membersButton: (n: number) => `Members (${n})`,
  openTable: 'Open',
  playing: 'Playing',
  seatsFree: (n: number) => (n === 1 ? '1 seat free' : `${n} seats free`),
  yourTable: 'Your table',
  noTables: 'No tables yet. Start one - bots fill empty seats.',
  rankHeader: { rank: '#', name: 'Name', games: 'Games', points: 'Points', wins: 'Wins' },
  rankAlone: 'Play with a friend to get ranked. Games with only you and bots do not count.',
  rankRule: '3 points for 1st, 2 for 2nd, 1 for 3rd, 0 for 4th. A tie splits the points (two tied for 1st get 2.5 each). Needs two people at the table.',
  historyEmpty: 'No games yet.',
  vsBots: 'vs bots',
  // Members sheet
  membersTitle: 'Members',
  askingToJoin: 'Asking to join',
  requestLine: 'Request to join: people ask first, and you say yes or no.',
  sayYes: 'Say yes',
  sayNo: 'Say no',
  inviteFriends: 'Invite friends',
  inviteCode: (code: string) => `Code ${code}`,
  copy: 'Copy',
  copied: 'Copied',
  share: 'Share',
  shareText: (link: string) => `Join my club on Thirteen: ${link}`,
  personGone: 'That person is no longer there. The list has been updated.',
  personTooMany: 'That person cannot join more clubs right now.',
  copyLink: 'Copy link',
  makeOwner: 'Make owner',
  removeFromClub: 'Remove from club',
  moreFor: (name: string) => `More for ${name}`,
  // Menu
  menu: 'Club menu',
  leaveClub: 'Leave club',
  clubSettings: 'Club settings',
  newCode: 'New code',
  deleteClub: 'Delete club',
  deleteShort: 'Delete',
  backToYourTable: 'Back to your table',
  // Confirms
  stay: 'Stay',
  cancel: 'Cancel',
  leave: 'Leave',
  remove: 'Remove',
  confirmLeave: (club: string, mode: 'Public' | 'Request' | 'Private' = 'Private') =>
    mode === 'Public' ? `Leave ${club}? You can join again from the list.`
      : mode === 'Request' ? `Leave ${club}? You will have to ask to join again.`
      : `Leave ${club}? You can come back with the code.`,
  confirmLeaveAlone: 'You are the only member. Leaving deletes the club.',
  confirmRemove: (name: string) => `Remove ${name}? They cannot come back.`,
  confirmMakeOwner: (name: string) => `Make ${name} the owner? You become a member.`,
  confirmDelete: (club: string) => `Delete ${club} for everyone? History and ranking are lost.`,
  confirmNewCode: 'Make a new code? The old code stops working.',
  // History
  gameTitle: 'Final scores',
  close: 'Close',
  // Join page
  askedHint: 'Your request is waiting for the owner.',
  joinClub: 'Join club',
  lookingForClub: 'Looking for the club…',
  // Misc
  today: 'Today',
  you: 'You',
}

/** Club name as shown to people: "Golden Falcons 7". Unknown ids fall back to an empty word. */
export function clubName(c: { name_a: number; name_b: number; number: number }): string {
  const words = [NAME_A_WORDS[c.name_a] ?? '', NAME_B_WORDS[c.name_b] ?? ''].filter((w) => w !== '')
  if (c.number > 0) words.push(String(c.number))
  return words.join(' ')
}
