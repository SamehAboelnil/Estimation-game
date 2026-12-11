import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BRAND_NAME } from '../config/brand'

const pub = join(__dirname, '../../public')

describe('web app manifest', () => {
  const m = JSON.parse(readFileSync(join(pub, 'manifest.webmanifest'), 'utf8')) as { name: string; short_name: string; icons: { src: string }[] }
  it('is named after the brand', () => {
    expect(m.name).toBe(BRAND_NAME)
    expect(m.short_name).toBe(BRAND_NAME)
  })
  it('lists icons that exist', () => {
    for (const i of m.icons) expect(existsSync(join(pub, i.src)), i.src).toBe(true)
    expect(existsSync(join(pub, 'apple-touch-icon.png'))).toBe(true)
  })
})
