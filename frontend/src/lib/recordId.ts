/**
 * Id of one recorded game: 32 hex chars cut from a random seed. `crypto.randomUUID` is not
 * available on plain-HTTP pages that are not localhost (a phone on the LAN), so it is not used.
 */
export function newRecordId(seedHex: () => string): string {
  return seedHex().slice(0, 32)
}
