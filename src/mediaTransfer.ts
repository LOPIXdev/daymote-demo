import { stageMedia, type MediaDraft, type MediaInput } from './demo/media.ts'
import { LocalMediaError } from './mediaFormats.ts'
import { explain } from './saveErrors.ts'

export type { MediaDraft, MediaInput } from './demo/media.ts'
export { LocalMediaError, mediaLimits, type MediaKind } from './mediaFormats.ts'

/** Saves media into this browser's demo store. Nothing is queued and nothing is sent anywhere. */
export class MediaTransfer {
  private readonly saved: () => void
  private readonly expire: () => void
  constructor(saved: () => void, expire: () => void) {
    this.saved = saved
    this.expire = expire
  }

  async stage(draft: MediaDraft, files: readonly MediaInput[]) {
    try { await stageMedia(draft, files) }
    catch (error) {
      const explained = explain(error, this.expire)
      throw explained instanceof Error && !(explained instanceof LocalMediaError) && error !== explained ? new LocalMediaError(explained.message) : explained
    }
    this.saved()
  }
}
