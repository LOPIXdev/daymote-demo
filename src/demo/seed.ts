import { DEFAULT_JOURNAL_ZONE, shiftDay, type AssetMetadata, type MemoryRecord, type Place, type Revision } from '../memories.ts'
import media from './sampleMedia.json' with { type: 'json' }
import importedContent from './sampleContent.json' with { type: 'json' }

/**
 * The curated diary every session starts from. It is plain data: nothing here is ever mutated. A session copies these
 * metadata rows into IndexedDB when it starts (and again on reset), so visitor changes can never alter the original
 * dataset. The media they point to is never copied: it stays a lazy reference to a static file next to the app.
 *
 * Two datasets exist. The demo ships the owner's personal archive (src/demo/sampleContent.json, written by
 * `npm run archive:import`). The automated tests build with `--mode fixture`, which swaps in the small fictional fixture
 * diary below, so destructive tests never depend on the owner's content. The fixture's media is created for this
 * project, see ASSETS.md.
 */
export type MemoryRow = { id: string, visitor: boolean, record: MemoryRecord }
export type SeedRows = { memories: MemoryRow[], revisions: { memoryId: string, revision: Revision }[] }
export type SampleKey = keyof typeof media
export const sampleMedia = media

/**
 * Owner-prepared sample content, produced by `npm run content:import` (see README). It is empty in the repository until the
 * owner supplies content, and then the synthetic diary below is used. Every id and every file path in it is plain data.
 */
export type ContentAsset = { id: string, file: string, filename: string, mime: string, size: number, kind: AssetMetadata['kind'], width?: number, height?: number, duration?: number }
export type ContentItem = { id: string, clock: string, text: string | null, note: string | null, asset: ContentAsset | null, refined: { id: string, text: string } | null, proposal: string | null, place?: Place }
export type ContentDay = { when: { daysAgo: number } | { previousMonth: true } | { date: string }, label: string, items: ContentItem[] }
export type ContentManifest = { version: 1, source: string | null, days: ContentDay[] }
export const content = importedContent as ContentManifest
declare const __DEMO_FIXTURE__: boolean | undefined
/** True in the test build (`vite build --mode fixture`): the fictional fixture diary is seeded instead of the archive. */
export const fixtureMode = typeof __DEMO_FIXTURE__ !== 'undefined' && __DEMO_FIXTURE__ === true
export const hasArchive = content.days.some(day => day.items.length > 0)
export const usesImportedContent = hasArchive && !fixtureMode
export type SeedSource = 'archive' | 'fixture'

const syntheticFiles: Record<string, SampleKey> = {
  'dede0a01-0000-4000-8000-000000000001': 'photo-window',
  'dede0a02-0000-4000-8000-000000000002': 'photo-river',
  'dede0a03-0000-4000-8000-000000000003': 'audio-melody',
  'dede0a04-0000-4000-8000-000000000004': 'photo-sketch',
  'dede0a05-0000-4000-8000-000000000005': 'photo-sunset',
  'dede0a06-0000-4000-8000-000000000006': 'video-dusk',
}
/**
 * Bundled files are served as static assets. They are never copied into IndexedDB or counted against the visitor's limits.
 * The fixture's few files stay known in every build, so a session that started before the archive shipped keeps working
 * until it expires or is reset (a reset plants the current dataset).
 */
export const bundledFiles: Record<string, string> = {
  ...Object.fromEntries(Object.entries(syntheticFiles).map(([assetId, key]) => [assetId, media[key].file])),
  ...Object.fromEntries(content.days.flatMap(day => day.items.flatMap(item => item.asset ? [[item.asset.id, item.asset.file] as const] : []))),
}

const asset = (id: string, kind: AssetMetadata['kind'], key: SampleKey, display_filename: string): AssetMetadata =>
  ({ id, kind, display_filename, mime_type: media[key].mime, size_bytes: media[key].size, state: 'ready' })

// The journal zone has no daylight saving, so a fixed +03:00 offset is exact.
const at = (day: string, clock: string, seconds = 0) => {
  const [h, m] = clock.split(':').map(Number)
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCHours(h - 3, m, seconds)
  return date.toISOString().replace(/\.\d{3}Z$/, '.000000Z')
}
const later = (stamp: string, seconds: number) => new Date(Date.parse(stamp) + seconds * 1000).toISOString().replace(/\.\d{3}Z$/, '.000000Z')

type Spec = {
  n: number, day: string, clock: string, method: MemoryRecord['capture_method'], text?: string, note?: string,
  assets?: AssetMetadata[], audioId?: string,
}
const id = (n: number) => `dede${String(n).padStart(4, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`
const revisionId = (n: number) => `dede${String(n).padStart(4, '0')}-0000-4000-9000-${String(n).padStart(12, '0')}`

function memory(spec: Spec, current: Revision | null = null): MemoryRecord {
  const captured = at(spec.day, spec.clock)
  const dictated = spec.method === 'dictation'
  return {
    id: id(spec.n), captured_at: captured, received_at: later(captured, 4), capture_method: spec.method, source: 'web',
    capture_offset_minutes: 180, capture_zone: DEFAULT_JOURNAL_ZONE,
    original_text: dictated || !spec.text ? null : spec.text, original_transcript: dictated ? spec.text ?? null : null,
    transcript_segments: dictated && spec.text ? [spec.text] : [], original_note: spec.note ?? null,
    original_audio_asset_id: spec.audioId ?? null, assets: spec.assets ?? [], state: 'ready',
    version: current ? current.result_version : 0, current_revision: current,
  }
}

// ----- the five sample days -------------------------------------------------------------------------------------

const morningPassage = 'I keep thinking about how mornings used to be a race. Today I let the cat sit on my notebook and wrote down what I could hear instead: the radiator ticking, a bicycle bell two streets over, the neighbour’s radio finding a station. It is strange what turns into a memory. I think I will remember this one, mostly because nothing happened in it.'

const zineText = 'Started the little zine about our street. Sixteen pages, one for every shop between the bakery and the bridge.\n\nI spent the afternoon at the desk with tracing paper and the good pencil, drawing the awning of the florist three times before it looked like itself. The tailor has promised to let me sketch inside on Thursday if I bring him something to read.\n\nWhat surprised me is how slow it all is, in a good way. Nobody is waiting for this. It can be crooked and a bit late and still be mine.'
const zineRefined = 'Started the little zine about our street: sixteen pages, one for every shop between the bakery and the bridge.\n\nI spent the afternoon at the desk with tracing paper and the good pencil, drawing the florist’s awning three times before it looked like itself. The tailor has promised to let me sketch inside on Thursday if I bring him something to read.\n\nWhat surprised me is how slow it all is, in a good way. Nobody is waiting for this. It can be crooked and a bit late and still be mine.'

const platformText = 'Remembered what Mina said on the platform last week, right as the train was pulling in: “You don’t have to finish a thought before you start living inside the next one.” I laughed, and then I did not stop thinking about it for three stops.\n\nI wrote it down only now because I wanted to be sure I had it right. I am not sure I did. But the feeling is accurate: lighter, as if someone had opened a window in a room I did not know was stuffy.\n\nI should tell her it landed.'
const platformTidy = 'Mina said something on the platform last week, just as the train pulled in: “You don’t have to finish a thought before you start living inside the next one.” I laughed, and then kept thinking about it for three stops.\n\nI am only writing it down now because I wanted to be sure I had it right. I am not sure I do, but the feeling is accurate: lighter, as if someone had opened a window in a room I did not know was stuffy.\n\nI should tell her it landed.'

/** Curated, clearly simulated suggestions. Used only when the entry text is exactly the sample text below. */
const syntheticCurated: Record<string, { source: string, text: string }> = {
  [id(2)]: {
    source: morningPassage,
    text: 'I keep thinking about how mornings used to be a race. Today I let the cat sit on my notebook and wrote down what I could hear instead: the radiator ticking, a bicycle bell two streets over, the neighbour’s radio finding a station. It is strange what turns into a memory. I think I will remember this one mostly because nothing happened in it.',
  },
  [id(9)]: { source: platformText, text: platformTidy },
}
const importedCurated: Record<string, { source: string, text: string }> =
  Object.fromEntries(content.days.flatMap(day => day.items.flatMap(item => item.proposal && item.text ? [[item.id, { source: item.text, text: item.proposal }] as const] : [])))
const curated: Record<string, { source: string, text: string }> = { ...syntheticCurated, ...importedCurated }
/** How many entries of the active dataset carry a curated simulated suggestion in this build. */
export const curatedCount = Object.keys(usesImportedContent ? importedCurated : syntheticCurated).length
export const curatedProposal = (memoryId: string, sourceText: string) => {
  const entry = curated[memoryId]
  return entry && entry.source === sourceText ? entry.text : undefined
}
export const hasCuratedProposal = (memoryId: string, sourceText: string) => curatedProposal(memoryId, sourceText) !== undefined

export const seedRows = (anchor: string, source: SeedSource = usesImportedContent ? 'archive' : 'fixture'): SeedRows =>
  source === 'archive' ? contentRows(anchor) : syntheticRows(anchor)

function syntheticRows(anchor: string): SeedRows {
  const first = anchor.slice(0, 8) + '01'
  const d1 = shiftDay(anchor, -1)
  const d3 = shiftDay(anchor, -3)
  const lastMonthA = shiftDay(first, -4) // always in the previous calendar month: shows the monthly archive
  const lastMonthB = shiftDay(first, -11)

  const zineRevision: Revision = {
    id: revisionId(5), kind: 'accepted', provenance: 'owner_acceptance', input_version: 0, source_revision_id: null, result_version: 1,
    created_at: later(at(d3, '16:20'), 0), text: zineRefined, note: null,
  }
  const cafeText = 'Flat white and a cinnamon roll I split with nobody. The barista remembered my name, which fixed the whole day.'
  const cafeRevision: Revision = {
    id: revisionId(7), kind: 'manual', provenance: 'owner_manual', input_version: 0, source_revision_id: null, result_version: 1,
    created_at: later(at(d1, '20:15'), 0), text: 'Flat white and a cinnamon roll I split with nobody. The barista remembered my name, and that fixed the whole day.',
    note: 'Ask what her name is next time.',
  }

  const records: MemoryRecord[] = [
    memory({ n: 1, day: anchor, clock: '06:52', method: 'media_import', text: 'Up before the alarm. Kettle clicking, the whole flat smells of toast. Nothing to do until nine, which feels like a small miracle.',
      assets: [asset('dede0a01-0000-4000-8000-000000000001', 'image', 'photo-window', 'window-coffee.webp')] }),
    memory({ n: 2, day: anchor, clock: '07:35', method: 'text', text: morningPassage, note: 'Cat on the notebook. Again.' }),
    memory({ n: 3, day: anchor, clock: '08:10', method: 'dictation', text: 'Buy stamps. Post Ayla’s birthday card before Friday.' }),
    memory({ n: 4, day: d1, clock: '08:20', method: 'media_import', text: 'Walked the long way to the café, along the water. The plane trees are finally turning.',
      assets: [asset('dede0a02-0000-4000-8000-000000000002', 'image', 'photo-river', 'river-walk.webp')] }),
    memory({ n: 6, day: d1, clock: '09:05', method: 'audio_recording', text: 'Hummed this on the way over. It would not leave my head.', audioId: 'dede0a03-0000-4000-8000-000000000003',
      assets: [asset('dede0a03-0000-4000-8000-000000000003', 'audio', 'audio-melody', 'recording.mp3')] }),
    memory({ n: 7, day: d1, clock: '09:40', method: 'text', text: cafeText }, cafeRevision),
    memory({ n: 5, day: d3, clock: '14:10', method: 'media_import', text: zineText, note: 'Zine working title: “Between the Bakery and the Bridge”.',
      assets: [asset('dede0a04-0000-4000-8000-000000000004', 'image', 'photo-sketch', 'awning-sketch.webp')] }, zineRevision),
    memory({ n: 8, day: d3, clock: '21:30', method: 'text', text: 'Printed a test page. The margins are off by about a thumb. Good sign, I think.' }),
    memory({ n: 9, day: lastMonthA, clock: '22:40', method: 'text', text: platformText, note: 'Written three days after the conversation.' }),
    memory({ n: 10, day: lastMonthB, clock: '18:05', method: 'media_import', text: 'Rooftop, 18:05. The whole city did its orange thing again and I forgot to be anywhere else.',
      assets: [asset('dede0a05-0000-4000-8000-000000000005', 'image', 'photo-sunset', 'rooftop-sunset.webp')] }),
    memory({ n: 11, day: lastMonthB, clock: '18:40', method: 'media_import', text: 'Six seconds of dusk. Good enough to keep.',
      assets: [asset('dede0a06-0000-4000-8000-000000000006', 'video', 'video-dusk', 'dusk.mp4')] }),
  ]
  const revisions = records.flatMap(record => record.current_revision ? [{ memoryId: record.id, revision: record.current_revision }] : [])
  return { memories: records.map(record => ({ id: record.id, visitor: false, record })), revisions }
}

// ----- owner-prepared content ------------------------------------------------------------------------------------

/** Relative folders are resolved against the day the session starts, and keep that date for the whole session. */
export function resolveContentDay(when: ContentDay['when'], anchor: string) {
  if ('daysAgo' in when) return shiftDay(anchor, -when.daysAgo)
  if ('previousMonth' in when) return shiftDay(anchor.slice(0, 8) + '01', -1).slice(0, 8) + '15'
  return when.date
}

export function contentRows(anchor: string, manifest: ContentManifest = content): SeedRows {
  const records: MemoryRecord[] = []
  const revisions: SeedRows['revisions'] = []
  for (const group of manifest.days) {
    const day = resolveContentDay(group.when, anchor)
    if (day > anchor) continue // a fixed date later than the session day would be unreachable in the archive
    for (const item of group.items) {
      const captured = at(day, item.clock)
      const kind = item.asset?.kind
      const assetMeta: AssetMetadata[] = item.asset
        ? [{ id: item.asset.id, kind: item.asset.kind, display_filename: item.asset.filename, mime_type: item.asset.mime, size_bytes: item.asset.size, state: 'ready' }] : []
      const revision: Revision | null = item.refined ? {
        id: item.refined.id, kind: 'accepted', provenance: 'owner_acceptance', input_version: 0, source_revision_id: null, result_version: 1,
        created_at: later(captured, 600), text: item.refined.text, note: null,
      } : null
      records.push({
        // Archive records carry only a date: the minute inside the day is a deterministic filing order, never a claimed capture time.
        id: item.id, captured_at: captured, received_at: later(captured, 4), capture_method: kind === 'audio' ? 'audio_recording' : kind ? 'media_import' : 'text', source: 'archive',
        capture_offset_minutes: null, capture_zone: null,
        original_text: item.text, original_transcript: null, transcript_segments: [], original_note: item.note,
        original_audio_asset_id: kind === 'audio' ? item.asset!.id : null, assets: assetMeta, state: 'ready',
        version: revision ? 1 : 0, current_revision: revision, ...(item.place ? { place: item.place } : {}),
      })
      if (revision) revisions.push({ memoryId: item.id, revision })
    }
  }
  return { memories: records.map(record => ({ id: record.id, visitor: false, record })), revisions }
}
