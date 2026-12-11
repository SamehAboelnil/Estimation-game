import type { FriendStatus } from '../types/generated/FriendStatus'

/** Everything the friends screens say (one place, ready for i18n). Wording follows docs/product/friends.md. */
export const FRIENDS_TEXT = {
  title: 'Friends',
  back: 'Back',
  loading: 'Loading...',
  retry: 'Retry',
  addTitle: 'Add a friend',
  addPlaceholder: 'Exact username',
  addButton: 'Add',
  sent: 'Request sent',
  requests: 'Requests',
  accept: 'Accept',
  decline: 'Decline',
  friends: 'Friends',
  empty: 'No friends yet - invite someone with your link',
  more: 'More',
  remove: 'Remove',
  block: 'Block',
  unblock: 'Unblock',
  blocked: 'Blocked',
  cancel: 'Cancel',
  confirmRemove: (name: string) => `Remove ${name} from your friends?`,
  confirmBlock: (name: string) => `Block ${name}? They will not be told.`,
  confirmReset: 'Make a new link? The old link stops working.',
  myLink: 'My link',
  share: 'Share',
  copy: 'Copy',
  copied: 'Copied',
  copyManual: 'Select the link and copy it',
  reset: 'New link',
  shareText: 'Add me as a friend on Thirteen',
  privacy: 'Privacy',
  appearOffline: 'Appear offline',
  allowInvites: 'Allow game invites',
  tileSubtitle: (n: number) => (n === 1 ? '1 request' : `${n} requests`),
  tileDot: (n: number) => `${n} friend requests`,
  linkTitle: 'Friend link',
  linkSending: 'Sending...',
  linkNotFound: 'Link not found',
  linkOwn: 'This is your own link',
  linkHome: 'Home',
  linkFriends: 'Friends',
  invitesYou: (name: string) => `${name} invites you`,
  join: 'Join',
  notNow: 'Not now',
  joining: 'Joining...',
  tableClosed: 'This table is no longer open',
  inviteFriends: 'Friends online',
  inviteSend: 'Invite',
  invited: 'Invited',
  addFriend: 'Add friend',
  requestSent: 'Request sent',
  signInNote: 'Sign in to add friends',
} as const

/** Label for a friend's presence. */
export const STATUS_TEXT: Record<FriendStatus, string> = { Online: 'Online', Playing: 'Playing', Offline: 'Offline' }

/** Dot colour for a presence. */
export const STATUS_COLOR: Record<FriendStatus, string> = { Online: '#22c55e', Playing: '#eab308', Offline: '#52525b' }

/** Sentence for a server error code the friends screens can get. */
export const FRIEND_ERRORS: Record<string, string> = {
  SELF: 'That is you.',
  UNBLOCK_FIRST: 'You blocked this person. Unblock them first.',
  FRIENDS_FULL: 'Friend list full.',
  RATE_LIMITED: 'Try again later.',
  LINK_NOT_FOUND: 'Link not found',
  NETWORK: 'Cannot reach the server, try again.',
}

/** Fallback sentence for anything else. */
export const FRIEND_ERROR_FALLBACK = 'Something went wrong, try again.'
