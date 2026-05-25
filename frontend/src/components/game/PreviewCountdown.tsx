interface PreviewCountdownProps {
  secondsLeft: number
  totalSeconds: number
}

/**
 * On-table countdown widget (not an overlay) shown for N seconds after cards
 * are dealt, before the Dash Declaration overlay appears.
 */
export default function PreviewCountdown({ secondsLeft, totalSeconds }: PreviewCountdownProps) {
  const progress = totalSeconds > 0 ? secondsLeft / totalSeconds : 0
  const isWarning = secondsLeft <= 3

  return (
    <div className="preview-countdown">
      <div className="pc-label">DASH DECISION IN</div>
      <div className={`pc-num${isWarning ? ' warn' : ''}`}>{secondsLeft}</div>
      <div className="pc-bar">
        <div
          className={`pc-fill${isWarning ? ' warn' : ''}`}
          style={{ width: `${progress * 100}%` }}
        />
      </div>
    </div>
  )
}
