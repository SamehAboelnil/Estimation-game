interface ScoreBarProps {
  playerNames: string[]
  scores: number[]
  trickNum: number
}

export default function ScoreBar({ playerNames, scores, trickNum }: ScoreBarProps) {
  return (
    <div className="score-bar">
      {playerNames.map((name, i) => (
        <div className="si" key={i}>
          <span className="sn">{name}</span>
          <span className="sv">{scores[i] ?? 0}</span>
        </div>
      ))}
      <span className="trick-label">Trick {trickNum} / 13</span>
    </div>
  )
}
