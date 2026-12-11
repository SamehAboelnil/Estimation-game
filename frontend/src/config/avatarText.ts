/** Words of the avatar picker (UX avatars-ux.md section 4). */
export const AVATAR_TEXT = {
  title: 'Your avatar',
  preview: 'Your avatar',
  faces: 'Face',
  colours: 'Colour',
  shuffle: 'Shuffle',
  save: 'Save',
  saving: 'Saving...',
  close: 'Close',
  saved: 'Avatar saved',
  saveFailed: 'Could not save. Try again.',
  offline: 'No connection. Your avatar is not saved.',
  edit: 'Change your avatar',
  faceName: (n: number): string => `Face ${n}`,
  colourName: (name: string): string => `${name} background`,
} as const
