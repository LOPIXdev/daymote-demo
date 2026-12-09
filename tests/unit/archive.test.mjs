import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { archiveBudget, parseName, sniff } from '../../tools/import-archive.mjs'
import { summarizeDays, tallyText, yearSpan } from '../../src/diary/archiveIndex.ts'
import { bundledFiles, content, contentRows, seedRows } from '../../src/demo/seed.ts'
import { demoLimits } from '../../src/demo/limits.ts'
import { inspectMedia } from '../../src/mediaFormats.ts'
import { memoryRecord } from '../../src/records.ts'
import { DEFAULT_JOURNAL_ZONE, isArchive, journalDay } from '../../src/memories.ts'

const root = new URL('../../', import.meta.url)
const dir = fileURLToPath(new URL('public/demo-media/', root))

test('file names: single digits, upper case extensions, suffixes, stray dots and odd separators', () => {
  const cases = {
    '8.03.2007.JPG': ['2007-03-08', 0], '23.04.2007.jpg': ['2007-04-23', 0], '31.12.2016-2.jpg': ['2016-12-31', 2],
    '10.04.2024-2.MOV': ['2024-04-10', 2], '05.12.2025-2.heic': ['2025-12-05', 2], '12.02.2026 (3).JPG': ['2026-02-12', 3],
    '12.04.2022..jpg': ['2022-04-12', 0], '20.12-2021.jpg': ['2021-12-20', 0], '17.09.2024-2.mov': ['2024-09-17', 2],
  }
  for (const [name, [iso, order]] of Object.entries(cases)) {
    const parsed = parseName(name)
    assert.ok(parsed?.valid, name)
    assert.deepEqual([parsed.iso, parsed.order], [iso, order], name)
  }
  // an impossible date is recognised, never "corrected"
  assert.equal(parseName('35.05.2022-2.jpg').valid, false)
  assert.equal(parseName('30.02.2017.jpg').valid, false)
  assert.equal(parseName('29.02.2023.jpg').valid, false)
  assert.equal(parseName('29.02.2024.jpg').valid, true)
  assert.equal(parseName('holiday.jpg'), undefined)
})

test('signatures decide the type, not the extension', () => {
  assert.equal(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpeg')
  assert.equal(sniff(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1')), 'heic')
  assert.equal(sniff(Buffer.from('\0\0\0\x14ftypqt  \0\0\0\0', 'latin1')), 'mov')
  assert.equal(sniff(Buffer.from('RIFF\0\0\0\0AVI LIST', 'latin1')), 'avi')
  assert.equal(sniff(Buffer.from('not a media file at all', 'latin1')), 'unknown')
})

test('the archive index is derived from day counts: years, months, first and latest day, and an honest span', () => {
  const summary = summarizeDays({ '2007-03-08': 1, '2007-03-14': 2, '2007-04-23': 1, '2016-12-31': 3, '2026-02-12': 5, '2026-06-17': 0 })
  assert.deepEqual([summary.earliestYear, summary.latestYear], [2007, 2026])
  const y2007 = summary.years.get(2007)
  assert.deepEqual([y2007.populated, y2007.memories, y2007.first, y2007.last, y2007.latestMonth], [3, 4, '2007-03-08', '2007-04-23', '2007-04'])
  assert.deepEqual(y2007.months.map((on, i) => on ? i + 1 : 0).filter(Boolean), [3, 4])
  assert.equal(summary.years.has(2020), false, 'an empty year is not made up')
  assert.equal(summary.years.get(2026).populated, 1, 'a zero count is not a populated day')
  assert.deepEqual(summary.months.get('2007-03').days, { '2007-03-08': 1, '2007-03-14': 2 })
  assert.equal(tallyText(1, 1), '1 day with memories, 1 memory')
  assert.equal(tallyText(3, 4), '3 days with memories, 4 memories')
  // the span starts at the earliest populated year, reaches the current year, never hardcodes either end
  const span = yearSpan(summary, 2026, 2026)
  assert.equal(span[0], 2026); assert.equal(span.at(-1), 2007); assert.equal(span.length, 20)
  assert.deepEqual(yearSpan(summarizeDays({}), 2026, 2026), [2026])
  assert.deepEqual(yearSpan(summarizeDays({ '1998-05-01': 1 }), 2001, 2001), [2001, 2000, 1999, 1998])
  assert.equal(yearSpan(summary, 2026, 1999).at(-1), 1999, 'a year being viewed stays reachable')
})

test('the shipped archive: every record valid, ids unique, nothing in the future, dates match the media', () => {
  const anchor = '2026-12-09'
  const { memories } = seedRows(anchor, 'archive')
  assert.ok(memories.length >= 200, 'archive has content: ' + memories.length)
  assert.equal(new Set(memories.map(row => row.id)).size, memories.length)
  const assets = memories.flatMap(row => row.record.assets)
  assert.equal(new Set(assets.map(asset => asset.id)).size, assets.length)
  for (const row of memories) {
    assert.equal(row.visitor, false)
    assert.ok(isArchive(row.record))
    assert.equal(row.record.capture_offset_minutes, null, 'no claimed capture time')
    memoryRecord(JSON.parse(JSON.stringify(row.record)))
    assert.ok(journalDay(row.record.captured_at, DEFAULT_JOURNAL_ZONE) <= anchor)
  }
  // dated like their manifest day
  for (const day of content.days) for (const item of day.items) {
    const found = memories.find(row => row.id === item.id).record
    assert.equal(journalDay(found.captured_at, DEFAULT_JOURNAL_ZONE), day.when.date)
  }
  // a later anchor changes nothing: the seed uses fixed dates, never "N days ago"
  assert.equal(JSON.stringify(contentRows('2027-05-01').memories.map(row => row.record.captured_at)), JSON.stringify(contentRows(anchor).memories.map(row => row.record.captured_at)))
  const years = new Set(memories.map(row => row.record.captured_at.slice(0, 4)))
  assert.ok(years.has('2007') && years.has('2026'), [...years].join())
})

test('every bundled archive file exists, matches its recorded size and signature, and fits the hosting budget', async () => {
  const onDisk = new Set((await readdir(dir + 'content')))
  const used = new Set()
  let total = 0
  for (const day of content.days) for (const item of day.items) {
    if (!item.asset) continue
    const { asset } = item
    assert.ok(asset.file.startsWith('content/') && !asset.file.includes('..'), asset.file)
    const name = asset.file.slice('content/'.length)
    assert.ok(onDisk.has(name), 'missing file: ' + name)
    used.add(name)
    const info = await stat(dir + asset.file)
    assert.equal(info.size, asset.size, name)
    assert.ok(info.size <= archiveBudget.perAsset, `${name} is ${info.size} bytes`)
    assert.ok(info.size <= demoLimits.assetBytes)
    const checked = await inspectMedia(asset.kind, new Blob([await readFile(dir + asset.file)]), asset.mime)
    assert.equal(checked.mime, asset.mime, name)
    assert.equal(bundledFiles[asset.id], asset.file, 'lazy reference exists for ' + asset.id)
    total += info.size
  }
  assert.deepEqual([...onDisk].filter(name => !used.has(name)), [], 'no stray files are shipped')
  assert.ok(total <= archiveBudget.total, `archive is ${total} bytes`)
})

test('seed media is a lazy reference: archive rows never carry bytes and never count against visitor limits', () => {
  const { memories } = seedRows('2026-12-09', 'archive')
  assert.ok(memories.every(row => row.visitor === false))
  const json = JSON.stringify(memories)
  assert.ok(!json.includes('data:') && !json.includes('Blob'), 'metadata only')
  assert.ok(json.length < 400_000, 'metadata stays small: ' + json.length)
  const seeded = memories.reduce((sum, row) => sum + row.record.assets.reduce((a, b) => a + b.size_bytes, 0), 0)
  assert.ok(seeded > demoLimits.mediaBytes, 'the seed is bigger than the visitor media limit, which is fine because it is not counted')
})

test('the public diary text is clean: no reconciliation notes, no instructions, no placeholders', () => {
  const texts = content.days.flatMap(day => day.items.flatMap(item => [item.text, item.note].filter(Boolean)))
  assert.ok(texts.length >= 150)
  for (const text of texts) {
    assert.ok(text.length >= 8 && text.length <= 600, text) // a photo caption can be a few words: "The queue."
    assert.ok(!/VERIFY|Match:|Editorial note|TODO|placeholder|lorem|\bundefined\b|\bnull\b/i.test(text), text)
    assert.ok(!/in this photo|you can see/i.test(text), text)
  }
  const joined = texts.join('\n')
  for (const name of ['Metin2', 'Kali Linux', 'The Godfather', 'The Green Mile', 'İzmir', 'Şirince', 'Ortaköy', 'Galata Tower', 'Amsterdam', 'Cologne', 'Naples', 'Rome', 'Colosseum', 'Kreuzberg', 'Eiffel Tower', 'Dexter', 'Lopi', 'ESP32']) {
    assert.ok(joined.includes(name), name)
  }
  for (const uncertain of ['Kanser', 'Arkutermaz', 'Balhala', 'Maman', 'Manneken']) assert.ok(!joined.includes(uncertain), 'unconfirmed name left out: ' + uncertain)
})
