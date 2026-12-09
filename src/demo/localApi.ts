import { ApiError } from '../apiError.ts'
import { DEFAULT_JOURNAL_ZONE, UUID, journalDay, matchesOriginal, originalOf, validText, instant,
  type MemoryCreate, type MemoryRecord, type Revision } from '../memories.ts'
import { SessionGone, isQuotaError, request, transact, type StoreName, type Tx } from './db.ts'
import { demoLimits } from './limits.ts'
import { assertCurrent } from './session.ts'
import { curatedProposal, hasCuratedProposal, type MemoryRow } from './seed.ts'
import { uuid } from '../uuid.ts'

/**
 * A small in-browser stand-in for the Daymote `/api/v1` routes the interface uses. It speaks the same JSON shapes as the
 * private product's API, so the existing validators, hooks and components run unchanged, but every route reads and
 * writes only this browser's IndexedDB. No network request is ever made. Media bytes never pass through here: see media.ts.
 */
type Json = Record<string, unknown>
type Result = { status: number, body?: unknown }
const ok = (body: unknown, status = 200): Result => ({ status, body })
const fail = (status: number, detail: string): never => { throw new ApiError(status, detail) }

let lastMicros = 0
/** A strictly increasing microsecond UTC stamp, like the server's receive time. */
export function nowStamp(): string {
  const millis = Date.now()
  lastMicros = Math.max(lastMicros + 1, millis * 1000)
  const date = new Date(Math.floor(lastMicros / 1000)).toISOString().slice(0, 19)
  return `${date}.${String(lastMicros % 1000000).padStart(6, '0')}Z`
}

/** Normalizes any accepted capture stamp (Z or offset, up to microseconds) to the API's six-digit UTC form. */
export function normalizeStamp(value: string): string {
  const millis = Date.parse(value)
  if (!Number.isFinite(millis)) return fail(422, 'invalid_captured_at')
  const fraction = /\.(\d+)/.exec(value)?.[1] ?? ''
  return `${new Date(millis).toISOString().slice(0, 19)}.${fraction.padEnd(6, '0').slice(0, 6)}Z`
}

const text = (value: unknown, limit: number) => value === undefined || value === null
  || (typeof value === 'string' && (value === '' || validText(value, limit)))

const rowStore = (tx: Tx) => tx.store('memories')
async function getRow(tx: Tx, id: string): Promise<MemoryRow | undefined> { return request(rowStore(tx).get(id)) }
async function allRows(tx: Tx): Promise<MemoryRow[]> { return request(rowStore(tx).getAll()) }
const revisionKey = (memoryId: string, id: string) => [memoryId, id]

async function guard<T>(stores: readonly StoreName[], mode: IDBTransactionMode, work: (tx: Tx) => Promise<T>, epoch = mode === 'readwrite'): Promise<T> {
  const names = ['meta', ...stores.filter(name => name !== 'meta')] as StoreName[]
  try {
    return await transact(names, mode, async tx => { await assertCurrent(tx, { epoch }); return work(tx) })
  } catch (error) {
    if (error instanceof SessionGone) throw new ApiError(401, error.message)
    if (isQuotaError(error)) throw new ApiError(507, 'storage_full')
    throw error
  }
}

// ----- memories -------------------------------------------------------------------------------------------------

const byTime = (a: MemoryRecord, b: MemoryRecord) => {
  const x = instant(a.captured_at), y = instant(b.captured_at)
  return x === y ? (a.id < b.id ? -1 : 1) : x < y ? -1 : 1
}

/** One country's memories in the order of the diary, for the passport view. Only seed memories carry a place, so a visitor's entry is never listed here. */
function listCountry(cc: string, params: URLSearchParams): Promise<Result> {
  const limit = Math.min(100, Math.max(1, Number(params.get('limit') ?? 100)))
  const offset = Math.max(0, Number(params.get('cursor') ?? 0) || 0)
  if (!/^[A-Z]{2}$/.test(cc)) return Promise.reject(new ApiError(422, 'invalid_country'))
  return guard(['memories'], 'readonly', async tx => {
    const rows = (await allRows(tx)).map(row => row.record).filter(record => record.place?.cc === cc).sort(byTime)
    const next = offset + limit < rows.length ? String(offset + limit) : null
    return ok({ journal_zone: DEFAULT_JOURNAL_ZONE, country: cc, items: rows.slice(offset, offset + limit), next_cursor: next })
  })
}

function listMemories(params: URLSearchParams): Promise<Result> {
  const country = params.get('country')
  if (country) return listCountry(country, params)
  const day = params.get('day')
  const from = day ?? params.get('from_day')
  const to = day ?? params.get('to_day')
  const limit = Math.min(100, Math.max(1, Number(params.get('limit') ?? 100)))
  if (!from || !to || !/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to) || from > to) return Promise.reject(new ApiError(422, 'invalid_day'))
  const offset = Math.max(0, Number(params.get('cursor') ?? 0) || 0)
  return guard(['memories'], 'readonly', async tx => {
    const rows = (await allRows(tx)).map(row => row.record).filter(record => {
      const found = journalDay(record.captured_at, DEFAULT_JOURNAL_ZONE)
      return found >= from && found <= to
    }).sort(byTime)
    const items = rows.slice(offset, offset + limit)
    const next = offset + limit < rows.length ? String(offset + limit) : null
    return ok({ journal_zone: DEFAULT_JOURNAL_ZONE, from_day: from, to_day: to, items, next_cursor: next })
  })
}

/**
 * How many memories each journal day holds, for the whole diary, in one read. The archive builds its year, month and day
 * indicators from this, so no media is touched and no day has to be opened. Seed and visitor records are counted alike.
 */
const dayCounts = () => guard(['memories'], 'readonly', async tx => {
  const days: Record<string, number> = {}
  const places: Record<string, { count: number, cities: Record<string, number> }> = {}
  for (const row of await allRows(tx)) {
    const found = journalDay(row.record.captured_at, DEFAULT_JOURNAL_ZONE)
    days[found] = (days[found] ?? 0) + 1
    const place = row.record.place
    if (!place) continue
    const entry = places[place.cc] ??= { count: 0, cities: {} }
    entry.count++
    if (place.city) entry.cities[place.city] = (entry.cities[place.city] ?? 0) + 1
  }
  return ok({ journal_zone: DEFAULT_JOURNAL_ZONE, days, places })
})

async function createMemory(body: Json): Promise<Result> {
  const item = body as unknown as MemoryCreate
  const method = item.capture_method
  const original = method === 'dictation' ? (item.transcript_segments?.length ? item.transcript_segments.join('\n') : item.original_transcript) : item.original_text
  if (typeof item.id !== 'string' || !UUID.test(item.id) || (method !== 'text' && method !== 'dictation') || item.source !== 'web'
    || typeof item.captured_at !== 'string' || typeof original !== 'string' || !validText(original) || !text(item.original_note, 10000)
    || item.initial_review !== undefined) return fail(422, 'invalid_memory')
  const capturedAt = normalizeStamp(item.captured_at)
  return guard(['meta', 'memories'], 'readwrite', async tx => {
    const existing = await getRow(tx, item.id)
    if (existing) {
      if (!matchesOriginal(existing.record, { ...item, captured_at: capturedAt })) return fail(409, 'memory_id_conflict')
      return ok(existing.record, 200)
    }
    if ((await allRows(tx)).filter(row => row.visitor).length >= demoLimits.memories) return fail(413, 'memory_limit')
    const segments = item.transcript_segments ?? []
    const record: MemoryRecord = {
      id: item.id, captured_at: capturedAt, received_at: nowStamp(), capture_method: method, source: 'web',
      capture_offset_minutes: null, capture_zone: null, original_text: item.original_text ?? null,
      original_transcript: method === 'dictation' ? (segments.length ? segments.join('\n') : item.original_transcript ?? null) : null,
      transcript_segments: segments, original_note: item.original_note ?? null, original_audio_asset_id: null, assets: [],
      state: 'ready', version: 0, current_revision: null,
    }
    await request(rowStore(tx).put({ id: record.id, visitor: true, record } satisfies MemoryRow))
    return ok(record, 201)
  })
}

const readOne = (id: string) => guard(['memories'], 'readonly', async tx => ok((await getRow(tx, id) ?? fail(404, 'memory_not_found')).record))

const removeOne = (id: string) => guard(['meta', 'memories', 'revisions', 'blobs', 'refinements'], 'readwrite', async tx => {
  const row = await getRow(tx, id) ?? fail(404, 'memory_not_found')
  await request(rowStore(tx).delete(id))
  const range = IDBKeyRange.bound([id, ''], [id, '￿'])
  await request(tx.store('revisions').delete(range))
  await request(tx.store('blobs').delete(range))
  for (const refinement of await request(tx.store('refinements').getAll()) as Refinement[]) {
    if (refinement.memory_id === row.id) await request(tx.store('refinements').delete(refinement.id))
  }
  return { status: 204 } as Result
})

async function countRevisions(tx: Tx) { return request(tx.store('revisions').count()) }

async function applyRevision(tx: Tx, row: MemoryRow, revision: Revision) {
  const record: MemoryRecord = { ...row.record, version: revision.result_version, current_revision: revision }
  await request(tx.store('revisions').put(revision, revisionKey(record.id, revision.id)))
  await request(rowStore(tx).put({ ...row, record }))
}

function reviseOne(id: string, body: Json): Promise<Result> {
  const { id: revisionId, expected_version: expected, text: revisedText, note } = body as { id?: string, expected_version?: number, text?: string | null, note?: string | null }
  if (typeof revisionId !== 'string' || !UUID.test(revisionId) || !Number.isSafeInteger(expected) || !(revisedText || note)
    || !text(revisedText, 40000) || !text(note, 40000)) return Promise.reject(new ApiError(422, 'invalid_revision'))
  return guard(['meta', 'memories', 'revisions'], 'readwrite', async tx => {
    const row = await getRow(tx, id) ?? fail(404, 'memory_not_found')
    const replay = await request(tx.store('revisions').get(revisionKey(id, revisionId))) as Revision | undefined
    if (replay) return ok(replay, 201)
    if (row.record.version !== expected) return fail(409, 'revision_conflict')
    if (await countRevisions(tx) >= demoLimits.revisions) return fail(413, 'revision_limit')
    const revision: Revision = {
      id: revisionId, kind: 'manual', provenance: 'owner_manual', input_version: row.record.version,
      source_revision_id: row.record.current_revision?.id ?? null, result_version: row.record.version + 1,
      created_at: nowStamp(), text: revisedText || null, note: note || null,
    }
    await applyRevision(tx, row, revision)
    return ok(revision, 201)
  })
}

const readRevision = (id: string, revisionId: string) => guard(['memories', 'revisions'], 'readonly', async tx =>
  ok(await request(tx.store('revisions').get(revisionKey(id, revisionId))) ?? fail(404, 'revision_not_found')))

// ----- simulated AI suggestions ---------------------------------------------------------------------------------
// There is no AI here. Curated proposals exist for two sample entries and are returned only while their text is
// exactly the sample text. Any other text is refused, so a canned answer is never presented as a real refinement.

type Refinement = {
  id: string, memory_id: string, state: 'proposed' | 'rejected' | 'accepted', source: 'current', input_version: number,
  source_revision_id: string | null, failure: null, proposal: { id: string, text: string | null, note: string | null }, acceptable: boolean,
  accepted_revision_id: string | null,
}

const sourceOf = (record: MemoryRecord) => record.current_revision?.text ?? originalOf(record)

function requestRefinement(memoryId: string, body: Json): Promise<Result> {
  const { id, expected_version: expected, source } = body as { id?: string, expected_version?: number, source?: string }
  if (typeof id !== 'string' || !UUID.test(id) || !Number.isSafeInteger(expected) || source !== 'current') return Promise.reject(new ApiError(422, 'invalid_refinement'))
  return guard(['meta', 'memories', 'refinements'], 'readwrite', async tx => {
    const row = await getRow(tx, memoryId) ?? fail(404, 'memory_not_found')
    const replay = await request(tx.store('refinements').get(id)) as Refinement | undefined
    if (replay) return ok(replay, 200)
    const record = row.record
    if (record.version !== expected) return fail(409, 'revision_conflict')
    const proposed = curatedProposal(record.id, sourceOf(record))
    if (!sourceOf(record).trim()) return fail(422, 'not_refinable')
    if (proposed === undefined) return fail(422, 'sample_unavailable')
    const refinement: Refinement = { id, memory_id: record.id, state: 'proposed', source: 'current', input_version: record.version,
      source_revision_id: record.current_revision?.id ?? null, failure: null,
      proposal: { id: uuid(), text: proposed, note: record.current_revision ? record.current_revision.note : record.original_note },
      acceptable: true, accepted_revision_id: null }
    await request(tx.store('refinements').put(refinement))
    return ok(refinement, 201)
  })
}

const readRefinement = (memoryId: string, id: string) => guard(['memories', 'refinements'], 'readonly', async tx => {
  const found = await request(tx.store('refinements').get(id)) as Refinement | undefined
  return ok(found && found.memory_id === memoryId ? found : fail(404, 'refinement_not_found'))
})

function acceptRefinement(memoryId: string, id: string, body: Json): Promise<Result> {
  const { revision_id: revisionId, expected_version: expected } = body as { revision_id?: string, expected_version?: number }
  if (typeof revisionId !== 'string' || !UUID.test(revisionId) || !Number.isSafeInteger(expected)) return Promise.reject(new ApiError(422, 'invalid_acceptance'))
  return guard(['meta', 'memories', 'revisions', 'refinements'], 'readwrite', async tx => {
    const row = await getRow(tx, memoryId) ?? fail(404, 'memory_not_found')
    const refinement = await request(tx.store('refinements').get(id)) as Refinement | undefined
    if (!refinement || refinement.memory_id !== memoryId) return fail(404, 'refinement_not_found')
    const replay = await request(tx.store('revisions').get(revisionKey(memoryId, revisionId))) as Revision | undefined
    if (replay) return ok(replay, 200)
    if (refinement.state !== 'proposed' || row.record.version !== expected || refinement.input_version !== expected) return fail(409, 'revision_conflict')
    if (await countRevisions(tx) >= demoLimits.revisions) return fail(413, 'revision_limit')
    const revision: Revision = { id: revisionId, kind: 'accepted', provenance: 'owner_acceptance', input_version: row.record.version,
      source_revision_id: row.record.current_revision?.id ?? null, result_version: row.record.version + 1, created_at: nowStamp(),
      text: refinement.proposal.text, note: refinement.proposal.note }
    await applyRevision(tx, row, revision)
    await request(tx.store('refinements').put({ ...refinement, state: 'accepted', acceptable: false, accepted_revision_id: revisionId }))
    return ok(revision, 201)
  })
}

const rejectRefinement = (memoryId: string, id: string) => guard(['meta', 'memories', 'refinements'], 'readwrite', async tx => {
  const refinement = await request(tx.store('refinements').get(id)) as Refinement | undefined
  if (!refinement || refinement.memory_id !== memoryId) return fail(404, 'refinement_not_found')
  if (refinement.state !== 'proposed') return ok(refinement)
  const rejected: Refinement = { ...refinement, state: 'rejected', acceptable: false }
  await request(tx.store('refinements').put(rejected))
  return ok(rejected)
})

/** Whether a curated simulated proposal exists for this record right now. */
export const hasSampleProposal = (record: MemoryRecord) => hasCuratedProposal(record.id, sourceOf(record))

// ----- routing --------------------------------------------------------------------------------------------------

async function route(path: string, method: string, body: unknown): Promise<Result> {
  const url = new URL(path, 'http://demo.invalid/api/v1/')
  const parts = url.pathname.replace(/^\/api\/v1\/?/, '').replace(/^\/+/, '').split('/').filter(Boolean)
  const json = (body ?? {}) as Json
  if (parts[0] === 'ai' && parts[1] === 'status' && method === 'GET') {
    return ok({ enabled: true, reason: 'configured', provider: 'sample', model: 'curated-demo' })
  }
  if (parts[0] !== 'memories') return fail(404, 'not_found')
  const [, id, sub, subId, action] = parts
  if (id === 'days' && !sub && method === 'GET') return dayCounts()
  if (!id) {
    if (method === 'GET') return listMemories(url.searchParams)
    if (method === 'POST') return createMemory(json)
  } else if (!UUID.test(id)) return fail(404, 'memory_not_found')
  else if (!sub) {
    if (method === 'GET') return readOne(id)
    if (method === 'DELETE') return removeOne(id)
  } else if (sub === 'revisions') {
    if (!subId && method === 'POST') return reviseOne(id, json)
    if (subId && method === 'GET') return readRevision(id, subId)
  } else if (sub === 'refinements') {
    if (!subId && method === 'POST') return requestRefinement(id, json)
    if (subId && !action && method === 'GET') return readRefinement(id, subId)
    if (subId && action === 'accept' && method === 'POST') return acceptRefinement(id, subId, json)
    if (subId && action === 'reject' && method === 'POST') return rejectRefinement(id, subId)
  }
  return fail(405, 'method_not_allowed')
}

/** The single seam that replaces `fetch('/api/v1' + path)`. Returns a standard Response so callers are unchanged. */
export async function localRequest(path: string, method: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  signal?.throwIfAborted()
  const result = await route(path, method, body)
  signal?.throwIfAborted()
  const headers = new Headers({ 'Cache-Control': 'no-store' })
  if (result.body === undefined) return new Response(null, { status: result.status, headers })
  headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(result.body), { status: result.status, headers })
}
