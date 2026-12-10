const DEFAULT_AVATAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">' +
  '<rect width="96" height="96" fill="#27272a"/>' +
  '<circle cx="48" cy="36" r="16" fill="#71717a"/>' +
  '<path d="M16 96c0-20 14-32 32-32s32 12 32 32z" fill="#71717a"/>' +
  '</svg>'

/** Built-in portrait used when a seat has no picture; a data: URI, so it never hits the network. */
export const DEFAULT_AVATAR_URL: string = `data:image/svg+xml;utf8,${encodeURIComponent(DEFAULT_AVATAR_SVG)}`
