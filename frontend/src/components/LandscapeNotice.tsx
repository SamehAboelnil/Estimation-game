import { MOBILE_TEXT } from '../config/mobileText'

/** Covers a phone held sideways with a short message; CSS (`.turn-phone`) decides when it shows, so desktop windows never see it. */
export function LandscapeNotice() {
  return (
    <div
      data-testid="turn-phone"
      role="alert"
      className="turn-phone fixed inset-0 items-center justify-center text-center px-6"
      style={{ zIndex: 3000, background: '#0d0d0d', color: '#e4e4e7', fontFamily: 'var(--font-display)', fontSize: 16 }}
    >
      {MOBILE_TEXT.turnPhone}
    </div>
  )
}
