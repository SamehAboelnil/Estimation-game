interface RoundBoxProps {
  roundNumber: number
}

export default function RoundBox({ roundNumber }: RoundBoxProps) {
  return (
    <div className="round-box">
      <div className="rn">{roundNumber}</div>
      <div className="rl">ROUND</div>
    </div>
  )
}
