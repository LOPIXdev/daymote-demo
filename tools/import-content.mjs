// Development-time tool: turns an owner-prepared folder of fictional sample content into the demo's immutable seed data.
//
//   npm run content:import                      (reads ..\daymote-demo-content next to this repository)
//   npm run content:import -- --source <dir>    (any other folder you name; nothing else is ever read)
//   npm run content:import -- --dry-run         (validate and print the inventory, write nothing)
//   npm run content:clear                       (go back to the synthetic sample diary)
//
// It reads ONLY the folder you name, never follows links out of it, never modifies it, and writes only
// src/demo/sampleContent.json and public/demo-media/content/. It has no network access and is not part of the shipped site.
import { createHash } from 'node:crypto'
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspectMedia, mediaLimits, safeFilename } from '../src/mediaFormats.ts'
import { calendarDay } from '../src/navigation.ts'
import { validText } from '../src/memories.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const MiB = 1024 * 1024

// ----- the content contract ---------------------------------------------------------------------------------------
const media = {
  '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.png': ['image', 'image/png'], '.webp': ['image', 'image/webp'],
  '.mp3': ['audio', 'audio/mpeg'], '.m4a': ['audio', 'audio/mp4'], '.aac': ['audio', 'audio/aac'], '.ogg': ['audio', 'audio/ogg'], '.wav': ['audio', 'audio/wav'],
  '.mp4': ['video', 'video/mp4'], '.webm': ['video', 'video/webm'],
}
/** Kept small on purpose: these ship with every visit. Over a budget is a warning; over the total is an error. */
const budgets = { image: 0.8 * MiB, audio: 3 * MiB, video: 6 * MiB, total: 25 * MiB }
const MAX_PER_DAY = 40

// ----- helpers -----------------------------------------------------------------------------------------------------
export function folderDay(name) {
  if (name === 'today') return { when: { daysAgo: 0 } }
  if (name === 'yesterday') return { when: { daysAgo: 1 } }
  const ago = /^(\d{1,4})-days?-ago$/.exec(name)
  if (ago && Number(ago[1]) > 0) return { when: { daysAgo: Number(ago[1]) } }
  if (name === 'previous-month') return { when: { previousMonth: true } }
  if (/^\d{4}-\d{2}-\d{2}$/.test(name) && calendarDay(name)) return { when: { date: name } }
  return undefined
}

/** A stable, valid UUID derived from a key, so the same folder and file name always give the same id. */
export function stableId(key) {
  const h = createHash('sha256').update('daymote-demo-content:' + key).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

function imageSize(bytes, mime) {
  try {
    if (mime === 'image/png') return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
    if (mime === 'image/jpeg') {
      let at = 2
      while (at < bytes.length - 9) {
        if (bytes[at] !== 0xff) { at += 1; continue }
        const marker = bytes[at + 1]
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) }
        at += 2 + bytes.readUInt16BE(at + 2)
      }
    }
    if (mime === 'image/webp') {
      const kind = bytes.toString('ascii', 12, 16)
      if (kind === 'VP8X') return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) }
      if (kind === 'VP8 ') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
      if (kind === 'VP8L') { const b = bytes.readUInt32LE(21); return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) } }
    }
  } catch { /* dimensions are only a report; an unreadable header is caught by the signature check */ }
  return undefined
}

const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'
const kb = bytes => bytes >= MiB ? (bytes / MiB).toFixed(2) + ' MiB' : Math.max(1, Math.round(bytes / 1024)) + ' KiB'

// ----- the import ----------------------------------------------------------------------------------------------------
export async function readContent(source) {
  const errors = [], warnings = []
  const real = await realpath(source)
  const inside = file => file === real || file.startsWith(real + sep)
  const days = []
  const folders = (await readdir(real, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
  for (const folder of folders) {
    if (folder.name.startsWith('.') || folder.isFile()) { if (!folder.name.startsWith('.') && !/^(readme|license)/i.test(folder.name)) warnings.push(`Ignored file at the top level: ${folder.name}`); continue }
    const found = folderDay(folder.name)
    if (!folder.isDirectory() || !found) { warnings.push(`Ignored "${folder.name}": not today, yesterday, N-days-ago, previous-month or an ISO date (YYYY-MM-DD).`); continue }
    const dir = join(real, folder.name)
    const stems = new Map()
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const label = `${folder.name}/${entry.name}`
      if (entry.name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(entry.name)) continue
      const path = join(dir, entry.name)
      const info = await lstat(path)
      if (info.isSymbolicLink() || !info.isFile()) { warnings.push(`Ignored ${label}: only plain files are read.`); continue }
      if (!inside(await realpath(path))) { errors.push(`${label}: resolves outside the content folder.`); continue }
      if (!safeFilename(entry.name)) { errors.push(`${label}: unsafe file name.`); continue }
      const companion = /^(\d{1,3})-(.+?)\.(note|proposal|refined)\.txt$/i.exec(entry.name)
      const main = /^(\d{1,3})-(.+?)(\.[A-Za-z0-9]+)$/.exec(entry.name)
      if (!companion && !main) { warnings.push(`Ignored ${label}: names look like 01-morning.txt or 02-coffee.jpg.`); continue }
      const [, number, name] = companion ?? main
      const stem = `${number.padStart(3, '0')}-${name}`
      const item = stems.get(stem) ?? { stem, number: Number(number), name, path: undefined, kind: undefined, parts: {} }
      stems.set(stem, item)
      if (companion) { item.parts[companion[3].toLowerCase()] = { path, label }; continue }
      const ext = main[3].toLowerCase()
      const type = ext === '.txt' ? ['text', 'text/plain'] : media[ext]
      if (!type) { warnings.push(`Ignored ${label}: ${ext} is not a supported format.`); stems.delete(stem); continue }
      if (item.path) { errors.push(`${label}: two files share the number and name ${stem}.`); continue }
      Object.assign(item, { path, label, kind: type[0], declared: type[1], ext })
    }
    const numbers = new Map()
    const items = []
    for (const item of [...stems.values()].sort((a, b) => a.number - b.number || a.stem.localeCompare(b.stem))) {
      if (!item.path) {
        for (const part of Object.values(item.parts)) errors.push(`${part.label}: no matching memory file ${item.stem}.* in this folder.`)
        continue
      }
      if (numbers.has(item.number)) errors.push(`${folder.name}: the number ${String(item.number).padStart(2, '0')} is used by both ${numbers.get(item.number)} and ${item.stem}. Numbers set the order, so each must be unique.`)
      numbers.set(item.number, item.stem)
      items.push(item)
    }
    if (items.length > MAX_PER_DAY) errors.push(`${folder.name}: ${items.length} memories on one day; the demo supports up to ${MAX_PER_DAY}.`)
    if ('date' in found.when && found.when.date > new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())) errors.push(`${folder.name}: a fixed date in the future would never appear in the archive.`)
    if (!items.length) { warnings.push(`${folder.name}: no memories found.`); continue }
    days.push({ folder: folder.name, when: found.when, items })
  }
  return { days, errors, warnings }
}

const readText = async (path, label, errors) => {
  try {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path)).replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim()
    if (!raw) { errors.push(`${label}: the file is empty.`); return undefined }
    if (!validText(raw)) { errors.push(`${label}: use up to 10,000 characters.`); return undefined }
    return raw
  } catch { errors.push(`${label}: not valid UTF-8 text.`); return undefined }
}

export async function buildManifest(source) {
  const { days, errors, warnings } = await readContent(source)
  const out = [], files = [], inventory = []
  let total = 0
  const names = new Set()
  for (const group of days) {
    // Today's memories sit in the early morning so they are never later than the visitor's clock; other days spread out to the evening.
    const isToday = 'daysAgo' in group.when && group.when.daysAgo === 0
    const start = isToday ? 6 * 60 + 30 : 8 * 60
    const end = isToday ? 11 * 60 + 59 : 22 * 60
    const gap = group.items.length < 2 ? 0 : Math.max(1, Math.min(isToday ? 20 : 70, Math.floor((end - start) / (group.items.length - 1))))
    const items = []
    for (const [index, item] of group.items.entries()) {
      const key = `${group.folder}/${item.stem}`
      const clockMinutes = start + index * gap
      const entry = { id: stableId('memory:' + key), clock: `${String(Math.floor(clockMinutes / 60)).padStart(2, '0')}:${String(clockMinutes % 60).padStart(2, '0')}`, text: null, note: null, asset: null, refined: null, proposal: null }
      const row = { day: group.folder, order: item.stem, kind: item.kind, file: basename(item.path), size: 0, detail: '' }
      if (item.kind === 'text') {
        entry.text = await readText(item.path, item.label, errors) ?? null
        row.size = entry.text?.length ?? 0
        row.detail = `${entry.text?.length ?? 0} characters`
      } else {
        const bytes = await readFile(item.path)
        row.size = bytes.length
        try {
          const checked = await inspectMedia(item.kind, new Blob([bytes]), item.declared)
          const file = `content/${slug(group.folder)}--${slug(item.stem)}.${checked.extension}`
          if (names.has(file)) errors.push(`${item.label}: becomes ${file}, which another file already uses.`)
          names.add(file)
          const size = item.kind === 'image' ? imageSize(bytes, checked.mime) : undefined
          entry.asset = { id: stableId('asset:' + key), file, filename: basename(item.path), mime: checked.mime, size: bytes.length, kind: item.kind, ...(size ?? {}) }
          files.push({ from: item.path, file })
          total += bytes.length
          if (bytes.length > budgets[item.kind]) warnings.push(`${item.label} is ${kb(bytes.length)}. Over ${kb(budgets[item.kind])} makes every visit heavier; consider optimising it (see README).`)
          row.detail = `${checked.mime}, ${kb(bytes.length)}` + (size ? `, ${size.width}x${size.height} ${size.height > size.width ? 'portrait' : size.width > size.height ? 'landscape' : 'square'}` : '')
        } catch (error) { errors.push(`${item.label}: ${error.message}`) }
      }
      if (item.parts.note) { entry.note = await readText(item.parts.note.path, item.parts.note.label, errors) ?? null; row.detail += entry.note ? ', with note' : '' }
      for (const part of ['proposal', 'refined']) {
        if (!item.parts[part]) continue
        if (item.kind !== 'text') { errors.push(`${item.parts[part].label}: a ${part} belongs to a text memory.`); continue }
        const text = await readText(item.parts[part].path, item.parts[part].label, errors)
        if (part === 'proposal') entry.proposal = text ?? null
        else if (text) entry.refined = { id: stableId('revision:' + key), text }
        row.detail += part === 'proposal' ? ', with simulated AI proposal' : ', with refined text'
      }
      if (item.parts.proposal && item.parts.refined) errors.push(`${group.folder}/${item.stem}: use either .proposal.txt or .refined.txt, not both.`)
      items.push(entry)
      inventory.push({ ...row, clock: entry.clock, whenKey: group.folder })
    }
    out.push({ when: group.when, label: group.folder, items })
  }
  const rank = day => 'daysAgo' in day.when ? day.when.daysAgo : 'previousMonth' in day.when ? 100000 : 200000 + Number(day.when.date.replaceAll('-', ''))
  out.sort((a, b) => rank(a) - rank(b))
  const position = new Map(out.map((day, index) => [day.label, index]))
  inventory.sort((a, b) => position.get(a.whenKey) - position.get(b.whenKey))
  return { manifest: { version: 1, source: basename(source), days: out }, files, errors, warnings, inventory, total }
}

// ----- command line -----------------------------------------------------------------------------------------------------
async function main() {
  const args = process.argv.slice(2)
  const option = name => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined }
  const manifestPath = resolve(option('--manifest') ?? join(root, 'src/demo/sampleContent.json'))
  const mediaDir = resolve(option('--media-dir') ?? join(root, 'public/demo-media/content'))
  if (basename(mediaDir) !== 'content') throw new Error('The media directory must be named "content": nothing else is ever deleted.')

  if (args.includes('--clear')) {
    await rm(mediaDir, { recursive: true, force: true })
    await writeFile(manifestPath, JSON.stringify({ version: 1, source: null, days: [] }, null, 2) + '\n')
    console.log('Imported content removed. The synthetic sample diary is active again.')
    return
  }

  const source = resolve(option('--source') ?? join(root, '..', 'daymote-demo-content'))
  if (source === root.replace(/[\\/]$/, '') || relative(source, root) === '' || relative(root, source).split(sep)[0] !== '..') throw new Error('Name a content folder outside this repository.')
  let found
  try { found = await lstat(source) } catch { found = undefined }
  if (!found?.isDirectory()) {
    console.log(`No content folder at ${source}.\nNothing was changed: the synthetic sample diary stays active. See "Sample content" in README.md for the folder layout.`)
    process.exitCode = 2
    return
  }

  const { manifest, files, errors, warnings, inventory, total } = await buildManifest(source)
  if (!manifest.days.length && !errors.length) errors.push('No usable memories were found. Expected folders such as today, yesterday, 3-days-ago, previous-month or 2026-05-02.')
  if (total > budgets.total && !args.includes('--allow-large')) errors.push(`The bundled media totals ${kb(total)}, over the ${kb(budgets.total)} budget. Optimise the files (see README) or pass --allow-large.`)
  for (const warning of warnings) console.warn('warning: ' + warning)
  if (errors.length) {
    for (const error of errors) console.error('error: ' + error)
    console.error(`\n${errors.length} problem${errors.length === 1 ? '' : 's'} found. Nothing was written.`)
    process.exitCode = 1
    return
  }
  console.log(`\nSource: ${source}`)
  console.table(inventory.map(row => ({ day: row.day, order: row.order, time: row.clock, kind: row.kind, file: row.file, detail: row.detail })))
  console.log(`${inventory.length} memories on ${manifest.days.length} days, ${files.length} media files, ${kb(total)} of media.`)
  if (args.includes('--dry-run')) { console.log('Dry run: nothing was written.'); return }
  await rm(mediaDir, { recursive: true, force: true })
  await mkdir(mediaDir, { recursive: true })
  for (const { from, file } of files) await copyFile(from, join(mediaDir, file.slice('content/'.length)))
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  console.log(`Wrote ${relative(root, manifestPath)} and ${files.length} files in ${relative(root, mediaDir)}. Run "npm run build" next.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('error: ' + error.message); process.exitCode = 1 })
}
