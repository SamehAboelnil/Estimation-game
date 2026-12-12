/** "+14" / "−9": the explicit sign, so a result is never colour-only. */
export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`
}
