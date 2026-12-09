import { isArchive, type MemoryRecord } from '../memories.ts'
import { placeRoute } from '../places.ts'

/**
 * What the day header says about where the day happened. It comes from the places the day's own memories carry, in the order they
 * happened, so a day that crossed a border names both places. An archive day whose memories carry no place shows nothing: the archive
 * spans many cities, so no default is ever claimed. A day with no archive entry (a visitor's own day, an empty date) keeps the time
 * zone, because that is what its times are written in.
 */
export function dayPlace(_day: string, records: readonly MemoryRecord[], zone: string): string | undefined {
  return records.some(isArchive) ? placeRoute(records.map(record => record.place)) : zone
}
