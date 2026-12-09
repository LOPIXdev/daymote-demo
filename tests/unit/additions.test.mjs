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

const reconciliation = JSON.parse(await readFile(new URL('tools/archive/reconciliation.json', root), 'utf8'))
const travelIds = new Set([...reconciliation.added.map(row => row.id), ...reconciliation.passages.map(row => row.id)])

test('the 242 earlier memories keep their ids, text, notes, refined versions and media kinds after the travel files were added (DEMO.5)', () => {
  const earlier = content.days.flatMap(day => day.items).filter(item => !travelIds.has(item.id))
  assert.equal(earlier.length, 242)
  assert.equal(reconciliation.counts.sourceFiles, 189)
  assert.equal(reconciliation.added.length + reconciliation.merged.length, 189, 'every supplied file is either a new memory or the original of an earlier one')
  // sha256 of the sorted ids, texts, notes, refined text, proposals and media identity of the 242 memories of DEMO.4 (commit 1853c65).
  const record = earlier.map(item => ({ id: item.id, text: item.text, note: item.note, refined: item.refined, proposal: item.proposal,
    asset: item.asset ? { id: item.asset.id, kind: item.asset.kind, mime: item.asset.mime } : null })).sort((x, y) => x.id < y.id ? -1 : 1)
  assert.equal(createHash('sha256').update(JSON.stringify(record)).digest('hex'), 'f89abf6b606b93cae3883868a577716602c1c428fea2380521da0142ace8ec99')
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
  assert.equal(rows.length, 242 + reconciliation.added.length + reconciliation.passages.length)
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

test('day locations come from each memory’s own place: mixed days name both, unknown days show none, visitor days keep the time zone', async () => {
  const { dayPlace } = await import('../../src/diary/places.ts')
  const { countries } = await import('../../src/places.ts')
  const rows = contentRows('2026-12-09').memories.map(row => row.record)
  const on = date => rows.filter(record => journalDay(record.captured_at, DEFAULT_JOURNAL_ZONE) === date)
  assert.equal(dayPlace('2026-07-16', on('2026-07-16'), 'Europe/Istanbul'), 'Belgrade, Serbia')
  assert.equal(dayPlace('2026-07-21', on('2026-07-21'), 'Europe/Istanbul'), 'Pristina, Kosovo')
  assert.equal(dayPlace('2025-09-14', on('2025-09-14'), 'Europe/Istanbul'), 'Paris, France')
  assert.equal(dayPlace('2024-09-22', on('2024-09-22'), 'Europe/Istanbul'), 'Naples → Rome, Italy', 'one country, two cities')
  assert.equal(dayPlace('2026-02-10', on('2026-02-10'), 'Europe/Istanbul'), 'Copenhagen, Denmark → Zurich, Switzerland', 'two countries on one day')
  assert.equal(dayPlace('2017-01-17', on('2017-01-17'), 'Europe/Istanbul'), undefined, 'no place known: no claim')
  assert.equal(dayPlace('2027-01-01', [], 'Europe/Istanbul'), 'Europe/Istanbul', 'an empty date keeps the zone')
  // every place names a country of the passport, and only archive memories have one: nothing is ever invented for the rest
  const codes = new Set(countries.map(country => country.cc))
  const placed = rows.filter(record => record.place)
  assert.ok(placed.length > 250)
  for (const record of placed) assert.ok(codes.has(record.place.cc), record.id + ' ' + record.place.cc)
  assert.deepEqual([...new Set(placed.map(record => record.place.cc))].sort(), [...codes].sort(), 'every stamp has memories in a fresh session')
  assert.ok(rows.some(record => !record.place), 'memories whose place is unknown stay without one')
})
