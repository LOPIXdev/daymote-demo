import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { content, contentRows } from '../../src/demo/seed.ts'
import { journalDay, DEFAULT_JOURNAL_ZONE } from '../../src/memories.ts'
import { journalLink, placeLink, readRoute } from '../../src/navigation.ts'
import { countries, countryOf, placeLabel, placeRoute, summarizePlaces, takenLabel } from '../../src/places.ts'

const root = new URL('../../', import.meta.url)
const json = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'))
const travel = await json('tools/archive/travel.json')
const reconciliation = await json('tools/archive/reconciliation.json')
const stamps = await json('tools/archive/stamps.json')

test('the passport lists twelve countries, each with a stamp file, and Kosovo is a country of its own', () => {
  assert.equal(countries.length, 12)
  assert.deepEqual(countries.map(country => country.cc).sort(), ['AL', 'AT', 'CH', 'CZ', 'DE', 'DK', 'FR', 'IT', 'NL', 'RS', 'TR', 'XK'])
  assert.equal(countryOf('XK').name, 'Kosovo'); assert.equal(countryOf('TR').name, 'Türkiye')
  assert.equal(countryOf('ZZ'), undefined); assert.equal(countryOf(undefined), undefined)
  assert.equal(new Set(countries.map(country => country.stamp)).size, 12)
})

test('place labels: city and country where known, the country alone otherwise, nothing for a memory without a place', () => {
  assert.equal(placeLabel({ cc: 'IT', city: 'Naples' }), 'Naples, Italy')
  assert.equal(placeLabel({ cc: 'IT' }), 'Italy')
  assert.equal(placeLabel(undefined), undefined)
  assert.equal(placeLabel({ cc: 'ZZ', city: 'Nowhere' }), undefined, 'an unknown country is never invented into a label')
  assert.equal(placeRoute([{ cc: 'IT', city: 'Bari' }, { cc: 'IT', city: 'Naples' }, { cc: 'IT', city: 'Naples' }]), 'Bari → Naples, Italy')
  assert.equal(placeRoute([{ cc: 'XK', city: 'Pristina' }, undefined, { cc: 'RS', city: 'Belgrade' }]), 'Pristina, Kosovo → Belgrade, Serbia')
  assert.equal(placeRoute([{ cc: 'DK' }, { cc: 'DK', city: 'Copenhagen' }]), 'Copenhagen, Denmark')
  assert.equal(placeRoute([undefined, undefined]), undefined)
  assert.equal(takenLabel('2026-02-09T16:28:00+01:00'), '9 Feb 2026, 16:28', 'the local time as written, not converted')
  assert.equal(takenLabel(undefined), undefined)
})

test('summaries count real memories, only those with a place, and follow deletions', () => {
  const records = [{ place: { cc: 'IT', city: 'Rome' } }, { place: { cc: 'IT', city: 'Rome' } }, { place: { cc: 'IT' } }, { place: { cc: 'DK', city: 'Copenhagen' } }, {}, { place: { cc: 'ZZ' } }]
  const summary = summarizePlaces(records)
  assert.deepEqual(summary.map(row => [row.cc, row.count]), [['IT', 3], ['DK', 1]], 'stamp order; unplaced and unknown places count nowhere')
  assert.deepEqual(summary[0].cities, [{ city: 'Rome', count: 2 }, { city: null, count: 1 }])
  assert.deepEqual(summarizePlaces(records.slice(3)).map(row => row.cc), ['DK'], 'a country with nothing left drops out')
})

test('the places address: #places/IT opens a country, an unknown code is the cover, links round-trip, the view survives', () => {
  assert.deepEqual(readRoute('#places/IT'), { kind: 'places', cc: 'IT' })
  assert.deepEqual(readRoute('#places/it'), { kind: 'places', cc: 'IT' })
  assert.deepEqual(readRoute('#places/XK?view=refined'), { kind: 'places', cc: 'XK', view: 'refined' })
  assert.deepEqual(readRoute('#places/ZZ'), { kind: 'cover' })
  assert.deepEqual(readRoute('#places'), { kind: 'cover' })
  assert.deepEqual(readRoute('#places/IT/more'), { kind: 'cover' })
  assert.equal(placeLink('IT'), '#places/IT'); assert.equal(placeLink('IT', 'refined'), '#places/IT?view=refined')
  assert.equal(journalLink({ kind: 'places', cc: 'DE' }, 'original'), '#places/DE')
})

test('every supplied file is accounted for exactly once, with a real date, a known country and a recorded basis', () => {
  assert.equal(travel.new.length, 189)
  assert.equal(new Set(travel.new.map(row => row.src)).size, 189, 'no file twice')
  const added = new Set(reconciliation.added.map(row => row.src)), merged = new Set(reconciliation.merged.map(row => row.src))
  for (const row of travel.new) assert.ok(added.has(row.src) !== merged.has(row.src), 'accounted for once: ' + row.src)
  assert.equal(added.size + merged.size, 189)
  for (const row of travel.new) {
    assert.match(row.date, /^\d{4}-\d\d-\d\d$/); assert.match(row.time, /^\d\d:\d\d$/)
    assert.ok(countryOf(row.cc), row.src + ' has a country')
    assert.ok(['exif', 'quicktime', 'modified', 'inferred'].includes(row.dateBasis), row.dateBasis)
    assert.ok(['gps', 'neighbors', 'visual', 'offset', 'folder'].includes(row.placeBasis), row.placeBasis)
    if (row.placeBasis === 'gps') assert.ok(Array.isArray(row.gps) && row.gps.length === 2, 'GPS basis needs coordinates: ' + row.src)
    assert.ok(!row.date.startsWith('2026-12-09'), 'the export stamp is never a capture date: ' + row.src)
  }
  assert.equal(reconciliation.merged.length, 5, 'five exact duplicates, each mapped to the earlier memory')
  for (const row of reconciliation.merged) assert.ok(row.into.startsWith('content/') && row.id.length === 36)
})

test('the seed carries each memory\'s place: new files keep their coordinates and capture time, countries add up, visitors have none', () => {
  const rows = contentRows('2026-12-09').memories.map(row => row.record)
  const placed = rows.filter(record => record.place)
  const summary = summarizePlaces(rows)
  assert.equal(summary.length, 12)
  assert.equal(summary.reduce((sum, row) => sum + row.count, 0), placed.length)
  assert.equal(rows.length, content.days.reduce((sum, day) => sum + day.items.length, 0))
  const withGps = placed.filter(record => record.place.lat !== undefined)
  assert.ok(withGps.length > 100, 'original coordinates kept: ' + withGps.length)
  for (const record of withGps) assert.ok(Math.abs(record.place.lat) <= 90 && Math.abs(record.place.lon) <= 180 && (record.place.taken === undefined || /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(record.place.taken)), record.id)
  // a memory's journal day equals the date the travel file says, whatever the capture hour was
  const dates = new Map(reconciliation.added.map(row => [row.id, row.date]))
  for (const record of rows) if (dates.has(record.id)) assert.equal(journalDay(record.captured_at, DEFAULT_JOURNAL_ZONE), dates.get(record.id), record.id)
  // the 12 February memories of the friends day moved with their note, and the day no longer claims Copenhagen for Switzerland
  const copenhagen = rows.filter(record => record.place?.cc === 'DK')
  assert.ok(copenhagen.every(record => record.place.city === 'Copenhagen'))
  assert.ok(rows.filter(record => record.place?.cc === 'CH').every(record => record.place.city === 'Zurich'))
})

test('twelve stamps: normalised WebP files of one size, each matched by what it shows, with provenance and the open rights flagged', async () => {
  assert.equal(stamps.stamps.length, 12)
  assert.match(stamps.about, /NOT been confirmed/)
  const bySlug = Object.fromEntries(stamps.stamps.map(stamp => [stamp.cc, stamp]))
  for (const country of countries) {
    const stamp = bySlug[country.cc]
    assert.ok(stamp, country.cc)
    assert.equal(stamp.output, `public/stamps/${country.stamp}.webp`)
    const file = await readFile(new URL(stamp.output, root))
    assert.equal(file.subarray(0, 4).toString('latin1'), 'RIFF'); assert.equal(file.subarray(8, 12).toString('latin1'), 'WEBP')
    assert.equal(stamp.dimensions, '360 360')
    assert.ok((await stat(new URL(stamp.output, root))).size < 60 * 1024)
  }
  // matched by visual identity, not by file name
  assert.match(bySlug.DE.source, /^Ireland Seal/); assert.match(bySlug.DE.note, /Ireland/); assert.match(bySlug.DE.reads, /GERMANY/)
  assert.match(bySlug.XK.reads, /PRIZREN/); assert.match(bySlug.NL.source, /^953566921128369948/)
  assert.match(bySlug.IT.note, /Ireland/)
})
