// Development-time tool: turns the owner's FLAT folder of date-named photos and videos into the demo's immutable seed.
//
//   npm run archive:import                          (reads .\temp, converts, validates, then replaces the seed)
//   npm run archive:import -- --dry-run             (inventory and reconciliation only; converts nothing, writes no seed)
//   npm run archive:import -- --source <dir>        (any other folder; it is only ever read)
//
// What it does, in order: inventory -> filename dates -> signature check -> probe -> convert into a private staging
// folder (resumable: unchanged sources are not converted twice) -> validate -> atomically replace
// public/demo-media/content and src/demo/sampleContent.json. The last known working seed is kept until the new one
// is complete. Nothing is uploaded anywhere: only local ffmpeg/ffprobe and ImageMagick are used, and the source
// folder is never written to. Private reports (inventory, reconciliation) go to .work/ which is ignored by Git.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { inspectMedia, mediaLimits } from '../src/mediaFormats.ts'
import { calendarDay } from '../src/navigation.ts'
import { stableId } from './import-content.mjs'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const MiB = 1024 * 1024
/** Bump when a conversion recipe changes, so staged files are rebuilt. */
const RECIPE = 'r3'

// ----- budgets (documented in README) ----------------------------------------------------------------------------
export const archiveBudget = {
  /** Cloudflare Pages: 25 MiB per asset. Stricter here, so every file stays comfortable to stream. */
  perAsset: 22 * MiB,
  /**
   * Whole bundled archive. Visitors only download what they open, so this is a hosting/repository budget, not a page weight.
   * Raised from 320 to 640 MiB in DEMO.5 for the travel collection (about 176 MiB more). The visitor quotas are not related and did not change.
   */
  total: 640 * MiB,
  image: { longEdge: 1600, webpQuality: 80, keepJpegUnder: 900 * 1024 },
  video: { longEdge: 1280, crf: 26, keepUnder: 6 * MiB, audioKbps: 96 },
}

// ----- file names ---------------------------------------------------------------------------------------------------
/**
 * Dates are the day of the file name, day.month.year. Handles `8.03.2007.JPG`, `31.12.2016-2.jpg`, `12.02.2026 (1).jpg`,
 * `12.04.2022..jpg` (a stray dot) and `20.12-2021.jpg` (a dash before the year). A suffix is a separate asset of the same day.
 */
const NAME = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})\.?(?:-(\d{1,3})| \((\d{1,3})\))?\.([A-Za-z0-9]+)$/
export function parseName(name) {
  const m = NAME.exec(name)
  if (!m) return undefined
  const [, d, mo, y, dash, paren, ext] = m
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
  return { iso, valid: calendarDay(iso), order: Number(dash ?? paren ?? 0), ext: ext.toLowerCase() }
}

const photoExt = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'])
const videoExt = new Set(['mov', 'mp4', 'm4v', 'avi', 'webm', 'mkv'])
const audioExt = new Set(['mp3', 'm4a', 'aac', 'ogg', 'wav', 'webm'])

/** What the first bytes say the file really is, regardless of its extension. */
export function sniff(head) {
  const s = head.toString('latin1')
  if (s.startsWith('\xff\xd8\xff')) return 'jpeg'
  if (s.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp'
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'AVI ') return 'avi'
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WAVE') return 'wav'
  if (s.startsWith('ID3')) return 'mp3'
  if (s.startsWith('OggS')) return 'ogg'
  if (s.slice(4, 8) === 'ftyp') {
    const brand = s.slice(8, 12)
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'].includes(brand)) return 'heic'
    if (brand === 'qt  ') return 'mov'
    if (brand === 'M4A ') return 'm4a'
    return 'mp4'
  }
  return 'unknown'
}
const kindOf = signature => ['jpeg', 'png', 'webp', 'heic'].includes(signature) ? 'image'
  : ['mov', 'mp4', 'avi'].includes(signature) ? 'video' : ['mp3', 'm4a', 'wav', 'ogg'].includes(signature) ? 'audio' : undefined

// ----- tools ----------------------------------------------------------------------------------------------------------
const exec = async (cmd, args, options = {}) => {
  try { return await run(cmd, args, { maxBuffer: 64 * MiB, windowsHide: true, ...options }) }
  catch (error) { throw new Error(`${cmd} failed: ${String(error.stderr || error.message).trim().split('\n').slice(-6).join(' | ')}`) }
}
const probe = async path => JSON.parse((await exec('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path])).stdout)
const rotationOf = stream => {
  const side = (stream.side_data_list ?? []).find(item => 'rotation' in item)
  return Math.abs(Number(side?.rotation ?? stream.tags?.rotate ?? 0)) % 360
}

// ----- conversions ------------------------------------------------------------------------------------------------------
export async function convertImage(source, info, out) {
  const { longEdge, webpQuality, keepJpegUnder } = archiveBudget.image
  const tall = Math.max(info.width, info.height)
  // A small, upright JPEG/PNG is used as it is: bytes, EXIF, GPS and colour profile untouched.
  if (['jpeg', 'png'].includes(info.signature) && tall <= longEdge && info.size <= keepJpegUnder && (info.orientation ?? 1) === 1 && info.signature !== 'mpo') {
    const file = out + (info.signature === 'jpeg' ? '.jpg' : '.png')
    await copyFile(source, file)
    return { file, recipe: 'unchanged' }
  }
  // Everything else: upright pixels (the orientation tag is applied and reset), at most 1600 px on the long edge, WebP.
  // ImageMagick keeps EXIF, XMP and the ICC colour profile (so Display P3 photos keep their colours).
  const file = out + '.webp'
  const input = info.signature === 'heic' ? `${source}[0]` : `${source}[0]`
  await exec('magick', [input, '-auto-orient', '-resize', `${longEdge}x${longEdge}>`, '-quality', String(webpQuality), '-define', 'webp:method=5', file])
  return { file, recipe: `webp q${webpQuality} <=${longEdge}px` }
}

const hdr = stream => ['arib-std-b67', 'smpte2084'].includes(stream.color_transfer)

export async function convertVideo(source, info, out) {
  const { longEdge, crf, keepUnder, audioKbps } = archiveBudget.video
  const file = out + '.mp4'
  const v = info.video
  const rotated = rotationOf(v) !== 0
  const audioOk = !info.audio || info.audio.codec_name === 'aac'
  const copyable = v.codec_name === 'h264' && ['yuv420p', 'yuvj420p'].includes(v.pix_fmt) && !rotated && audioOk
    && Math.max(v.width, v.height) <= 1920 && info.size <= keepUnder && !hdr(v)
  const common = ['-map_metadata', '0', '-movflags', '+faststart+use_metadata_tags']
  if (copyable) {
    // Same streams, re-wrapped so playback can start before the whole file is downloaded.
    await exec('ffmpeg', ['-v', 'error', '-y', '-i', source, '-map', '0:v:0', ...(info.audio ? ['-map', '0:a:0'] : []), '-c', 'copy', ...common, file])
    return { file, recipe: 'remux (streams unchanged) + faststart' }
  }
  // Display size after the rotation tag is applied (ffmpeg auto-rotates), at most 1280 px on the long edge.
  const w = rotated && rotationOf(v) % 180 === 90 ? v.height : v.width
  const h = rotated && rotationOf(v) % 180 === 90 ? v.width : v.height
  // Full-range (yuvj) sources, such as a Motion-JPEG AVI, are converted to the normal limited range so every browser shows the same contrast.
  const range = /^yuvj/.test(v.pix_fmt) ? ':in_range=pc:out_range=tv' : ''
  const scale = (Math.max(w, h) > longEdge
    ? (w >= h ? `scale=${longEdge}:-2` : `scale=-2:${longEdge}`) : 'scale=trunc(iw/2)*2:trunc(ih/2)*2') + range
  // iPhone HLG / HDR clips are tone-mapped to SDR so colours look right in every browser.
  const tone = hdr(v) ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,' : ''
  const filter = `${tone}${scale},format=yuv420p`
  const args = ['-v', 'error', '-y', '-i', source, '-map', '0:v:0', ...(info.audio ? ['-map', '0:a:0'] : []), '-vf', filter,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    ...(info.audio ? ['-c:a', 'aac', '-b:a', `${audioKbps}k`, '-ac', String(Math.min(2, info.audio.channels ?? 2))] : []), ...common, file]
  await exec('ffmpeg', args)
  return { file, recipe: `h264 crf${crf} <=${longEdge}px${hdr(v) ? ' (HDR tone-mapped)' : ''}${rotated ? ' (rotation applied)' : ''} + aac ${audioKbps}k` }
}

async function convertAudio(source, info, out) {
  if (['mp3', 'm4a'].includes(info.signature)) { const file = out + '.' + info.signature; await copyFile(source, file); return { file, recipe: 'unchanged' } }
  const file = out + '.m4a'
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', source, '-vn', '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '0', '-movflags', '+faststart', file])
  return { file, recipe: 'aac 128k' }
}

// ----- the pipeline -----------------------------------------------------------------------------------------------------
const kb = bytes => bytes >= MiB ? (bytes / MiB).toFixed(2) + ' MiB' : Math.max(1, Math.round(bytes / 1024)) + ' KiB'
const slotOf = (iso, order) => `${iso}--${String(order).padStart(2, '0')}`

export async function inventory(source) {
  const rows = []
  for (const entry of (await readdir(source, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(entry.name)) continue
    if (!entry.isFile()) { rows.push({ name: entry.name, status: 'skipped', reason: 'not a plain file' }); continue }
    const path = join(source, entry.name)
    const info = await stat(path)
    const head = Buffer.alloc(64)
    const handle = await (await import('node:fs/promises')).open(path, 'r')
    try { await handle.read(head, 0, 64, 0) } finally { await handle.close() }
    const parsed = parseName(entry.name)
    const signature = sniff(head)
    const ext = extname(entry.name).slice(1).toLowerCase()
    const kind = kindOf(signature) ?? (photoExt.has(ext) ? 'image' : videoExt.has(ext) ? 'video' : audioExt.has(ext) ? 'audio' : undefined)
    rows.push({ name: entry.name, path, size: info.size, mtimeMs: Math.round(info.mtimeMs), parsed, signature, kind, ext })
  }
  return rows
}

export async function readDiary() {
  const file = JSON.parse(await readFile(join(root, 'tools/archive/diary.json'), 'utf8'))
  return file.entries
}

/** Dates that cannot be read from a file name can be fixed by the owner here, never guessed. */
async function readOverrides() {
  try { return JSON.parse(await readFile(join(root, 'tools/archive/date-overrides.json'), 'utf8')).dates ?? {} } catch { return {} }
}

export async function main(argv = process.argv.slice(2)) {
  const option = name => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined }
  const source = resolve(option('--source') ?? join(root, 'temp'))
  const dry = argv.includes('--dry-run')
  const work = join(root, '.work')
  const stage = join(work, 'stage')
  await mkdir(stage, { recursive: true })

  const errors = [], warnings = []
  const overrides = await readOverrides()
  const rows = await inventory(source)
  const held = []
  for (const row of rows) {
    if (row.status) continue
    const override = overrides[row.name]
    if (override && calendarDay(override)) row.parsed = { ...(row.parsed ?? { order: 0 }), iso: override, valid: true, overridden: true }
    if (!row.parsed) { row.status = 'held'; row.reason = 'file name is not day.month.year'; held.push(row); continue }
    if (!row.parsed.valid) { row.status = 'held'; row.reason = `impossible calendar date ${row.parsed.iso}`; held.push(row); continue }
    if (!row.kind) { row.status = 'held'; row.reason = `unsupported or unreadable format (${row.signature})`; held.push(row); continue }
    const wanted = row.ext
    const okExt = row.kind === 'image' ? photoExt.has(wanted) : row.kind === 'video' ? videoExt.has(wanted) : audioExt.has(wanted)
    if (!okExt) warnings.push(`${row.name}: the contents are ${row.signature} but the extension is .${row.ext}`)
    const same = rows.filter(other => other !== row && other.parsed?.valid && other.parsed.iso === row.parsed.iso && other.parsed.order === row.parsed.order && other.kind === row.kind && !other.status)
    if (same.length) warnings.push(`${row.name}: another file has the same date and number`)
  }
  const usable = rows.filter(row => !row.status)
  // A stable position within the day: the number in the name, then the name itself.
  usable.sort((a, b) => a.parsed.iso.localeCompare(b.parsed.iso) || a.parsed.order - b.parsed.order || a.name.localeCompare(b.name))
  const used = new Map()
  for (const row of usable) {
    let slot = slotOf(row.parsed.iso, row.parsed.order)
    for (let n = 1; used.has(slot); n++) slot = slotOf(row.parsed.iso, row.parsed.order) + '-' + n // collision guard: two names, one number
    used.set(slot, row.name)
    row.slot = slot
  }

  // ---- convert (private staging, resumable) ----
  if (!dry) {
    const ledgerPath = join(stage, 'ledger.json')
    let ledger = {}
    try { ledger = JSON.parse(await readFile(ledgerPath, 'utf8')) } catch { /* first run */ }
    let done = 0
    for (const row of usable) {
      done++
      const stamp = `${RECIPE}:${row.size}:${row.mtimeMs}`
      const known = ledger[row.name]
      if (known && known.stamp === stamp && existsSync(join(stage, known.file))) { row.out = known.file; row.recipe = known.recipe; row.skipped = true; continue }
      const out = join(stage, row.slot)
      let info = { signature: row.signature, size: row.size }
      if (row.kind === 'image') {
        const [w, h, orientation] = (await exec('magick', ['identify', '-format', '%w %h %[orientation]', `${row.path}[0]`])).stdout.trim().split(' ')
        info = { ...info, width: Number(w), height: Number(h), orientation: ({ TopLeft: 1, Undefined: 1, '': 1 })[orientation] ?? 0 }
      } else {
        const p = await probe(row.path)
        info = { ...info, video: p.streams.find(s => s.codec_type === 'video'), audio: p.streams.find(s => s.codec_type === 'audio'), duration: Number(p.format.duration) }
        if (row.kind === 'video' && !info.video) { row.status = 'held'; row.reason = 'no video stream'; held.push(row); continue }
      }
      try {
        const result = row.kind === 'image' ? await convertImage(row.path, info, out) : row.kind === 'video' ? await convertVideo(row.path, info, out) : await convertAudio(row.path, info, out)
        row.out = basename(result.file)
        row.recipe = result.recipe
        row.sourceDuration = info.duration
        ledger[row.name] = { stamp, file: row.out, recipe: row.recipe }
        await writeFile(ledgerPath, JSON.stringify(ledger, null, 1))
        console.log(`[${done}/${usable.length}] ${row.name} -> ${row.out} (${row.recipe})`)
      } catch (error) { row.status = 'error'; row.reason = error.message; errors.push(`${row.name}: ${error.message}`) }
    }
  }

  // ---- validate staged outputs ----
  let total = 0
  const outputs = []
  if (!dry) {
    for (const row of usable) {
      if (row.status || !row.out) continue
      const path = join(stage, row.out)
      const size = (await stat(path)).size
      const bytes = await readFile(path)
      const mimeByExt = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' }
      let checked
      try { checked = await inspectMedia(row.kind, new Blob([bytes]), mimeByExt[extname(row.out)]) } catch (error) { row.status = 'error'; row.reason = error.message; errors.push(`${row.name}: ${error.message}`); continue }
      if (size > archiveBudget.perAsset) { row.status = 'error'; row.reason = `output is ${kb(size)}, over the ${kb(archiveBudget.perAsset)} per-file budget`; errors.push(`${row.name}: ${row.reason}`); continue }
      const meta = { width: 0, height: 0, duration: undefined }
      if (row.kind === 'image') {
        const [w, h] = (await exec('magick', ['identify', '-format', '%w %h', `${path}[0]`])).stdout.trim().split(' ').map(Number)
        Object.assign(meta, { width: w, height: h })
      } else {
        const p = await probe(path)
        const v = p.streams.find(s => s.codec_type === 'video')
        const duration = Number(p.format.duration)
        Object.assign(meta, { width: v?.width ?? 0, height: v?.height ?? 0, duration })
        if (row.sourceDuration && Math.abs(duration - row.sourceDuration) > Math.max(0.35, row.sourceDuration * 0.01)) {
          row.status = 'error'; row.reason = `duration changed from ${row.sourceDuration.toFixed(2)}s to ${duration.toFixed(2)}s`; errors.push(`${row.name}: ${row.reason}`); continue
        }
        if (row.kind === 'video' && (!v || v.codec_name !== 'h264')) { row.status = 'error'; row.reason = 'output is not H.264'; errors.push(`${row.name}: ${row.reason}`); continue }
      }
      total += size
      row.outSize = size
      row.mime = checked.mime
      row.meta = meta
      outputs.push(row)
    }
    if (total > archiveBudget.total) errors.push(`The bundled archive is ${kb(total)}, over the ${kb(archiveBudget.total)} budget.`)
  }

  // ---- diary text, matched to the files by exact name ----
  const entries = await readDiary()
  const byName = new Map(usable.map(row => [row.name, row]))
  const dayNotes = new Map(), captions = new Map(), seenEntryDates = new Set()
  for (const entry of entries) {
    if (!calendarDay(entry.date)) { errors.push(`diary.json: ${entry.date} is not a real date`); continue }
    if (seenEntryDates.has(entry.date)) errors.push(`diary.json: ${entry.date} appears twice`)
    seenEntryDates.add(entry.date)
    if (entry.day) dayNotes.set(entry.date, entry.day)
    for (const [name, text] of Object.entries(entry.media ?? {})) {
      const row = byName.get(name)
      if (!row) { errors.push(`diary.json: ${entry.date} refers to ${name}, which is not an importable file`); continue }
      if (row.parsed.iso !== entry.date) { errors.push(`diary.json: ${name} is dated ${row.parsed.iso} but the text is filed under ${entry.date}`); continue }
      if (text) captions.set(name, text)
    }
    if (entry.day && !usable.some(row => row.parsed.iso === entry.date)) warnings.push(`diary.json: ${entry.date} has a day note but no media; it is kept as a text-only day`)
  }
  const uncaptioned = usable.filter(row => !captions.has(row.name) && !dayNotes.has(row.parsed.iso))

  // ---- manifest ----
  const dates = [...new Set([...usable.map(row => row.parsed.iso), ...dayNotes.keys()])].sort()
  const days = []
  for (const date of dates) {
    const files = usable.filter(row => row.parsed.iso === date && (dry || row.out))
    const items = []
    if (dayNotes.has(date)) items.push({ key: 'text:' + date, text: dayNotes.get(date), row: undefined })
    for (const row of files) items.push({ key: 'asset:' + row.name, text: captions.get(row.name) ?? null, row })
    // A clearly synthetic order inside the day: eight o'clock, then a steady gap. The interface never shows these as times for archive entries.
    const start = 8 * 60, end = 22 * 60
    const gap = items.length < 2 ? 0 : Math.max(1, Math.min(70, Math.floor((end - start) / (items.length - 1))))
    days.push({
      when: { date }, label: date,
      items: items.map((item, index) => {
        const minutes = start + index * gap
        const entry = { id: stableId('memory:' + item.key), clock: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
          text: item.text, note: null, asset: null, refined: null, proposal: null }
        if (item.row && item.row.out) {
          entry.asset = { id: stableId('asset:' + item.row.name), file: 'content/' + item.row.out, filename: item.row.out, mime: item.row.mime, size: item.row.outSize,
            kind: item.row.kind, ...(item.row.meta?.width ? { width: item.row.meta.width, height: item.row.meta.height } : {}),
            ...(item.row.meta?.duration ? { duration: Math.round(item.row.meta.duration * 10) / 10 } : {}) }
        }
        return entry
      }),
    })
  }
  const manifest = { version: 1, source: 'archive', days }

  // ---- private reports ----
  const kinds = { image: 0, video: 0, audio: 0 }
  for (const row of outputs) kinds[row.kind]++
  const report = {
    generated: new Date().toISOString(), source, recipe: RECIPE,
    counts: { found: rows.length, importable: usable.length, imported: outputs.length, held: held.length, errors: errors.length, ...kinds,
      memories: days.reduce((n, d) => n + d.items.length, 0), dates: days.length, years: new Set(days.map(d => d.label.slice(0, 4))).size, diaryTexts: captions.size + dayNotes.size },
    outputBytes: total,
    held: held.map(row => ({ name: row.name, reason: row.reason })),
    inventory: rows.map(row => ({ source: row.name, date: row.parsed?.iso, order: row.parsed?.order, type: row.kind, signature: row.signature, sourceBytes: row.size,
      output: row.out, outputBytes: row.outSize, recipe: row.recipe, status: row.status ?? (dry ? 'planned' : 'imported'), reason: row.reason,
      caption: captions.has(row.name) ? 'file' : dayNotes.has(row.parsed?.iso) ? 'day' : 'none' })),
    warnings, errors,
  }
  await writeFile(join(work, 'inventory.json'), JSON.stringify(report, null, 1))
  await writeFile(join(work, 'inventory.csv'), ['source,date,order,type,source_bytes,output,output_bytes,status,caption,recipe,reason',
    ...report.inventory.map(r => [r.source, r.date, r.order, r.type, r.sourceBytes, r.output, r.outputBytes, r.status, r.caption, r.recipe, r.reason].map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(','))].join('\n'))

  for (const warning of warnings) console.warn('warning: ' + warning)
  console.log(`\nFound ${rows.length} files: ${usable.length} importable, ${held.length} held.`)
  for (const row of held) console.log(`  HELD ${row.name}: ${row.reason}`)
  console.log(`Files without any caption: ${uncaptioned.length}`)
  if (dry) { console.log('Dry run: nothing converted, nothing written except .work/inventory.*'); return report }
  if (errors.length) {
    for (const error of errors) console.error('error: ' + error)
    console.error(`\n${errors.length} problem(s). The existing seed was left untouched.`)
    process.exitCode = 1
    return report
  }

  // ---- atomic replace: stage the whole public folder, then swap ----
  const target = join(root, 'public/demo-media/content')
  const next = join(work, 'content.next')
  const previous = join(work, 'content.previous')
  await rm(next, { recursive: true, force: true })
  await mkdir(next, { recursive: true })
  for (const row of outputs) await copyFile(join(stage, row.out), join(next, row.out))
  await rm(previous, { recursive: true, force: true })
  if (existsSync(target)) await rename(target, previous)
  await rename(next, target)
  await writeFile(join(root, 'src/demo/sampleContent.json'), JSON.stringify(manifest) + '\n')
  console.log(`\nImported ${outputs.length} files (${kb(total)}) on ${days.length} dates; ${report.counts.memories} memories. Seed replaced.`)
  return report
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('error: ' + error.message); process.exitCode = 1 })
}
