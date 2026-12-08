/**
 * The archive's in-memory index. It is derived from one map of journal day -> memory count, so it always matches the
 * active session's records (seed, visitor additions, deletions, reset) and never needs a day or a media file to be read.
 */
export type MonthSummary = { key: string, days: Record<string, number>, populated: number, memories: number }
export type YearSummary = {
  year: number, populated: number, memories: number,
  /** The earliest and the latest populated day of the year. */
  first: string, last: string,
  /** Which of the twelve months hold memories, January first. */
  months: boolean[], latestMonth: string,
}
export type ArchiveSummary = { years: Map<number, YearSummary>, months: Map<string, MonthSummary>, earliestYear?: number, latestYear?: number }

export function summarizeDays(days: Record<string, number>): ArchiveSummary {
  const months = new Map<string, MonthSummary>()
  const years = new Map<number, YearSummary>()
  for (const [day, count] of Object.entries(days)) {
    if (!(count > 0)) continue
    const key = day.slice(0, 7)
    const month = months.get(key) ?? { key, days: {}, populated: 0, memories: 0 }
    month.days[day] = count
    month.populated += 1
    month.memories += count
    months.set(key, month)
    const year = Number(day.slice(0, 4))
    const found = years.get(year) ?? { year, populated: 0, memories: 0, first: day, last: day, months: Array(12).fill(false), latestMonth: key }
    found.populated += 1
    found.memories += count
    if (day < found.first) found.first = day
    if (day > found.last) { found.last = day; found.latestMonth = key }
    found.months[Number(day.slice(5, 7)) - 1] = true
    years.set(year, found)
  }
  const list = [...years.keys()].sort((a, b) => a - b)
  return { years, months, earliestYear: list[0], latestYear: list.at(-1) }
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
export const tallyText = (populated: number, memories: number) => `${plural(populated, 'day')} with memories, ${plural(memories, 'memory', 'memories')}`

/**
 * The years the selector shows: from the earliest year that holds anything (or the year being viewed, if earlier) to the
 * current year, newest first. Nothing is hardcoded: a diary that starts in 1998 or in 2026 gets its own span.
 */
export function yearSpan(summary: ArchiveSummary, currentYear: number, viewedYear: number) {
  const first = Math.min(summary.earliestYear ?? currentYear, viewedYear, currentYear)
  const last = Math.max(currentYear, summary.latestYear ?? currentYear)
  return Array.from({ length: last - first + 1 }, (_, i) => last - i)
}
