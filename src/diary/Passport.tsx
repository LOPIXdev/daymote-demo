import { useState, type CSSProperties } from 'react'
import { placeLink } from '../navigation'
import { countries, stampUrl } from '../places'
import type { PlaceCounts } from '../records'

type Props = {
  places: PlaceCounts
  /** The country whose notebook is open. */
  selected?: string
  /** A paper sheet (phones) shows the stamps without the collapsible heading. */
  sheet?: boolean
  onChoose?: () => void
}

const count = (n: number) => `${n} ${n === 1 ? 'memory' : 'memories'}`
// A fixed, gentle tilt per stamp, so the collection looks pressed by hand but never shifts between renders.
const tilts = [-4, 2.5, -1.5, 4, -3, 1.5, -2.5, 3.5, -1, 2, -3.5, 1]

/**
 * "Places I've been": one passport stamp per country, with the real number of memories filed under it. A stamp is an ordinary link
 * to the country's notebook (`#places/IT`), so it works with the keyboard, can be bookmarked, and plays the archive sound.
 */
export function Passport({ places, selected, sheet, onChoose }: Props) {
  const [open, setOpen] = useState(true)
  const visited = countries.filter(country => places[country.cc]).length
  const grid = <ul className="stamp-grid" aria-label="Countries">
    {countries.map((country, i) => {
      const memories = places[country.cc]?.count ?? 0
      return <li key={country.cc}>
        <a className="passport-stamp" data-sound="archive" data-empty={memories === 0 || undefined} href={placeLink(country.cc)} onClick={onChoose}
          aria-current={selected === country.cc ? 'page' : undefined} style={{ '--tilt': `${tilts[i % tilts.length]}deg` } as CSSProperties}
          aria-label={`${country.name}, ${memories ? count(memories) : 'no memories left'}`} title={`${country.name} · ${memories ? count(memories) : 'no memories left'}`}>
          <img src={stampUrl(country)} alt="" width="72" height="72" loading="lazy" decoding="async" draggable={false}/>
          <b aria-hidden="true">{memories}</b>
        </a>
      </li>
    })}
  </ul>
  if (sheet) return <section className="passport sheet" aria-label="Places I’ve been">
    <p className="passport-note">A little world of memories.</p>
    {grid}
  </section>
  return <section className="passport" data-open={open || undefined} aria-label="Places I’ve been">
    <button className="passport-toggle" data-sound="archive" aria-expanded={open} aria-controls="passport-stamps" onClick={() => setOpen(value => !value)}>
      <span className="passport-title">Places I’ve been</span>
      <small>{visited} {visited === 1 ? 'country' : 'countries'}</small>
      <svg viewBox="0 0 12 8" width="11" height="8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1.5 1.5 6 6l4.500-4.500"/></svg>
    </button>
    <div id="passport-stamps" hidden={!open}>
      <p className="passport-note">A little world of memories.</p>
      {grid}
    </div>
  </section>
}
