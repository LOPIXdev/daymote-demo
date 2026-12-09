// Development-time tool (DEMO.5): adds the travel collection (tools/archive/travel.json + .\temp\<trip folders>) to the archive seed.
//
//   npm run travel:import                      (converts, validates, then rewrites the seed; run ONCE on the DEMO.4 seed)
//   npm run travel:import -- --dry-run         (reports what it would do; converts nothing, writes nothing)
//
// What it does: every supplied file is converted with the same recipe as the earlier archive (upright WebP <= 1600 px, H.264 <= 1280 px,
// metadata kept where the format can hold it), a new memory is made for it, or, when the same moment already is in the archive, the
// earlier memory keeps its id and text and gets the new original as its picture. The earlier memories that the new evidence moves are
// moved (their ids and texts stay), the day diary passages of travel.json are added as text memories, and every memory gets its place.
// The raw files in temp/ are only ever read. Nothing is uploaded anywhere: only local ffmpeg/ffprobe and ImageMagick are used.
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { inspectMedia } from '../src/mediaFormats.ts'
import { calendarDay } from '../src/navigation.ts'
import { archiveBudget, convertImage, convertVideo, sniff } from './import-archive.mjs'
import { stableId } from './import-content.mjs'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const MiB = 1024 * 1024
const RECIPE = 'travel-r1'
/** The whole bundled archive. Visitors only fetch what they open, so this is a hosting/repository budget, not page weight. */
export const travelBudget = { total: archiveBudget.total, perAsset: archiveBudget.perAsset }

const exec = async (cmd, args) => (await run(cmd, args, { maxBuffer: 64 * MiB, windowsHide: true })).stdout
const probe = async path => JSON.parse(await exec('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path]))
const kb = bytes => bytes >= MiB ? (bytes / MiB).toFixed(2) + ' MiB' : Math.max(1, Math.round(bytes / 1024)) + ' KiB'
const pad = n => String(n).padStart(2, '0')
const minutes = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const clock = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
const mimeByExt = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4' }

/** Where the earlier import's date-keyed places.json still applies: days outside the travel windows, named in the diary text itself. */
const windows = [['2023-07-01', '2023-08-10'], ['2024-09-10', '2024-09-30'], ['2025-09-01', '2025-09-16'], ['2026-02-01', '2026-02-20'], ['2026-06-10', '2026-07-31']]
const inWindow = date => windows.some(([a, b]) => date >= a && date <= b)
const cityLabelFix = {}

export async function main(argv = process.argv.slice(2)) {
  const dry = argv.includes('--dry-run')
  const travel = JSON.parse(await readFile(join(root, 'tools/archive/travel.json'), 'utf8'))
  const manifestPath = join(root, 'src/demo/sampleContent.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  if (manifest.travel) throw new Error('The seed already contains the travel collection. To run this again, restore src/demo/sampleContent.json and public/demo-media/content from Git first.')
  const placesFile = JSON.parse(await readFile(join(root, 'tools/archive/places-by-date.json'), 'utf8')).places
  const work = join(root, '.work', 'travel')
  const stage = join(work, 'stage')
  await mkdir(stage, { recursive: true })
  const errors = []

  // ---- 1. the new files: slots, conversion (resumable), validation ----
  const rows = travel.new.map(row => ({ ...row, path: join(root, 'temp', row.src) }))
  for (const row of rows) if (!existsSync(row.path)) errors.push(`missing source: ${row.src}`)
  if (errors.length) { errors.forEach(e => console.error('error: ' + e)); process.exitCode = 1; return }
  const perDay = new Map()
  for (const row of [...rows].sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`) || a.n - b.n)) {
    const n = perDay.get(row.date) ?? 0
    perDay.set(row.date, n + 1)
    row.slot = `${row.date}--t${pad(n)}`
  }
  const ledgerPath = join(stage, 'ledger.json')
  let ledger = {}
  try { ledger = JSON.parse(await readFile(ledgerPath, 'utf8')) } catch { /* first run */ }
  let total = 0
  let done = 0
  for (const row of rows) {
    done++
    const info = await stat(row.path)
    const head = Buffer.alloc(64)
    const handle = await (await import('node:fs/promises')).open(row.path, 'r')
    try { await handle.read(head, 0, 64, 0) } finally { await handle.close() }
    const signature = sniff(head)
    row.sourceSize = info.size
    row.signature = signature
    if (dry) continue
    const stamp = `${RECIPE}:${info.size}:${Math.round(info.mtimeMs)}:${row.slot}`
    const known = ledger[row.src]
    if (known && known.stamp === stamp && existsSync(join(stage, known.file))) { row.out = known.file; row.recipe = known.recipe; row.sourceDuration = known.sourceDuration; continue }
    const out = join(stage, row.slot)
    let converted
    try {
      if (row.kind === 'photo') {
        const [w, h, orientation] = (await exec('magick', ['identify', '-format', '%w %h %[orientation]', `${row.path}[0]`])).trim().split(' ')
        converted = await convertImage(row.path, { signature, size: info.size, width: Number(w), height: Number(h), orientation: ({ TopLeft: 1, Undefined: 1, '': 1 })[orientation] ?? 0 }, out)
      } else {
        const p = await probe(row.path)
        const video = p.streams.find(s => s.codec_type === 'video')
        if (!video) throw new Error('no video stream')
        row.sourceDuration = Number(p.format.duration)
        converted = await convertVideo(row.path, { signature, size: info.size, video, audio: p.streams.find(s => s.codec_type === 'audio'), duration: row.sourceDuration }, out)
      }
    } catch (error) { errors.push(`${row.src}: ${error.message}`); continue }
    row.out = basename(converted.file)
    row.recipe = converted.recipe
    ledger[row.src] = { stamp, file: row.out, recipe: row.recipe, sourceDuration: row.sourceDuration }
    await writeFile(ledgerPath, JSON.stringify(ledger, null, 1))
    console.log(`[${done}/${rows.length}] ${row.src.split('/').pop()} -> ${row.out} (${row.recipe})`)
  }
  if (dry) { console.log(`Dry run: ${rows.length} files found, nothing converted.`); return }
  const outputs = new Map()
  const partial = []
  for (const row of rows) {
    if (!row.out) continue
    const path = join(stage, row.out)
    const size = (await stat(path)).size
    const ext = extname(row.out)
    let checked
    try { checked = await inspectMedia(row.kind === 'photo' ? 'image' : 'video', new Blob([await readFile(path)]), mimeByExt[ext]) } catch (error) { errors.push(`${row.src}: ${error.message}`); continue }
    if (size > travelBudget.perAsset) { errors.push(`${row.src}: output is ${kb(size)}, over the per-file budget`); continue }
    const meta = {}
    if (row.kind === 'photo') {
      const [w, h] = (await exec('magick', ['identify', '-format', '%w %h', `${path}[0]`])).trim().split(' ').map(Number)
      Object.assign(meta, { width: w, height: h })
    } else {
      const p = await probe(path)
      const v = p.streams.find(s => s.codec_type === 'video')
      const duration = Number(p.format.duration)
      if (Math.abs(duration - row.sourceDuration) > Math.max(0.35, row.sourceDuration * 0.01)) {
        // A source whose own data ends early (an interrupted copy or recording: its container promises more than the file holds) can only
        // convert to what it really contains. That is accepted, and written down, only when the source itself fails to decode to its end.
        const damage = (await run('ffmpeg', ['-v', 'error', '-i', row.path, '-map', '0:v:0', '-f', 'null', '-'], { maxBuffer: 64 * MiB, windowsHide: true }).then(result => result.stderr, error => String(error.stderr ?? error.message))).trim()
        if (!damage || duration < row.sourceDuration * 0.5) { errors.push(`${row.src}: duration changed from ${row.sourceDuration.toFixed(2)}s to ${duration.toFixed(2)}s`); continue }
        partial.push({ src: row.src, sourceSeconds: Math.round(row.sourceDuration * 100) / 100, keptSeconds: Math.round(duration * 100) / 100, reason: damage.split(/\r?\n/).pop() })
      }
      if (!v || v.codec_name !== 'h264') { errors.push(`${row.src}: output is not H.264`); continue }
      Object.assign(meta, { width: v.width, height: v.height, duration: Math.round(duration * 10) / 10 })
    }
    total += size
    outputs.set(row.src, { file: 'content/' + row.out, filename: row.out, mime: checked.mime, size, kind: row.kind === 'photo' ? 'image' : 'video', ...meta })
  }

  // ---- 2. the earlier memories, with what the new evidence changes ----
  const items = []
  const byFile = new Map()
  for (const day of manifest.days) {
    day.items.forEach((item, order) => {
      const entry = { item: structuredClone(item), date: day.when.date, minutes: minutes(item.clock), order, origin: 'archive', change: [] }
      items.push(entry)
      if (item.asset) byFile.set(item.asset.file, entry)
    })
  }
  const placeOf = (cc, city) => cc ? { cc, ...(city ? { city } : {}) } : undefined
  const log = { moved: [], placed: [], merged: [], added: [], passages: [], notes: [], unresolved: [] }
  for (const o of travel.old) {
    const entry = byFile.get(o.file)
    if (!entry) { errors.push(`travel.json refers to ${o.file}, which is not in the seed`); continue }
    const was = entry.date
    if (o.date && o.date !== was) { entry.date = o.date; log.moved.push({ file: o.file, from: was, to: o.date, note: o.note ?? '', basis: o.basis }) }
    if (o.time) entry.minutes = minutes(o.time)
    entry.place = placeOf(o.cc, o.city)
    entry.placeBasis = o.basis
    if (o.cc) log.placed.push({ file: o.file, cc: o.cc, city: o.city ?? null, basis: o.basis })
  }
  for (const note of travel.oldNotes ?? []) {
    const entry = items.find(e => !e.item.asset && e.item.id.startsWith(note.id))
    if (!entry) { errors.push(`day note ${note.id} not found`); continue }
    log.moved.push({ file: 'day note ' + note.id, from: entry.date, to: note.date, note: note.basis, basis: 'neighbors' })
    entry.date = note.date; entry.minutes = minutes(note.time); entry.place = placeOf(note.cc, note.city); entry.placeBasis = note.basis
    log.placed.push({ file: 'day note ' + note.id, cc: note.cc, city: note.city, basis: note.basis })
  }
  // The earlier import's places, for the days outside the travel windows (named in their own diary text).
  const excluded = new Set(['content/2024-04-10--03.mp4'])
  for (const entry of items) {
    if (entry.place || entry.origin !== 'archive' || inWindow(entry.date) || excluded.has(entry.item.asset?.file)) continue
    const label = placesFile[entry.date]
    if (label) entry.place = placeOf(label.cc, label.city), entry.placeBasis = 'text'
  }

  // ---- 3. the new files: merged into an earlier memory, or a memory of their own ----
  for (const row of rows) {
    const asset = outputs.get(row.src)
    if (!asset) continue
    const place = placeOf(row.cc, row.city) ? { ...placeOf(row.cc, row.city), ...(row.gps ? { lat: row.gps[0], lon: row.gps[1] } : {}), ...(row.taken ? { taken: row.taken } : {}) } : undefined
    if (row.merge) {
      const entry = byFile.get(row.merge)
      if (!entry) { errors.push(`${row.src} should replace ${row.merge}, which is not in the seed`); continue }
      const before = entry.item.asset
      entry.item.asset = { ...asset, id: before.id }
      if (entry.date !== row.date) log.moved.push({ file: row.merge, from: entry.date, to: row.date, note: 'date of the matching new original', basis: row.dateBasis })
      entry.date = row.date; entry.minutes = minutes(row.time); entry.place = place; entry.placeBasis = row.placeBasis
      entry.replaced = row.merge
      log.merged.push({ src: row.src, into: row.merge, id: entry.item.id, date: row.date, kind: 'matching original' })
      continue
    }
    const id = stableId('memory:asset:' + row.src)
    items.push({ item: { id, clock: '08:00', text: row.caption ?? null, note: null, asset: { ...asset, id: stableId('asset:' + row.src) }, refined: null, proposal: null },
      date: row.date, minutes: minutes(row.time), order: 1000 + row.n, origin: 'travel', place, placeBasis: row.placeBasis })
    log.added.push({ src: row.src, id, date: row.date, cc: row.cc, city: row.city ?? null, dateBasis: row.dateBasis, placeBasis: row.placeBasis })
  }
  for (const p of travel.passages) {
    const id = stableId('memory:text:travel:' + p.key)
    items.push({ item: { id, clock: '08:00', text: p.text, note: null, asset: null, refined: null, proposal: null }, date: p.date, minutes: minutes(p.time), order: 900, origin: 'travel', place: placeOf(p.cc, p.city), placeBasis: 'passage' })
    log.passages.push({ key: p.key, id, date: p.date, cc: p.cc, city: p.city })
  }
  for (const entry of items) if (!calendarDay(entry.date)) errors.push(`${entry.item.id}: ${entry.date} is not a real date`)
  if (total + (await existingBytes(manifest, items)) > travelBudget.total) errors.push(`The bundled archive would be over the ${kb(travelBudget.total)} budget.`)
  if (errors.length) { errors.forEach(e => console.error('error: ' + e)); console.error(`\n${errors.length} problem(s). The seed was left untouched.`); process.exitCode = 1; return }

  // ---- 4. days, in order, with a filing clock inside each day ----
  const days = new Map()
  for (const entry of items) { const list = days.get(entry.date) ?? []; list.push(entry); days.set(entry.date, list) }
  const out = []
  for (const date of [...days.keys()].sort()) {
    const list = days.get(date).sort((a, b) => a.minutes - b.minutes || a.order - b.order)
    // Archive entries show no clock: this is only a deterministic filing order, spread over the day like the earlier import did.
    const start = 8 * 60, end = 22 * 60
    const gap = list.length < 2 ? 0 : Math.max(1, Math.min(70, Math.floor((end - start) / (list.length - 1))))
    out.push({ when: { date }, label: date, items: list.map((entry, index) => {
      const item = { ...entry.item, clock: clock(start + index * gap) }
      if (entry.place) item.place = entry.place
      return item
    }) })
  }
  const next = { ...manifest, travel: 1, days: out }

  // ---- 5. files in place: the new ones are added, the replaced old ones are moved out of the way ----
  const target = join(root, 'public/demo-media/content')
  const spare = join(work, 'replaced')
  await mkdir(spare, { recursive: true })
  for (const row of rows) { const a = outputs.get(row.src); if (a) await copyFile(join(stage, a.filename), join(target, a.filename)) }
  for (const entry of items) if (entry.replaced) { const f = join(target, basename(entry.replaced)); if (existsSync(f)) await rename(f, join(spare, basename(entry.replaced))) }
  await writeFile(manifestPath, JSON.stringify(next) + '\n')
  await writeFile(join(root, 'tools/archive/reconciliation.json'), JSON.stringify({ generated: 'DEMO.5', partialSources: partial, counts: { sourceFiles: rows.length, added: log.added.length, merged: log.merged.length, passages: log.passages.length, moved: log.moved.length, placed: log.placed.length }, ...log }, null, 1) + '\n')
  const memories = out.reduce((n, d) => n + d.items.length, 0)
  console.log(`\nAdded ${log.added.length} memories and ${log.passages.length} passages, merged ${log.merged.length} into earlier memories, moved ${log.moved.length}. The seed now has ${out.length} days and ${memories} memories. New files: ${kb(total)}.`)
}

async function existingBytes(manifest, items) {
  let sum = 0
  for (const day of manifest.days) for (const item of day.items) if (item.asset) sum += item.asset.size
  return sum
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('error: ' + error.message); process.exitCode = 1 })
}
