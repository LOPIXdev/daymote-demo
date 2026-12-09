// Development-time tool (DEMO.5): turns the twelve supplied stamp PNGs into the bundled country stamps.
//
//   npm run stamps:make
//
// The files in temp/country-stamps are matched by what the stamp shows, not by their file names (the "Ireland" file is the German
// stamp, the Kosovo stamp reads "Prizren", and the Netherlands file has a numeric name). Each one is trimmed to its round edge,
// centred on a square transparent canvas of the same size, and saved as WebP. The originals are only read.
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const SIZE = 360

/** What each supplied file shows (read off the artwork), keyed by the start of its file name. */
const stamps = [
  { match: '953566921128369948', cc: 'NL', slug: 'netherlands', reads: 'NETHERLANDS * AMSTERDAM', note: 'file has a numeric name' },
  { match: 'Austria', cc: 'AT', slug: 'austria', reads: 'AUSTRIA * VIENNA' },
  { match: 'Czech', cc: 'CZ', slug: 'czechia', reads: 'CZECH REPUBLIC * PRAGUE' },
  { match: 'Denmark', cc: 'DK', slug: 'denmark', reads: 'DENMARK' },
  { match: 'France', cc: 'FR', slug: 'france', reads: 'FRANCE * PARIS' },
  { match: 'Ireland Seal', cc: 'DE', slug: 'germany', reads: 'GERMANY', note: 'file is named "Ireland" but shows the German stamp' },
  { match: 'Italy', cc: 'IT', slug: 'italy', reads: 'ITALY * ITALIA', note: 'file name ends in "Ireland" but shows the Italian stamp' },
  { match: 'Prizren', cc: 'XK', slug: 'kosovo', reads: 'PRIZREN / KOSOVO', note: 'the stamp is lettered Prizren; it stands for Kosovo' },
  { match: 'Serbia', cc: 'RS', slug: 'serbia', reads: 'SERBIA * BELGRADE' },
  { match: 'Tirana', cc: 'AL', slug: 'albania', reads: 'TIRANA / ALBANIA' },
  { match: 'Turkey', cc: 'TR', slug: 'turkiye', reads: 'TURKEY', note: 'the stamp says Turkey; the interface calls the country Türkiye' },
  { match: 'Zürich', cc: 'CH', slug: 'switzerland', reads: 'ZÜRICH / SWITZERLAND' },
]

async function main() {
  const source = join(root, 'temp', 'country-stamps')
  const out = join(root, 'public', 'stamps')
  await mkdir(out, { recursive: true })
  const files = (await readdir(source)).filter(name => name.toLowerCase().endsWith('.png'))
  const report = []
  for (const stamp of stamps) {
    const found = files.filter(name => name.startsWith(stamp.match))
    if (found.length !== 1) throw new Error(`${stamp.slug}: ${found.length} files start with "${stamp.match}"`)
    const input = join(source, found[0])
    const file = join(out, stamp.slug + '.webp')
    await run('magick', [input, '-background', 'none', '-trim', '+repage', '-resize', `${SIZE - 8}x${SIZE - 8}`, '-gravity', 'center', '-extent', `${SIZE}x${SIZE}`,
      '-define', 'webp:alpha-quality=100', '-define', 'webp:method=6', '-quality', '88', file], { windowsHide: true })
    const { stdout } = await run('magick', ['identify', '-format', '%w %h', file], { windowsHide: true })
    report.push({ cc: stamp.cc, slug: stamp.slug, source: found[0], reads: stamp.reads, note: stamp.note ?? null, output: `public/stamps/${stamp.slug}.webp`, size: (await stat(file)).size, dimensions: stdout.trim() })
  }
  await writeFile(join(root, 'tools/archive/stamps.json'), JSON.stringify({
    about: 'Provenance of the twelve country stamps. The images are third-party sticker artwork supplied by the owner; their licence for public redistribution has NOT been confirmed (see ASSETS.md).',
    stamps: report,
  }, null, 1) + '\n')
  for (const row of report) console.log(`${row.cc} ${row.slug}.webp  ${row.dimensions}  ${(row.size / 1024).toFixed(0)} KiB  <- ${row.source.slice(0, 30)}`)
}

main().catch(error => { console.error('error: ' + error.message); process.exitCode = 1 })
