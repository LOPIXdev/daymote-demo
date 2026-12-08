import { chronological, currentNote, journalDay, originalOf, type MemoryRecord } from './memories.ts'
import type { JournalView } from './navigation.ts'

/** Every journal item is a record saved in this demo. (The private product also shows queued, not yet synced items.) */
export type TimelineItem = { kind: 'synced', record: MemoryRecord }

export const memoryOf = (item: TimelineItem) => item.record
export const itemId = (item: TimelineItem) => item.record.id
export const itemTime = (item: TimelineItem) => item.record.captured_at
export function journalContent(item: TimelineItem, view: JournalView) {
  const revision = view === 'refined' ? item.record.current_revision : null
  const original = originalOf(item.record)
  const note = view === 'refined' ? currentNote(item.record) : item.record.original_note
  return { text: revision?.text ?? original, note: note ?? null, revision }
}

/** One journal card per ID for one day, in the order things happened. */
export function dayItems(records: MemoryRecord[], day: string, zone: string): TimelineItem[] {
  const items = new Map<string, TimelineItem>()
  for (const record of records) {
    if (journalDay(record.captured_at, zone) === day) items.set(record.id, { kind: 'synced', record })
  }
  return chronological([...items.values()], itemTime, itemId)
}
