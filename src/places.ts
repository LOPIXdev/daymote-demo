import type { MemoryRecord, Place } from './memories.ts'

/**
 * The countries of the archive. The stamp is the owner-supplied passport artwork in public/stamps (see ASSETS.md); the names are the
 * ones the interface uses. The order is the order of the owner's first visits, which is also the order of the stamp collection.
 */
export type Country = { cc: string, name: string, stamp: string }
export const countries: readonly Country[] = [
  { cc: 'TR', name: 'Türkiye', stamp: 'turkiye' },
  { cc: 'NL', name: 'Netherlands', stamp: 'netherlands' },
  { cc: 'DE', name: 'Germany', stamp: 'germany' },
  { cc: 'IT', name: 'Italy', stamp: 'italy' },
  { cc: 'AL', name: 'Albania', stamp: 'albania' },
  { cc: 'AT', name: 'Austria', stamp: 'austria' },
  { cc: 'CZ', name: 'Czechia', stamp: 'czechia' },
  { cc: 'FR', name: 'France', stamp: 'france' },
  { cc: 'DK', name: 'Denmark', stamp: 'denmark' },
  { cc: 'CH', name: 'Switzerland', stamp: 'switzerland' },
  { cc: 'RS', name: 'Serbia', stamp: 'serbia' },
  { cc: 'XK', name: 'Kosovo', stamp: 'kosovo' },
]
const byCode = new Map(countries.map(country => [country.cc, country]))
export const countryOf = (cc: string | undefined) => (cc ? byCode.get(cc) : undefined)
export const stampUrl = (country: Country) => `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}stamps/${country.stamp}.webp`

/** "Naples, Italy", or just "Italy" when only the country is known. Nothing for a memory without a place. */
export function placeLabel(place: Place | undefined): string | undefined {
  const country = countryOf(place?.cc)
  if (!place || !country) return undefined
  return place.city ? `${place.city}, ${country.name}` : country.name
}

/** The label of a record; the same city is not named twice in a row inside one day or one country sequence. */
export const recordPlace = (record: Pick<MemoryRecord, 'place'>) => placeLabel(record.place)

export type PlaceSummary = { cc: string, count: number, cities: { city: string | null, count: number }[] }
/** Country summaries in the stamp order, only for countries that have memories. Memories without a place count nowhere. */
export function summarizePlaces(records: readonly Pick<MemoryRecord, 'place'>[]): PlaceSummary[] {
  const found = new Map<string, Map<string | null, number>>()
  for (const record of records) {
    const place = record.place
    if (!place || !byCode.has(place.cc)) continue
    const cities = found.get(place.cc) ?? new Map<string | null, number>()
    cities.set(place.city ?? null, (cities.get(place.city ?? null) ?? 0) + 1)
    found.set(place.cc, cities)
  }
  return countries.flatMap(country => {
    const cities = found.get(country.cc)
    if (!cities) return []
    return [{ cc: country.cc, count: [...cities.values()].reduce((a, b) => a + b, 0), cities: [...cities].map(([city, count]) => ({ city, count })) }]
  })
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "16 Sep 2024, 20:46": the local wall-clock time the picture was taken, written as the file said it (no zone conversion). */
export function takenLabel(taken: string | undefined): string | undefined {
  const found = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(taken ?? '')
  return found ? `${Number(found[3])} ${MONTH_NAMES[Number(found[2]) - 1]} ${found[1]}, ${found[4]}:${found[5]}` : undefined
}

/**
 * The places of one day in the order they were visited, as one line: "Bari → Naples, Italy" or "Pristina, Kosovo → Belgrade, Serbia".
 * A place that was only a country is shown as the country. Nothing for a day whose memories carry no place.
 */
export function placeRoute(places: readonly (Place | undefined)[]): string | undefined {
  const stops: { cc: string, cities: string[] }[] = []
  for (const place of places) {
    const country = countryOf(place?.cc)
    if (!place || !country) continue
    const last = stops[stops.length - 1]
    const group = last?.cc === place.cc ? last : stops[stops.push({ cc: place.cc, cities: [] }) - 1]
    if (place.city && !group.cities.includes(place.city)) group.cities.push(place.city)
  }
  if (!stops.length) return undefined
  return stops.map(stop => (stop.cities.length ? stop.cities.join(' → ') + ', ' : '') + countryOf(stop.cc)!.name).join(' → ')
}
