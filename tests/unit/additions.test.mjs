import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { bundledFiles, content, contentRows } from '../../src/demo/seed.ts'
import { inspectMedia } from '../../src/mediaFormats.ts'
import { DEFAULT_JOURNAL_ZONE, journalDay } from '../../src/memories.ts'
import { summarizeDays } from '../../src/diary/archiveIndex.ts'
import { stableId } from '../../tools/import-content.mjs'
import { PAGES_LIMIT, allSoundFiles } from '../../tools/make-sounds.mjs'

const root = new URL('../../', import.meta.url)
const pub = fileURLToPath(new URL('public/', root))
const NEW_DAYS = ['2026-11-29', '2026-12-09']

test('the 187 previously approved days are byte-for-byte unchanged by the additions', () => {
  const before = content.days.filter(day => !NEW_DAYS.includes(day.when.date))
  assert.equal(before.length, 187)
  assert.equal(before.reduce((n, day) => n + day.items.length, 0), 237)
  // sha256 of JSON.stringify(days) of src/demo/sampleContent.json at DEMO.3 (commit 538fc0b): ids, text, media and order.
  assert.equal(createHash('sha256').update(JSON.stringify(before)).digest('hex'), '82358d3aac8eea6fca58fb88295171036944c93c0d395e49bf484e8daefe92cd')
})

test('the two new dated memories: dates, order, text, media and deterministic ids', () => {
  const [a, b] = NEW_DAYS.map(date => content.days.find(day => day.when.date === date))
  assert.ok(a && b)
  assert.deepEqual(content.days.map(day => day.label), [...content.days.map(day => day.label)].sort(), 'chronological')
  assert.deepEqual(content.days.slice(-2).map(day => day.label), NEW_DAYS)
  assert.equal(a.items.length, 2); assert.equal(b.items.length, 3)
  assert.match(a.items[0].text, /^The backend is finally done!/)
  assert.equal(a.items[0].asset, null)
  assert.equal(a.items[1].text, 'A little message from the developer.')
  assert.deepEqual([a.items[1].asset.kind, a.items[1].asset.mime, a.items[1].asset.file], ['audio', 'audio/mp4', 'content/2026-11-29--00.m4a'])
  assert.match(b.items[0].text, /^So, here we are\./)
  assert.match(b.items[0].text, /You've got an hour to make this diary yours/)
  assert.equal(b.items[1].text, 'Oh, you found me!')
  assert.deepEqual([b.items[1].asset.kind, b.items[1].asset.mime], ['audio', 'audio/mp4'])
  assert.equal(b.items[2].asset.kind, 'image'); assert.equal(b.items[2].asset.mime, 'image/jpeg')
  assert.deepEqual([b.items[2].asset.width, b.items[2].asset.height], [720, 1280], 'not cropped or resized')
  assert.match(b.items[2].text, /^One last little snapshot from the making of Daymote\./)
  // no long passage is repeated as both a text memory and a caption
  for (const day of [a, b]) for (const item of day.items.slice(1)) assert.ok(item.text.length < 200 || item.asset.kind === 'image')
  // ids follow the importer's rule, so a re-run gives the same ids
  assert.equal(a.items[0].id, stableId('memory:text:2026-11-29'))
  assert.equal(b.items[2].asset.id, stableId('asset:09.12.2026.JPG'))
})

test('new memories appear in the archive index and in fresh sessions (and so in a reset)', () => {
  const rows = contentRows('2026-12-09').memories
  const byDay = {}
  for (const row of rows) { const d = journalDay(row.record.captured_at, DEFAULT_JOURNAL_ZONE); byDay[d] = (byDay[d] ?? 0) + 1 }
  assert.equal(byDay['2026-11-29'], 2); assert.equal(byDay['2026-12-09'], 3)
  const summary = summarizeDays(byDay)
  assert.equal(summary.months.get('2026-11').days['2026-11-29'], 2)
  assert.equal(summary.months.get('2026-12').days['2026-12-09'], 3)
  assert.equal(summary.years.get(2026).last, '2026-12-09')
  assert.equal(rows.length, 237 + 5)
  assert.ok(bundledFiles[content.days.at(-1).items[1].asset.id])
  // the audio memory is filed as a voice recording so it renders as a cassette
  const audio = rows.find(row => row.id === content.days.at(-1).items[1].id).record
  assert.equal(audio.capture_method, 'audio_recording'); assert.equal(audio.original_audio_asset_id, audio.assets[0].id)
})

test('the new voice recordings and photograph are intact browser-playable files', async () => {
  for (const day of content.days.slice(-2)) for (const item of day.items) {
    if (!item.asset) continue
    const bytes = await readFile(pub + 'demo-media/' + item.asset.file)
    assert.equal(bytes.length, item.asset.size)
    const checked = await inspectMedia(item.asset.kind, new Blob([bytes]), item.asset.mime)
    assert.equal(checked.mime, item.asset.mime)
  }
  const voice = content.days.slice(-2).flatMap(d => d.items).filter(i => i.asset?.kind === 'audio')
  assert.deepEqual(voice.map(i => Math.round(i.asset.duration)), [84, 93])
})

test('every file in public/ is under the Cloudflare Pages 25 MiB limit; the music is a streamed loop of 20 to 30 minutes', async () => {
  const walk = async dir => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(async e => e.isDirectory() ? walk(dir + e.name + '/') : [[dir + e.name, (await stat(dir + e.name)).size]]))).flat()
  for (const [file, size] of await walk(pub)) assert.ok(size < PAGES_LIMIT, `${file} is ${size} bytes`)
  const sounds = new Set(await readdir(pub + 'sounds'))
  for (const file of allSoundFiles) assert.ok(sounds.has(file), 'missing sound ' + file)
  assert.equal(sounds.size, allSoundFiles.length, 'no stray sound files')
  const music = (await stat(pub + 'sounds/jazz-loop.mp3')).size
  assert.ok(music > 10 * 1024 * 1024 && music < 20 * 1024 * 1024, 'music is ' + music)
})

test('day locations come only from the diary text: known places are shown, unknown days show none, visitor days keep the time zone', async () => {
  const { dayPlace } = await import('../../src/diary/places.ts')
  const { default: places } = await import('../../src/demo/places.json', { with: { type: 'json' } })
  const archiveDates = new Set(content.days.map(day => day.when.date))
  for (const date of Object.keys(places.places)) assert.ok(archiveDates.has(date), 'a place for a day that is not in the archive: ' + date)
  const rows = contentRows('2026-12-09').memories.map(row => row.record)
  const on = date => rows.filter(record => journalDay(record.captured_at, DEFAULT_JOURNAL_ZONE) === date)
  assert.equal(dayPlace('2026-06-19', on('2026-06-19'), 'Europe/Istanbul'), 'Serbia')
  assert.equal(dayPlace('2023-07-18', on('2023-07-18'), 'Europe/Istanbul'), 'Amsterdam, Netherlands')
  assert.equal(dayPlace('2025-09-12', on('2025-09-12'), 'Europe/Istanbul'), 'Paris, France')
  assert.equal(dayPlace('2017-01-17', on('2017-01-17'), 'Europe/Istanbul'), undefined, 'no place named: no claim')
  assert.equal(dayPlace('2027-01-01', [], 'Europe/Istanbul'), 'Europe/Istanbul', 'an empty date keeps the zone')
  // no day claims Istanbul unless its own text says so
  for (const [date, place] of Object.entries(places.places)) if (/Istanbul/.test(place)) {
    const text = on(date).map(r => r.original_text ?? '').join(' ')
    assert.match(text, /Istanbul|Ortaköy|Bosphorus|Taksim|Galata|sister|museum/i, date)
  }
})
