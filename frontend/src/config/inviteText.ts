import { BRAND_NAME } from './brand'

/** Words of the Invite button and the waiting room. */
export const INVITE_TEXT = {
  button: 'Invite',
  whatsapp: 'WhatsApp',
  email: 'Email',
  copyLink: 'Copy link',
  copied: 'Link copied',
  copyFailed: 'Could not copy. Press and hold the link.',
  codeLabel: 'Code',
  copyCode: 'Copy',
  codeCopied: 'Copied!',
  selectCode: 'Select the code',
  emailSubject: BRAND_NAME,
  /** Message of a game invite; the link follows it. */
  game: `Join my ${BRAND_NAME} game`,
  /** Message of a club invite; the link follows it. */
  club: `Join my club on ${BRAND_NAME}`,
} as const
