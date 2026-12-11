// Renders public/icon.svg to the PNG icons the manifest and iOS need. Run by hand: `node scripts/make-icons.mjs`.
// The art is a placeholder (MOBILE1 P4); replace icon.svg and run again when the final icon exists.
import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const svg = readFileSync(join(pub, 'icon.svg'), 'utf8')
// Maskable icons keep the picture inside the central 80% (Android crops the rest).
const maskable = svg.replace('<g transform="rotate(-12 256 256)">', '<g transform="translate(256 256) scale(0.78) translate(-256 -256) rotate(-12 256 256)">')
const jobs = [
  ['icon-192.png', 192, svg],
  ['icon-512.png', 512, svg],
  ['icon-maskable-512.png', 512, maskable],
  ['apple-touch-icon.png', 180, svg],
]
const browser = await chromium.launch()
for (const [name, size, source] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<body style="margin:0">${source.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`)
  writeFileSync(join(pub, name), await page.screenshot({ omitBackground: false }))
  await page.close()
}
await browser.close()
