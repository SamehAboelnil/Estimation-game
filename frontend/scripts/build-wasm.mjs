// Builds game-wasm and generates the JS bindings into src/wasm/pkg (AD34).
// WASM_PROFILE=release uses the `wasm-release` cargo profile (CI/prod only); default is debug.
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const frontend = join(here, '..')
const root = join(frontend, '..')
const outDir = join(frontend, 'src', 'wasm', 'pkg')

const lock = readFileSync(join(root, 'Cargo.lock'), 'utf8')
const m = /name = "wasm-bindgen"\r?\nversion = "([^"]+)"/.exec(lock)
if (!m) {
  console.error('wasm-bindgen not found in Cargo.lock')
  process.exit(1)
}
const want = m[1]

let have = ''
try {
  have = execFileSync('wasm-bindgen', ['--version'], { encoding: 'utf8' }).trim()
} catch {
  // handled below
}
if (have !== `wasm-bindgen ${want}`) {
  console.error(`wasm-bindgen CLI must be ${want}, found "${have || 'none'}".`)
  console.error('Install it (M5 S0), e.g. on Windows:')
  console.error(
    `  curl -sSfL https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${want}/wasm-bindgen-${want}-x86_64-pc-windows-msvc.tar.gz | tar -xz`,
  )
  console.error(`  cp wasm-bindgen-${want}-x86_64-pc-windows-msvc/wasm-bindgen.exe ~/.cargo/bin/`)
  console.error('Also needs the wasm32-unknown-unknown rust-std matching rustc (static.rust-lang.org).')
  process.exit(1)
}

const release = process.env.WASM_PROFILE === 'release'
const cargoArgs = ['build', '-p', 'game-wasm', '--target', 'wasm32-unknown-unknown']
if (release) cargoArgs.push('--profile', 'wasm-release')
execFileSync('cargo', cargoArgs, { cwd: root, stdio: 'inherit' })

const wasm = join(
  root,
  'target',
  'wasm32-unknown-unknown',
  release ? 'wasm-release' : 'debug',
  'game_wasm.wasm',
)
mkdirSync(outDir, { recursive: true })
execFileSync(
  'wasm-bindgen',
  ['--target', 'web', '--out-dir', outDir, '--out-name', 'game_wasm', wasm],
  { stdio: 'inherit' },
)
