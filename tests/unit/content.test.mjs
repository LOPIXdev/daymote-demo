import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildManifest, folderDay, stableId } from '../../tools/import-content.mjs'
import { contentRows, resolveContentDay } from '../../src/demo/seed.ts'
import { memoryRecord, revision } from '../../src/records.ts'
import { dayItems, journalContent } from '../../src/day.ts'
import { UUID, journalDay, shiftDay, DEFAULT_JOURNAL_ZONE } from '../../src/memories.ts'

const media = name => new URL('../../public/demo-media/' + name, import.meta.url)
// Fixture files are this project's own generated sample media and placeholder sentences, never owner content.
async function fixture(layout) {
  const dir = await mkdtemp(join(tmpdir(), 'daymote-content-'))
  for (const [path, value] of Object.entries(layout)) {
    await mkdir(join(dir, path, '..'), { recursive: true })
    if (value instanceof URL) await cp(value, join(dir, path))
    else await writeFile(join(dir, path), value)
  }
  return dir
}
const good = () => ({
  'today/01-morning.txt': 'A short placeholder line.',
  'today/02-window.webp': media('photo-window.webp'), 'today/02-window.note.txt': 'A caption.',
  'today/03-long.txt': 'Original wording.', 'today/03-long.proposal.txt': 'Tidied wording.',
  'yesterday/01-walk.webp': media('photo-river.webp'), 'yesterday/02-tune.mp3': media('melody.mp3'),
  'yesterday/03-tidy.txt': 'First.\r\nSecond.', 'yesterday/03-tidy.refined.txt': 'Refined.',
  '3-days-ago/01-clip.mp4': media('clip-dusk.mp4'),
  'previous-month/01-sketch.webp': media('photo-sketch.webp'),
  '2026-05-02/01-fixed.txt': 'A fixed date.',
  'notes.docx': 'ignored', 'today/readme.md': 'ignored',
})

test('folder names map to relative days, the previous month and explicit ISO dates', () => {
  assert.deepEqual(folderDay('today'), { when: { daysAgo: 0 } })
  assert.deepEqual(folderDay('yesterday'), { when: { daysAgo: 1 } })
  assert.deepEqual(folderDay('3-days-ago'), { when: { daysAgo: 3 } })
  assert.deepEqual(folderDay('7-days-ago'), { when: { daysAgo: 7 } })
  assert.deepEqual(folderDay('previous-month'), { when: { previousMonth: true } })
  assert.deepEqual(folderDay('2026-05-02'), { when: { date: '2026-05-02' } })
  for (const bad of ['tomorrow', '0-days-ago', '2026-02-30', 'misc', '2026-5-2']) assert.equal(folderDay(bad), undefined, bad)
})

test('relative dates resolve from the session day and keep their dates all session', () => {
  assert.equal(resolveContentDay({ daysAgo: 0 }, '2026-12-08'), '2026-12-08')
  assert.equal(resolveContentDay({ daysAgo: 3 }, '2026-12-08'), '2026-12-05')
  assert.equal(resolveContentDay({ daysAgo: 8 }, '2026-12-03'), '2026-11-25')
  assert.equal(resolveContentDay({ previousMonth: true }, '2026-12-08'), '2026-11-15')
  assert.equal(resolveContentDay({ previousMonth: true }, '2026-01-31'), '2025-12-15')
  assert.equal(resolveContentDay({ previousMonth: true }, '2026-03-01'), '2026-02-15')
  assert.equal(resolveContentDay({ date: '2026-05-02' }, '2026-12-08'), '2026-05-02')
})

test('a prepared folder becomes valid, ordered, deterministic seed data', async () => {
  const dir = await fixture(good())
  try {
    const first = await buildManifest(dir)
    assert.deepEqual(first.errors, [])
    assert.equal(first.warnings.length, 2, 'unrelated files are reported, not read')
    const again = await buildManifest(dir)
    assert.deepEqual(again.manifest, first.manifest, 'stable ids and order on every run')
    const labels = first.manifest.days.map(day => day.label)
    assert.deepEqual(labels, ['today', 'yesterday', '3-days-ago', 'previous-month', '2026-05-02'])
    const today = first.manifest.days[0].items
    assert.deepEqual(today.map(item => item.clock), ['06:30', '06:50', '07:10'], 'numbers decide the order')
    assert.equal(today[1].note, 'A caption.', 'a .note.txt belongs to its media, it is not a separate memory')
    assert.equal(today.length, 3)
    assert.equal(today[2].proposal, 'Tidied wording.')
    assert.equal(first.manifest.days[1].items[2].text, 'First.\nSecond.', 'line endings are normalised')
    assert.equal(first.manifest.days[1].items[2].refined.text, 'Refined.')
    assert.equal(first.manifest.days[0].items[1].asset.height, 1125, 'image dimensions are read from the header')
    assert.ok(first.files.every(file => file.file.startsWith('content/')))
    for (const item of first.manifest.days.flatMap(day => day.items)) assert.ok(UUID.test(item.id), item.id)
    assert.equal(stableId('memory:today/001-morning'), stableId('memory:today/001-morning'))
    assert.notEqual(stableId('a'), stableId('b'))

    // the manifest drives the real seed builder, and what comes out passes the same validators the app uses
    const anchor = '2026-12-08'
    const { memories, revisions } = contentRows(anchor, first.manifest)
    assert.equal(memories.length, 9)
    for (const row of memories) { memoryRecord(row.record); assert.equal(row.visitor, false) }
    for (const { revision: r } of revisions) revision(r)
    const days = new Set(memories.map(row => journalDay(row.record.captured_at, DEFAULT_JOURNAL_ZONE)))
    assert.deepEqual([...days].sort(), ['2026-05-02', '2026-11-15', '2026-12-05', '2026-12-07', '2026-12-08'])
    const yesterday = memories.filter(row => journalDay(row.record.captured_at, DEFAULT_JOURNAL_ZONE) === shiftDay(anchor, -1)).map(row => row.record)
    assert.deepEqual(yesterday.map(r => r.capture_method), ['media_import', 'audio_recording', 'text'])
    assert.equal(yesterday[2].current_revision.text, 'Refined.')
    assert.equal(yesterday[2].original_text, 'First.\nSecond.', 'the original is preserved beside the refined text')
    assert.equal(dayItems(yesterday, shiftDay(anchor, -1), DEFAULT_JOURNAL_ZONE).length, 3)
    assert.equal(journalContent({ kind: 'synced', record: yesterday[2] }, 'refined').text, 'Refined.')
    assert.equal(journalContent({ kind: 'synced', record: yesterday[2] }, 'original').text, 'First.\nSecond.')
    // a different session day moves relative content but never changes its content, ids or order
    const later = contentRows('2027-01-20', first.manifest).memories.map(row => row.id)
    assert.deepEqual(later, memories.map(row => row.id))
    // a fixed date later than the session day is not shown rather than being unreachable
    assert.equal(contentRows('2026-04-01', first.manifest).memories.some(row => row.record.original_text === 'A fixed date.'), false)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('problems are reported together and nothing partial is accepted', async () => {
  const dir = await fixture({
    'today/01-a.txt': 'ok', 'today/01-b.txt': 'same number',
    'today/05-orphan.note.txt': 'no memory file',
    'today/06-fake.jpg': 'this is text pretending to be a photo',
    'today/07-empty.txt': '   ',
    'yesterday/01-clip.mp4': media('clip-dusk.mp4'), 'yesterday/01-clip.proposal.txt': 'a proposal for a video',
    'yesterday/02-both.txt': 'x', 'yesterday/02-both.proposal.txt': 'p', 'yesterday/02-both.refined.txt': 'r',
    '2999-01-01/01-future.txt': 'future',
    'sometime/01-x.txt': 'x',
  })
  try {
    const { errors, warnings } = await buildManifest(dir)
    const all = errors.join('\n')
    assert.match(all, /number 01 is used by both/)
    assert.match(all, /05-orphan\.note\.txt: no matching memory file/)
    assert.match(all, /06-fake\.jpg: Unsupported format or file contents/)
    assert.match(all, /07-empty\.txt: the file is empty/)
    assert.match(all, /proposal belongs to a text memory/)
    assert.match(all, /either \.proposal\.txt or \.refined\.txt/)
    assert.match(all, /2999-01-01: a fixed date in the future/)
    assert.ok(warnings.some(w => /sometime/.test(w)))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('files over the media contract are rejected', async () => {
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(16 * 1024 * 1024)])
  const dir = await fixture({ 'today/01-big.png': png })
  try {
    const { errors } = await buildManifest(dir)
    assert.match(errors.join('\n'), /01-big\.png: Choose a file up to 15 MiB/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
