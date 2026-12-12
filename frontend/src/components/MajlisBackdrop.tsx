/** Bundled picture behind the live avatar on Home and in the locker (D79: decoration only, no upload). */
export const MAJLIS_ART = '/art/majlis.webp'

/**
 * The majlis picture with a soft dark vignette on top. Fill a `relative overflow-hidden` parent with it and
 * draw the avatar after it; it takes no clicks.
 */
export function MajlisBackdrop() {
  return (
    <>
      <div data-testid="majlis-art" aria-hidden className="pointer-events-none absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url('${MAJLIS_ART}')` }} />
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(ellipse at 50% 40%, transparent 30%, rgba(5,10,7,0.6) 100%)' }} />
    </>
  )
}
