// Development-time tool: appends the owner's later additions (tools/archive/additions.json) to the archive seed.
//
//   npm run additions:import                       (reads .\temp\add-memories, copies the files, appends to the seed)
//   npm run additions:import -- --source <dir>     (any other folder; it is only ever read)
//
// Unlike `archive:import` it never regenerates the seed: every existing day, memory id and asset is left exactly as it is.
// It only replaces days whose dates it owns (so it is safe to run twice), and it must be run AFTER `archive:import`, which rebuilds
// public/demo-media/content from the flat folder and would otherwise drop these files.
// Files are copied byte for byte (a phone voice memo is AAC in an .m4a, a JPEG is upright and small), so every tag and EXIF field is kept.
import { copyFile, readFile, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { inspectMedia } from '../src/mediaFormats.ts'
import { calendarDay } from '../src/navigation.ts'
import { stableId } from './import-content.mjs'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const types = { '.jpg': ['image', 'image/jpeg'], '.m4a': ['audio', 'audio/mp4'], '.mp3': ['audio', 'audio/mpeg'] }

const probe = async path => JSON.parse((await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], { windowsHide: true })).stdout)

export async function main(argv = process.argv.slice(2)) {
  const at = argv.indexOf('--source')
  const source = resolve(at >= 0 ? argv[at + 1] : join(root, 'temp', 'add-memories'))
  const additions = JSON.parse(await readFile(join(root, 'tools/archive/additions.json'), 'utf8'))
  const manifestPath = join(root, 'src/demo/sampleContent.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const owned = new Set(additions.days.map(day => day.date))
  const kept = manifest.days.filter(day => !(day.when.date && owned.has(day.when.date)))
  const added = []
  for (const day of additions.days) {
    if (!calendarDay(day.date)) throw new Error(`${day.date} is not a real date`)
    const items = [{ key: 'text:' + day.date, text: day.day }]
    day.media.forEach((media, order) => items.push({ key: 'asset:' + media.file, text: media.caption ?? null, media, order }))
    const start = 8 * 60, end = 22 * 60
    const gap = items.length < 2 ? 0 : Math.max(1, Math.min(70, Math.floor((end - start) / (items.length - 1))))
    const slots = new Map()
    const out = []
    for (const [index, item] of items.entries()) {
      const minutes = start + index * gap
      const entry = { id: stableId('memory:' + item.key), clock: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
        text: item.text, note: null, asset: null, refined: null, proposal: null }
      if (item.media) {
        const ext = extname(item.media.file).toLowerCase()
        const [kind, mime] = types[ext] ?? []
        if (!kind) throw new Error(`${item.media.file}: unsupported type`)
        const path = join(source, item.media.file)
        const bytes = await readFile(path)
        // Same checks the app applies to its own media.
        const checked = await inspectMedia(kind, new Blob([bytes]), mime)
        const slot = `${day.date}--${String(slots.get(kind) ?? 0).padStart(2, '0')}`
        slots.set(kind, (slots.get(kind) ?? 0) + 1)
        const filename = slot + ext
        await copyFile(path, join(root, 'public/demo-media/content', filename))
        const info = await probe(path)
        const stream = info.streams[0]
        entry.asset = { id: stableId('asset:' + item.media.file), file: 'content/' + filename, filename, mime: checked.mime, size: (await stat(path)).size, kind,
          ...(kind === 'image' ? { width: stream.width, height: stream.height } : { duration: Math.round(Number(info.format.duration) * 10) / 10 }) }
        console.log(`${item.media.file} -> content/${filename}  ${checked.mime}  ${entry.asset.size} B  sha256 ${createHash('sha256').update(bytes).digest('hex').slice(0, 12)} (copied unchanged)`)
      }
      out.push(entry)
    }
    added.push({ when: { date: day.date }, label: day.date, items: out })
  }
  const days = [...kept, ...added].sort((a, b) => a.label.localeCompare(b.label))
  await writeFile(manifestPath, JSON.stringify({ ...manifest, days }) + '\n')
  console.log(`Appended ${added.length} days (${added.reduce((n, d) => n + d.items.length, 0)} memories). The seed now has ${days.length} days.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('error: ' + error.message); process.exitCode = 1 })
}
