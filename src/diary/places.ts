import data from '../demo/places.json' with { type: 'json' }
import { isArchive, type MemoryRecord } from '../memories.ts'

const places: Record<string, string> = data.places

/**
 * What the day header says about where the day happened. The archive spans many cities, so an archive day never claims the
 * journal's time zone: it shows the place its own text names, or nothing. A day with no archive entry (a visitor's own day,
 * an empty date) keeps the time zone, because that is what its times are written in.
 */
export function dayPlace(day: string, records: readonly MemoryRecord[], zone: string): string | undefined {
  return records.some(isArchive) ? places[day] : zone
}
