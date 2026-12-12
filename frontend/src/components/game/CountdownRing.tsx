interface CountdownRingProps {
  secondsLeft: number | null
  progress: number    // 1.0 = full, 0.0 = expired
  isWarning: boolean  // switches to red
  size?: number       // diameter in px, default 40
}

export default function CountdownRing({
  secondsLeft,
  progress,
  isWarning,
  size = 40,
}: CountdownRingProps) {
  if (secondsLeft === null) return null

  const radius = (size - 5) / 2  // leave 2.5px stroke on each side
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - progress)
  const colour = isWarning ? '#c0392b' : '#c9a84c'

  return (
    <svg
      width={size}
      height={size}
      style={{
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        pointerEvents: 'none',
        // Rotate so arc starts at top
        rotate: '-90deg',
      }}
    >
      {/* Background ring */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="rgba(201,168,76,0.25)"
        strokeWidth={2.5}
      />
      {/* Progress arc */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={colour}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        style={{ transition: 'stroke-dashoffset 0.9s linear, stroke 0.3s ease' }}
      />
      {/* Number in centre — must counter-rotate since the SVG is rotated */}
      <text
        x={size / 2}
        y={size / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fill={colour}
        fontSize={11}
        fontFamily='var(--font-display)'
        style={{
          transform: 'rotate(90deg)',
          transformOrigin: `${size / 2}px ${size / 2}px`,
          transition: 'fill 0.3s ease',
          ...(isWarning ? { animation: 'countdown-pulse 0.8s ease-in-out infinite' } : {}),
        }}
      >
        {secondsLeft}
      </text>
    </svg>
  )
}
