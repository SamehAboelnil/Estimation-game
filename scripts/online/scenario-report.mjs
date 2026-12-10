// Post-run checks of one scenario (ONLINE1-T3). Usage:
//   node scenario-report.mjs <name> <out.json> <metrics_before> <metrics_after> key=value... -- <simbots json files...>
// Prints a one-line verdict and writes the full result JSON; exit 1 when any check fails.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'

const [name, outFile, beforeFile, afterFile, ...rest] = process.argv.slice(2)
const sep = rest.indexOf('--')
const facts = Object.fromEntries(rest.slice(0, sep < 0 ? rest.length : sep).map((kv) => kv.split('=')))
const simFiles = sep < 0 ? [] : rest.slice(sep + 1)

function sum(text, metric, label) {
  let total = 0
  for (const line of text.split('\n')) {
    if (!line.startsWith(metric) || line.startsWith('#')) continue
    const m = line.match(/^([a-z_]+)(\{[^}]*\})?\s+([0-9.eE+-]+)$/)
    if (!m || m[1] !== metric) continue
    if (label && !(m[2] ?? '').includes(label)) continue
    total += Number(m[3])
  }
  return total
}
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '')
const before = read(beforeFile)
const after = read(afterFile)
const delta = (metric, label) => sum(after, metric, label) - sum(before, metric, label)

const sims = simFiles.map((f) => {
  try {
    return JSON.parse(read(f))
  } catch {
    return null
  }
})
const num = (get) => sims.reduce((a, s) => a + (s ? get(s) : 0), 0)
// Seat takeover (AD27/D13): in a room's action log a seat acts as Human, is then played by the
// server (Safe while Away, Bot after 60 s) and later acts as Human again. Leave never comes back (D27).
function takeovers(dir) {
  let rooms = 0
  if (!dir || !existsSync(dir)) return 0
  for (const f of readdirSync(dir)) {
    const bySeat = {}
    for (const line of readFileSync(`${dir}/${f}`, 'utf8').split('\n')) {
      if (!line.startsWith('{')) continue
      let e
      try { e = JSON.parse(line) } catch { continue }
      if (e.type === 'Act') (bySeat[e.seat] ??= []).push(e.by)
    }
    const hit = Object.values(bySeat).some((seq) => {
      const b = seq.indexOf('Bot')
      return b > 0 && seq.slice(0, b).includes('Safe') && seq.slice(b).includes('Human')
    })
    if (hit) rooms++
  }
  return rooms
}
const res = {
  scenario: name,
  games: num((s) => s.games),
  finished: num((s) => s.finished),
  stalls: num((s) => s.stalls),
  disputes: num((s) => Object.values(s.disputes ?? {}).reduce((a, b) => a + b, 0)),
  setup_failures: num((s) => s.setup_failures),
  failed_games: num((s) => s.failed_games),
  metrics_failures: num((s) => (s.metrics_failures ?? []).length),
  timeouts_deadline: delta('game_turn_timeouts_total', 'reason="deadline"'),
  timeouts_away: delta('game_turn_timeouts_total', 'reason="away"'),
  sit_outs: num((s) => s.sim.sit_outs),
  drops: num((s) => s.sim.drops),
  long_drops: num((s) => s.sim.long_drops),
  leaves: num((s) => s.sim.leaves),
  late_rejects: num((s) => s.sim.late_rejects),
  socket_losses: num((s) => s.sim.socket_losses ?? 0),
  rejoins_no_room: num((s) => s.sim.rejoins_no_room ?? 0),
  phrases: num((s) => s.sim.phrases),
  warnings: sims.flatMap((s) => s?.sim?.warnings ?? []),
  server_started: delta('game_games_started_total'),
  server_finished: delta('game_games_finished_total'),
  stuck: delta('game_stuck_total'),
  abandoned: delta('game_games_abandoned_total'),
  autopilot_max: Number(facts.autopilot_max ?? 0),
  takeover_rooms: takeovers(facts.logs),
  panics: Number(facts.panics ?? 0),
  log_errors: Number(facts.log_errors ?? 0),
  rooms: Number(facts.rooms_n ?? 0),
  redis_log_keys: Number(facts.keys_delta ?? 0),
  games_observed: num((s) => s.games_observed ?? 0),
  redis_xlen: Number(facts.xlen ?? 0),
  runner_exit: Number(facts.exit ?? 0),
  p50_s: sims.map((s) => s?.p50_s).filter((x) => x != null),
}
const checks = {
  a_exit_zero: res.runner_exit === 0 && sims.every((s) => s !== null),
  b_no_panics_or_log_errors: res.panics === 0 && res.log_errors === 0,
  // Simbot scenarios count only their own rooms (AD50); the e2e scenario has no simbot rooms and uses the server delta.
  c_redis_streams: (facts.kind === 'e2e' ? res.redis_log_keys >= res.server_started && res.server_started > 0 : res.rooms > 0 && res.redis_log_keys >= res.rooms) && res.redis_xlen > 0,
  d_timeouts_seen: (res.sit_outs === 0 || res.timeouts_deadline >= 1) && (res.drops === 0 || res.timeouts_away >= 1),
  e_metrics_clean: res.metrics_failures === 0 && res.stuck === 0 && res.abandoned === 0,
  zero_stalls_disputes: res.stalls === 0 && res.disputes === 0 && res.setup_failures === 0,
}
if (facts.kind === 'e2e') {
  // The Playwright run has no simbots summary: only exit code, panics, streams and metrics apply.
  delete checks.d_timeouts_seen
  checks.a_exit_zero = res.runner_exit === 0
  delete checks.zero_stalls_disputes
}
if (facts.require_takeover === '1') {
  // Coverage the run must show: seats dropped for > 60 s, were taken over, and came back.
  checks.f_takeover_covered = res.long_drops > 0 && res.timeouts_away >= 1 && res.autopilot_max > 0 && res.takeover_rooms >= 1
}
if (facts.require_leave === '1') checks.f_leave_covered = res.leaves > 0
if (facts.kind !== 'e2e') {
  // g: most games must have been seen to end by at least one client (AD50); the rest are the "everyone away" cases.
  checks.g_games_observed = sims.every((s) => s !== null && (s.games_observed ?? 0) >= (s.games ?? 0) / 2)
}
const pass = Object.values(checks).every(Boolean)
writeFileSync(outFile, JSON.stringify({ pass, checks, ...res }, null, 2))
console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(checks)}`)
process.exit(pass ? 0 : 1)
