import assert from 'node:assert/strict'
import test from 'node:test'
import { bundledFiles, curatedProposal, hasCuratedProposal, seedRows } from '../../src/demo/seed.ts'
import { normalizeStamp } from '../../src/demo/localApi.ts'
import { memoryRecord, revision } from '../../src/records.ts'
import { dayItems, journalContent } from '../../src/day.ts'
import { DEFAULT_JOURNAL_ZONE, journalDay, originalOf, shiftDay } from '../../src/memories.ts'

const anchors = ['2026-12-08', '2027-01-01', '2027-03-31', '2028-02-29', '2026-07-15']

test('every sample record passes the interface validators, for any day of the year', () => {
  for (const anchor of anchors) {
    const { memories, revisions } = seedRows(anchor, 'fixture')
    for (const row of memories) { assert.equal(row.visitor, false); memoryRecord(JSON.parse(JSON.stringify(row.record))) }
    for (const { revision: item } of revisions) revision(item)
    assert.equal(new Set(memories.map(row => row.id)).size, memories.length)
  }
})

test('the sample covers three to five days across at least two calendar months and none is in the future', () => {
  for (const anchor of anchors) {
    const days = [...new Set(seedRows(anchor, 'fixture').memories.map(row => journalDay(row.record.captured_at, DEFAULT_JOURNAL_ZONE)))].sort()
    assert.ok(days.length >= 3 && days.length <= 5, anchor + ' ' + days.length)
    assert.ok(new Set(days.map(day => day.slice(0, 7))).size >= 2, anchor + ' ' + days)
    assert.ok(days.every(day => day <= anchor), anchor)
    assert.ok(days.includes(anchor), 'today has sample content: ' + anchor)
  }
})

test('the sample covers every media kind, both photo orientations, notes and a refined example', async () => {
  const { memories } = seedRows('2026-12-08', 'fixture')
  const kinds = new Set(memories.flatMap(row => row.record.assets.map(asset => asset.kind)))
  assert.deepEqual([...kinds].sort(), ['audio', 'image', 'video'])
  const manifest = (await import('../../src/demo/sampleMedia.json', { with: { type: 'json' } })).default
  const shapes = new Set(Object.entries(manifest).filter(([key]) => key.startsWith('photo')).map(([, v]) => v.w > v.h ? 'landscape' : 'portrait'))
  assert.deepEqual([...shapes].sort(), ['landscape', 'portrait'])
  assert.ok(memories.some(row => row.record.original_note))
  const refined = memories.filter(row => row.record.current_revision)
  assert.ok(refined.some(row => row.record.current_revision.kind === 'accepted'))
  assert.ok(refined.some(row => row.record.current_revision.kind === 'manual'))
  for (const row of memories) for (const asset of row.record.assets) assert.ok(bundledFiles[asset.id], 'bundled: ' + asset.id)
  const audio = memories.find(row => row.record.capture_method === 'audio_recording').record
  assert.equal(audio.original_audio_asset_id, audio.assets[0].id)
})

test('the original dataset is immutable: originals are preserved beside refined revisions, and seeding never shares state', () => {
  const first = seedRows('2026-12-08', 'fixture')
  const snapshot = JSON.stringify(first)
  first.memories[0].record.original_text = 'changed by a visitor'
  first.memories[0].record.assets.length = 0
  assert.equal(JSON.stringify(seedRows('2026-12-08', 'fixture')), snapshot)
  const refined = first.memories.find(row => row.record.current_revision?.kind === 'accepted').record
  assert.notEqual(refined.current_revision.text, refined.original_text)
  assert.equal(journalContent({ kind: 'synced', record: refined }, 'original').text, refined.original_text)
  assert.equal(journalContent({ kind: 'synced', record: refined }, 'refined').text, refined.current_revision.text)
})

test('curated simulated suggestions exist only for the exact sample text', () => {
  const { memories } = seedRows('2026-12-08', 'fixture')
  const withProposal = memories.filter(row => hasCuratedProposal(row.id, row.record.current_revision?.text ?? originalOf(row.record)))
  assert.equal(withProposal.length, 2)
  const [{ id, record }] = withProposal
  assert.ok(curatedProposal(id, originalOf(record)))
  assert.equal(curatedProposal(id, originalOf(record) + ' edited'), undefined)
  assert.equal(curatedProposal('00000000-0000-4000-8000-000000000000', originalOf(record)), undefined)
})

test('days list in chronological order and entries stay on their journal day', () => {
  const { memories } = seedRows('2026-12-08', 'fixture')
  const records = memories.map(row => row.record)
  const today = dayItems(records, '2026-12-08', DEFAULT_JOURNAL_ZONE)
  assert.equal(today.length, 3)
  assert.deepEqual(today.map(item => item.record.captured_at), [...today.map(item => item.record.captured_at)].sort())
  assert.equal(dayItems(records, shiftDay('2026-12-08', -30), DEFAULT_JOURNAL_ZONE).length, 0)
})

test('capture stamps are normalized to six-digit UTC and keep sub-millisecond order', () => {
  assert.equal(normalizeStamp('2026-12-08T10:00:00.123Z'), '2026-12-08T10:00:00.123000Z')
  assert.equal(normalizeStamp('2026-12-08T10:00:00+03:00'), '2026-12-08T07:00:00.000000Z')
  assert.equal(normalizeStamp('2026-12-08T10:00:00.123456Z'), '2026-12-08T10:00:00.123456Z')
  assert.throws(() => normalizeStamp('not a date'), /invalid/)
})
