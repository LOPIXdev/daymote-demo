import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { calendarDay } from '../navigation'
import { sound } from '../sound/index.ts'
import { tallyText, yearSpan, type ArchiveSummary } from './archiveIndex'
import { dayOfMonth, dayNumber, FOLDER_COLORS, monthColor, monthKey, MONTHS, shortDate, weekdayShort } from './calendar'
import type { DayIndex } from './useArchive'

type Props = {
  today: string
  selected?: string
  zone: string
  /** One read of the whole diary: how many memories each day holds. Every indicator below is derived from it. */
  index: DayIndex
  summary: ArchiveSummary
  retry: () => void
  online: boolean
  onPick: (day: string, origin: HTMLElement) => void
  /** Whether the diary is open to a day. Today and the selected day stay marked even when empty. */
  className?: string
  /** The passport stamps, shown near the top on wide screens. Phones open them from their own toggle instead. */
  passport?: ReactNode
  /** Narrow screens: the archive is a closed drawer until opened. */
  drawer?: boolean
  onClose?: () => void
}

/** Dots are a glance, not a ledger: more memories than this show a plus, and the label carries the exact count. */
const MAX_DOTS = 5
/** Year cards per row. Keep in step with .year-grid in style.css: arrow keys move by this much. */
const YEAR_COLUMNS = 3
const pad = (n: number) => String(n).padStart(2, '0')
const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
const longDay = (day: string) => `${weekdayShort(day)} ${dayOfMonth(day)} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`

export function Archive({ today, selected, index, summary, retry, online, onPick, className, drawer, onClose, passport }: Props) {
  const open_ = (className ?? '').includes('open')
  const focusYear = Number((selected ?? today).slice(0, 4))
  const [year, setYear] = useState(focusYear)
  const [yearsOpen, setYearsOpen] = useState(false)
  const [openKey, setOpenKey] = useState<string | undefined>(monthKey(selected ?? today))
  const lastSelected = useRef(selected)
  const trigger = useRef<HTMLButtonElement>(null)
  const grid = useRef<HTMLUListElement>(null)
  const currentYear = Number(today.slice(0, 4))
  const currentMonth = Number(today.slice(5, 7))
  // Counts are known once the index was read at least once. While it is read again they stay on screen.
  const known = index.status === 'ready' || Object.keys(index.days).length > 0

  // When the diary moves to a date from elsewhere (a Today, a direct jump), bring that date's folder into view.
  useEffect(() => {
    if (selected && selected !== lastSelected.current) {
      setYear(Number(selected.slice(0, 4)))
      setOpenKey(monthKey(selected))
    }
    lastSelected.current = selected
  }, [selected])
  // Bring the chosen date into view once per choice. Opening or closing a month folder afterwards must not move the list: before this the Today
  // tab (also marked selected, and at the very top) pulled the scroll back to the top on every folder click.
  const shownFor = useRef<string | undefined>(undefined)
  // The folder tab that was just clicked keeps its place on screen: the folder that closes above it (or opens below) must not carry it away.
  const anchor = useRef<{ tab: HTMLElement, top: number } | undefined>(undefined)
  // The folders slide open and shut over about half a second, so the tab is held for that long, frame by frame, unless the visitor scrolls meanwhile.
  useLayoutEffect(() => {
    const held = anchor.current
    anchor.current = undefined
    const scroller = held?.tab.isConnected ? held.tab.closest<HTMLElement>('.archive') : null
    if (!held || !scroller) return
    const hold = () => { scroller.scrollTop += held.tab.getBoundingClientRect().top - held.top }
    hold()
    const began = performance.now()
    let frame = 0
    const stop = () => { cancelAnimationFrame(frame); for (const name of release) scroller.removeEventListener(name, stop) }
    const release = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
    for (const name of release) scroller.addEventListener(name, stop, { passive: true, once: true })
    const follow = () => {
      hold()
      if (performance.now() - began < 560 && held.tab.isConnected) frame = requestAnimationFrame(follow)
      else stop()
    }
    frame = requestAnimationFrame(follow)
    return stop
  }, [openKey])
  useEffect(() => {
    if (!selected || shownFor.current === selected) return
    const target = document.querySelector('.archive [data-selected="true"]')
    // Its folder is shut and nothing is about to open it: there is nothing to show, and opening it later by hand must not scroll either.
    if (!target && monthKey(selected) !== openKey) { shownFor.current = selected; return }
    if (!target) return
    shownFor.current = selected
    target.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }, [selected, openKey])

  const span = useMemo(() => yearSpan(summary, currentYear, year), [summary, currentYear, year])
  const firstYear = span[span.length - 1]
  const lastYear = span[0]
  const yearInfo = summary.years.get(year)

  /** Shows a year's folders. The diary itself stays on its date: only the archive moves. */
  function changeYear(next: number) {
    const target = Math.min(lastYear, Math.max(firstYear, next))
    setYear(target)
    const latest = summary.years.get(target)?.latestMonth
    setOpenKey(latest ?? `${target}-${pad(target === currentYear ? currentMonth : 12)}`)
  }

  function chooseYear(target: number) {
    changeYear(target)
    setYearsOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  // Opening the year index puts focus on the card of the year being viewed.
  useEffect(() => {
    if (!yearsOpen) return
    const card = grid.current?.querySelector<HTMLElement>('.year-card[data-selected="true"]') ?? grid.current?.querySelector<HTMLElement>('.year-card')
    card?.focus({ preventScroll: false })
    card?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }, [yearsOpen])
  // A drawer that closes takes the open index with it.
  useEffect(() => { if (drawer && !open_) setYearsOpen(false) }, [drawer, open_])

  function yearKeys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && yearsOpen) { event.stopPropagation(); setYearsOpen(false); trigger.current?.focus({ preventScroll: true }); return }
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: YEAR_COLUMNS, ArrowUp: -YEAR_COLUMNS }[event.key]
    if (!step) return
    const cards = [...(grid.current?.querySelectorAll<HTMLElement>('.year-card') ?? [])]
    const at = cards.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    const next = cards[Math.min(cards.length - 1, Math.max(0, at + step))]
    event.preventDefault()
    next.focus()
  }

  const keys = useMemo(() => {
    const last = year === currentYear ? currentMonth : 12
    return Array.from({ length: last }, (_, i) => `${year}-${pad(last - i)}`)
  }, [year, currentYear, currentMonth])

  const todayCount = summary.months.get(monthKey(today))?.days[today] ?? 0
  const yearLabel = yearInfo ? tallyText(yearInfo.populated, yearInfo.memories) : 'no memories'
  return <nav className={'archive ' + (className ?? '')} aria-label="Journal archive" inert={drawer && !open_}>
    <header className="archive-head">
      <span className="archive-title">Archive</span>
      <button className="archive-close" data-sound="archive" onClick={onClose} aria-label="Close the archive">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 5c5 4 9 9 14 14M19 5C14 9 10 14 5 19"/></svg>
      </button>
    </header>
    <button className="today-tab" data-sound="archive" data-selected={selected === today || undefined} onClick={event => onPick(today, event.currentTarget)}
      aria-current={selected === today ? 'date' : undefined}
      aria-label={`Today, ${weekdayShort(today)} ${shortDate(today)}${todayCount ? `, ${todayCount} ${todayCount === 1 ? 'memory' : 'memories'}` : ', no memories yet'}`}
      title={todayCount ? `${todayCount} ${todayCount === 1 ? 'memory' : 'memories'} today` : 'No memories yet today'}>
      <span className="today-sun" aria-hidden="true"/>
      <span><b>Today</b><small>{weekdayShort(today)}, {shortDate(today)}</small></span>
    </button>

    {passport}

    <div className="years" role="group" aria-label="Year" onKeyDown={event => { if (event.key === 'Escape' && yearsOpen) yearKeys(event) }}>
      <button className="year-step" data-sound="archive" onClick={() => changeYear(year - 1)} disabled={year <= firstYear} aria-label={`Previous year, ${year - 1}`}>‹</button>
      <button ref={trigger} className="year-trigger" data-sound="archive" aria-expanded={yearsOpen} aria-controls="year-index"
        aria-label={`${year}, ${known ? yearLabel : 'loading'}. ${yearsOpen ? 'Close' : 'Open'} the year index`}
        title="Through the years" onClick={() => setYearsOpen(open => !open)}>
        <strong aria-live="polite">{year}</strong>
        <svg viewBox="0 0 12 8" width="11" height="8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1.5 1.5 6 6l4.500-4.500"/></svg>
      </button>
      <button className="year-step" data-sound="archive" onClick={() => changeYear(year + 1)} disabled={year >= lastYear} aria-label={`Next year, ${year + 1}`}>›</button>
    </div>

    {yearsOpen && <section id="year-index" className="year-index" aria-label="Through the years" onKeyDown={yearKeys}>
      <p className="year-index-title" aria-hidden="true">Through the years</p>
      <ul className="year-grid" ref={grid}>
        {span.map(y => {
          const info = summary.years.get(y)
          const label = `${y}${y === currentYear ? ', this year' : ''}, ${info ? tallyText(info.populated, info.memories) : known ? 'no memories' : 'loading'}`
          return <li key={y}>
            <button className="year-card" data-sound="archive" data-populated={info ? '' : undefined} data-current={y === currentYear || undefined}
              data-selected={y === year} aria-current={y === year ? 'true' : undefined} aria-label={label} title={info ? `${count(info.populated, 'day')} · ${count(info.memories, 'memory', 'memories')}` : 'No memories'}
              style={{ '--c': FOLDER_COLORS[y % FOLDER_COLORS.length] } as CSSProperties} onClick={() => chooseYear(y)}>
              <b>{y}</b>
              <span className="ticks" aria-hidden="true">{Array.from({ length: 12 }, (_, m) => <i key={m} data-on={info?.months[m] || undefined}/>)}</span>
              <small aria-hidden="true">{info ? count(info.populated, 'day') : known ? '—' : ''}</small>
            </button>
          </li>
        })}
      </ul>
    </section>}

    {known && <p className="year-meta" data-empty={yearInfo ? undefined : ''}>
      {yearInfo ? <>
        <span title={tallyText(yearInfo.populated, yearInfo.memories)}>{count(yearInfo.populated, 'day')} · {count(yearInfo.memories, 'memory', 'memories')}</span>
        <button className="link" data-sound="archive" onClick={event => onPick(yearInfo.first, event.currentTarget)} aria-label={`Open the first day with memories in ${year}, ${longDay(yearInfo.first)}`}>First</button>
        <button className="link" data-sound="archive" onClick={event => onPick(yearInfo.last, event.currentTarget)} aria-label={`Open the latest day with memories in ${year}, ${longDay(yearInfo.last)}`}>Latest</button>
      </> : <span>Nothing filed in {year}.</span>}
    </p>}

    <ol className="files">
      {keys.map(key => {
        const open = openKey === key
        const month = summary.months.get(key)
        const total = month?.memories ?? 0
        const populated = month?.populated ?? 0
        const tally = tallyText(populated, total)
        const sheetId = 'month-' + key
        const days = new Set(Object.keys(month?.days ?? {}))
        if (open && key === monthKey(today)) days.add(today)
        if (open && selected && monthKey(selected) === key) days.add(selected)
        const list = [...days].sort((a, b) => dayNumber(b) - dayNumber(a))
        const label = MONTHS[Number(key.slice(5, 7)) - 1]
        return <li key={key} className="folder" data-open={open || undefined} data-populated={populated > 0 || undefined} style={{ '--c': monthColor(key), '--n': keys.indexOf(key) } as CSSProperties}>
          <h2>
            <button className="folder-tab" data-sound="archive" aria-expanded={open} aria-controls={sheetId} onClick={event => { anchor.current = { tab: event.currentTarget, top: event.currentTarget.getBoundingClientRect().top }; setOpenKey(open ? undefined : key) }}>
              <span className="month">{label}</span>
              <span className="tally" aria-hidden="true" title={populated ? tally : undefined}>{known && populated ? `${populated} ${populated === 1 ? 'day' : 'days'}` : ''}</span>
              <span className="visually-hidden">{known ? (populated ? `, ${tally}` : ', no memories') : ''}</span>
            </button>
          </h2>
          <div className="sheet" id={sheetId} role="region" aria-label={`${label} ${year}`} inert={!open}>
            <div className="sheet-inner">
              {index.status === 'loading' && !list.length && <p className="note" role="status">Opening the folder…</p>}
              {index.status === 'error' && <p className="note" role="alert">Could not read the archive. <button className="link" onClick={retry}>Try again</button></p>}
              {index.status === 'ready' && !list.length && <p className="note">No memories filed this month.</p>}
              <ul className="slips">
                {list.map((day, position) => {
                  const n = month?.days[day] ?? 0
                  const isSelected = selected === day
                  const countText = `${n} ${n === 1 ? 'memory' : 'memories'}`
                  return <li key={day} style={{ '--i': position } as CSSProperties}>
                    <button className="slip" data-sound="archive" data-selected={isSelected} data-today={day === today || undefined} data-empty={n === 0 || undefined} data-populated={n > 0 || undefined} title={n ? countText : 'No memories on this day'}
                      aria-current={isSelected ? 'date' : undefined} onClick={event => onPick(day, event.currentTarget)}
                      aria-label={`${weekdayShort(day)} ${dayOfMonth(day)} ${label}${day === today ? ', today' : ''}${n ? `, ${countText}` : ', no memories'}`}>
                      <span className="wd">{weekdayShort(day)}</span>
                      <span className="dn">{dayOfMonth(day)}</span>
                      <span className="dots" aria-hidden="true">{n === 0 ? <i/> : Array.from({ length: Math.min(n, MAX_DOTS) }, (_, i) => <i key={i}/>)}{n > MAX_DOTS && <b>+</b>}</span>
                    </button>
                  </li>
                })}
              </ul>
            </div>
          </div>
        </li>
      })}
    </ol>

    <label className="jump">
      <span>Jump to a date</span>
      <input type="date" min="0001-01-01" max={today} aria-label="Journal day" value={selected ?? ''}
        onChange={event => {
          const value = event.currentTarget.value
          if (calendarDay(value) && value <= today) { sound.effect('archive'); onPick(value, event.currentTarget) }
        }}/>
    </label>
  </nav>
}
