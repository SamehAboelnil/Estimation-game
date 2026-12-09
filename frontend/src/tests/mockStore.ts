/** Builds a Zustand-style hook mock that honours selectors. */
export function selectorMock<S>(state: S): <T>(sel?: (s: S) => T) => T | S {
  return <T>(sel?: (s: S) => T): T | S => (sel ? sel(state) : state)
}
