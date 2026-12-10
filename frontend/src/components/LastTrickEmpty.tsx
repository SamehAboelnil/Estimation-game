/**
 * Empty LAST TRICK box before any trick is won: four dashed outlines with the footprint of the
 * small cards, never card backs (QA1 #5, AD44(f)). Shared by `TableShell` and `InviteTable`.
 */
export function LastTrickEmpty() {
  return (
    <div data-testid="last-trick-empty" className="flex gap-1 mt-1">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="w-14 h-20 rounded-md" style={{ border: '1px dashed #444' }} />
      ))}
    </div>
  )
}
