import { LocalMediaError, mediaLimits, type MediaKind } from '../mediaFormats.ts'
import { inspectMedia, safeFilename } from '../mediaFormats.ts'
import { UUID, validText, type AssetMetadata, type MemoryRecord } from '../memories.ts'
import { ApiError } from '../apiError.ts'
import { SessionGone, isQuotaError, request, transact } from './db.ts'
import { demoLimits, mib } from './limits.ts'
import { normalizeStamp, nowStamp } from './localApi.ts'
import { assertCurrent } from './session.ts'
import { bundledAssetIds, sampleMedia, type MemoryRow, type SampleKey } from './seed.ts'

export type MediaInput = { id: string, kind: MediaKind, filename: string, mime: string, blob: Blob }
export type MediaDraft = { id: string, captured_at: string, capture_method: 'media_import' | 'audio_recording', original_audio_asset_id?: string, original_note?: string }

const base = () => import.meta.env.BASE_URL.replace(/\/?$/, '/')
/** URL of a bundled sample file. Relative to the deployment base, so the build works under any path. */
export const bundledUrl = (assetId: string) => {
  const key = bundledAssetIds[assetId]
  return key ? `${base()}demo-media/${sampleMedia[key].file}` : undefined
}

export const sampleUrl = (key: SampleKey) => `${base()}demo-media/${sampleMedia[key].file}`

/**
 * Saves one media memory. The memory row and its Blob are written in one transaction together with every limit check,
 * so a failed save (quota, limit, stale session) leaves existing records exactly as they were.
 */
export async function stageMedia(draft: MediaDraft, files: readonly MediaInput[]): Promise<void> {
  if (!UUID.test(draft.id) || files.length !== 1 || !UUID.test(files[0].id) || !draft.captured_at
    || (draft.original_note && !validText(draft.original_note)) || (draft.capture_method === 'audio_recording' && draft.original_audio_asset_id !== files[0].id)) {
    throw new LocalMediaError('Invalid media draft.')
  }
  const [file] = files
  const checked = await inspectMedia(file.kind, file.blob, file.mime)
  if (checked.mime !== file.mime || !safeFilename(file.filename)) throw new LocalMediaError('Unsupported attachment name or format.')
  if (file.blob.size > Math.min(demoLimits.assetBytes, mediaLimits.bytes[file.kind])) {
    throw new LocalMediaError(`This demo accepts files up to ${mib(Math.min(demoLimits.assetBytes, mediaLimits.bytes[file.kind]))} MiB.`)
  }
  const captured = normalizeStamp(draft.captured_at)
  const metadata: AssetMetadata = { id: file.id, kind: file.kind, display_filename: file.filename, mime_type: file.mime, size_bytes: file.blob.size, state: 'ready' }
  const record: MemoryRecord = {
    id: draft.id, captured_at: captured, received_at: nowStamp(), capture_method: draft.capture_method, source: 'web',
    capture_offset_minutes: null, capture_zone: null, original_text: null, original_transcript: null, transcript_segments: [],
    original_note: draft.original_note || null, original_audio_asset_id: draft.original_audio_asset_id ?? null, assets: [metadata],
    state: 'ready', version: 0, current_revision: null,
  }
  try {
    await transact(['meta', 'memories', 'blobs'], 'readwrite', async tx => {
      await assertCurrent(tx)
      if (await request(tx.store('memories').get(record.id))) throw new LocalMediaError('This capture was already saved.')
      const rows = await request(tx.store('memories').getAll()) as MemoryRow[]
      const visitor = rows.filter(row => row.visitor)
      if (visitor.length >= demoLimits.memories) throw new LocalMediaError(`This demo keeps up to ${demoLimits.memories} of your memories per session. Delete one or reset the diary.`)
      const used = visitor.reduce((sum, row) => sum + row.record.assets.reduce((a, b) => a + b.size_bytes, 0), 0)
      if (used + file.blob.size > demoLimits.mediaBytes) {
        throw new LocalMediaError(`This demo keeps up to ${mib(demoLimits.mediaBytes)} MiB of media per session (${mib(used)} MiB used). Delete a memory or reset the diary.`)
      }
      await request(tx.store('blobs').put(file.blob.slice(0, file.blob.size, file.mime), [record.id, file.id]))
      await request(tx.store('memories').put({ id: record.id, visitor: true, record } satisfies MemoryRow))
    })
  } catch (error) {
    if (error instanceof SessionGone) throw new ApiError(401, error.message)
    if (isQuotaError(error)) throw new LocalMediaError('Your browser has no storage space left for this demo. Nothing was saved. Delete a memory or free some space and try again.')
    throw error
  }
}

/** The stored bytes of one original. Visitor media comes from IndexedDB, bundled sample media from static files. */
export async function readOriginalBlob(memoryId: string, asset: AssetMetadata, signal?: AbortSignal): Promise<Blob> {
  const bundled = bundledUrl(asset.id)
  if (bundled) {
    const response = await fetch(bundled, { signal, cache: 'force-cache' })
    if (!response.ok) throw new Error('The sample file could not be loaded.')
    return new Blob([await response.blob()], { type: asset.mime_type })
  }
  const blob = await transact(['meta', 'blobs'], 'readonly', async tx => {
    await assertCurrent(tx, { epoch: false })
    return request(tx.store('blobs').get([memoryId, asset.id])) as Promise<Blob | undefined>
  }).catch(error => { throw error instanceof SessionGone ? new ApiError(401, error.message) : error })
  signal?.throwIfAborted()
  if (!blob) throw new Error('This original is no longer stored.')
  return blob
}

/**
 * A playable address for one original, and its release function. Bundled files use their static URL. Visitor media is
 * turned into one object URL that exists only while a player or photo is mounted.
 */
export async function openOriginal(memoryId: string, asset: AssetMetadata, signal?: AbortSignal): Promise<{ url: string, release: () => void }> {
  const bundled = bundledUrl(asset.id)
  if (bundled) return { url: bundled, release: () => undefined }
  const blob = await readOriginalBlob(memoryId, asset, signal)
  const url = URL.createObjectURL(blob)
  return { url, release: () => URL.revokeObjectURL(url) }
}
