import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(__dirname, '..')
const SKIP = ['components/ui', 'types/generated', 'wasm', 'tests', 'components/game/PlayingCard.tsx']
const SMALL = /(?:fontSize:\s*['"]?(?:[1-9]|10|11)(?:px)?['"]?\s*[,}])|(?:font-size:\s*(?:[1-9]|10|11)(?:\.\d+)?px)|(?:text-\[(?:[1-9]|10|11)px\])/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    const rel = relative(SRC, p).split('\\').join('/')
    if (SKIP.some((s) => rel === s || rel.startsWith(s + '/'))) return []
    if (statSync(p).isDirectory()) return files(p)
    return /\.(tsx?|css)$/.test(n) ? [p] : []
  })
}

describe('text floor (D61, spec 2.2)', () => {
  it('has no font size below 12px outside the card art and the UI kit', () => {
    const bad: string[] = []
    for (const f of files(SRC)) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (SMALL.test(line)) bad.push(`${relative(SRC, f)}:${i + 1}`)
      })
    }
    expect(bad).toEqual([])
  })
})
