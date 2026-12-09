import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { errorMessage, requiresLogin } from './api'
import { Capture } from './Capture'
import { dayItems, itemTime, journalContent, type TimelineItem } from './day'
import { Archive } from './diary/Archive'
import { Passport } from './diary/Passport'
import { dayNumber, monthColor, monthKey, shortDate } from './diary/calendar'
import { chooseMode, fitScale } from './diary/geometry'
import { aboutAtoms, howToAtoms } from './diary/Intro'
import { countryAtoms, journalAtoms } from './diary/Journal'
import { useElementSize, useMediaQuery } from './diary/motion'
import { Notebook, type Retreat } from './diary/Notebook'
import { useBook, type Atom } from './diary/pages'
import { sampleAtoms } from './diary/Sample'
import { Tray } from './diary/Tray'
import { useArchive } from './diary/useArchive'
import { useCountry } from './useCountry'
import { countries, countryOf } from './places'
import { usesImportedContent } from './demo/seed.ts'
import type { Entering } from './App'
import { Brand } from './Icon'
import { HandArrow, HandRefresh } from './Hand'
import { DemoPanel, SessionSlip, type DemoControls } from './DemoPanel'
import { journalDay, shiftDay, type MemoryRecord } from './memories'
import {
  archiveLink, journalLink, placeLink, sectionLink, type CaptureTool, type CoverSection, type JournalView, type Route,
} from './navigation'
import { deleteMemory, listDay } from './records'
import { RefineDay } from './Refine'
import { readSession, type Session } from './session'
import { EntryDetail } from './Timeline'
import { useJournal } from './useJournal'
import { useRefinements } from './useRefinements'
import { useSaves } from './useSaves'
import { SoundToggle } from './sound/SoundToggle'

type Props = { route: Route, session: Session, expire: () => void, demo: DemoControls, entering?: Entering, onReady?: () => void }
type Target = { kind: 'cover' } | { kind: CoverSection } | { kind: 'day', day: string } | { kind: 'place', cc: string }
/** A greeting and date for the closed cover, in the journal's time zone. */
function greeting(zone: string) {
  const now = new Date()
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(now))
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' }).format(now)
  return { line: hour < 5 ? 'Still up?' : hour < 12 ? 'Good morning.' : hour < 18 ? 'Good afternoon.' : 'Good evening.', date }
}

const titles = { places: 'Places I’ve been', cover: 'Daymote diary', about: 'About Daymote', howto: 'How to use Daymote', sample: 'Sample diary', today: 'Today', archive: 'Archive',
  capture: 'Quick capture', entry: 'Entry detail', settings: 'Demo settings' }
const sectionOrder: Record<CoverSection, number> = { about: -3, howto: -2, sample: -1 }
const sectionColor: Record<CoverSection, string> = { about: '#e9a23b', howto: '#e0605a', sample: '#7a5aa6' }
const sectionLabel: Record<CoverSection, string> = { about: 'About', howto: 'How to use', sample: 'Sample diary' }
const sectionAfter: Partial<Record<CoverSection, CoverSection>> = { about: 'howto', howto: 'sample' }
const sectionBefore: Partial<Record<CoverSection, CoverSection>> = { howto: 'about', sample: 'howto' }

/** Keeps a surface mounted for a moment after it closes, so it can slide away instead of vanishing. */
function useLinger(open: boolean, ms: number) {
  const [shown, setShown] = useState(open)
  useEffect(() => {
    if (open) { setShown(true); return }
    const timer = window.setTimeout(() => setShown(false), ms)
    return () => clearTimeout(timer)
  }, [open, ms])
  return open || shown
}

/** The day behind a panel (capture, settings, entry) so the retreated notebook never shows stale or missing pages. */
function useBackdrop(session: Session, online: boolean, day: string | undefined, active: () => boolean) {
  const [state, setState] = useState<{ day: string, records: MemoryRecord[] }>()
  useEffect(() => {
    if (!day || !online) return
    const controller = new AbortController()
    listDay(session.csrf, day, controller.signal).then(page => {
      if (!controller.signal.aborted && active()) setState({ day, records: page.items })
    }).catch(() => undefined)
    return () => controller.abort()
  }, [active, day, online, session.csrf])
  return state && state.day === day ? state.records : undefined
}

export function Workspace({ route, session, expire, demo, entering, onReady }: Props) {
  // Data is local to this browser, so there is no connection state. The diary is always "reachable".
  const online = true
  const [entryError, setEntryError] = useState('')
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [placesOpen, setPlacesOpen] = useState(false)
  const narrow = useMediaQuery('(max-width: 860px)')
  const drawerOpen = (archiveOpen || placesOpen) && narrow
  const sheetOpen = placesOpen && narrow
  const placesToggle = useRef<HTMLButtonElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const wasSheet = useRef(false)
  const drawerClose = useCallback(() => { restoreFocus.current = true; setArchiveOpen(false); setPlacesOpen(false) }, [])
  useEffect(() => {
    if (drawerOpen || !restoreFocus.current) return
    restoreFocus.current = false
    ;(wasSheet.current ? placesToggle : toggle).current?.focus({ preventScroll: true })
  }, [drawerOpen])
  useEffect(() => { if (drawerOpen) wasSheet.current = placesOpen }, [drawerOpen, placesOpen])
  useEffect(() => {
    if (!drawerOpen) return
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') drawerClose() }
    window.addEventListener('keydown', key)
    const raf = requestAnimationFrame(() => document.querySelector<HTMLElement>(placesOpen ? '.places-sheet .archive-close' : '.archive-close')?.focus({ preventScroll: true }))
    return () => { window.removeEventListener('keydown', key); cancelAnimationFrame(raf) }
  }, [drawerOpen, drawerClose, placesOpen])
  const [nudge, setNudge] = useState(0)
  const [swap, setSwap] = useState('')
  const [fly, setFly] = useState<{ id: number, rect: DOMRect, text: string, color: string } | null>(null)
  const [draftDirty, setDraftDirty] = useState(false)
  const [freshFrom, setFreshFrom] = useState<number | undefined>()
  const heading = useRef<HTMLHeadingElement>(null)
  const back = useRef<HTMLAnchorElement>(null)
  const lastEntryDay = useRef<{ id: string, day: string } | undefined>(undefined)
  const active = useCallback(() => readSession()?.generation === session.generation, [session])
  const playback = useMemo(() => ({ csrf: session.csrf, active, expire }), [active, expire, session.csrf])
  const journal = useJournal(route, session, online, active, expire)
  const refresh = journal.refresh
  const { accept, transfer } = useSaves(session, journal.acknowledge, refresh, expire)
  // Provider calls happen only after an explicit owner action in Refined Journal, never on load, capture or sync.
  const refinements = useRefinements(session.csrf, active, expire, refresh)
  const archive = useArchive(session, online, active, expire)

  const entryId = route.kind === 'entry' ? route.id : undefined
  const panel = route.kind === 'capture' || route.kind === 'settings' || route.kind === 'entry'
  // A country notebook is a way through the same memories, so a stamp that is opened closes the phone's sheet.
  useEffect(() => { setPlacesOpen(false) }, [route.kind === 'places' ? route.cc : undefined])
  const lastView = useRef<JournalView>('original')
  // A journal address without a view is the original timeline. Panels and the cover keep the view they came from.
  const view: JournalView = route.kind === 'today' || route.kind === 'archive' || route.kind === 'entry' || route.kind === 'places' ? route.view ?? 'original' : lastView.current
  if (route.kind === 'today' || route.kind === 'archive' || route.kind === 'entry' || route.kind === 'places') lastView.current = view
  const shownView = useRef(view)
  useEffect(() => {
    if (shownView.current === view) return
    shownView.current = view
    setSwap(value => value === 'a' ? 'b' : 'a')
  }, [view])

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    setEntryError('')
  }, [route.kind, entryId])
  // An unfinished draft must survive navigation inside the app, and the browser must warn before it is lost.
  useEffect(() => {
    if (!draftDirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draftDirty])
  useEffect(() => {
    if (freshFrom === undefined) return
    const timer = window.setTimeout(() => setFreshFrom(undefined), 9000)
    return () => clearTimeout(timer)
  }, [freshFrom])

  const { today, zone } = journal
  const live: Target | undefined = route.kind === 'cover' ? { kind: 'cover' }
    : route.kind === 'about' || route.kind === 'howto' || route.kind === 'sample' ? { kind: route.kind }
      : route.kind === 'places' ? { kind: 'place', cc: route.cc }
        : (route.kind === 'today' || route.kind === 'archive') && journal.day ? { kind: 'day', day: journal.day } : undefined
  const lastTarget = useRef<Target>({ kind: 'cover' })
  if (live) lastTarget.current = live
  const target: Target = live ?? lastTarget.current
  const day = target.kind === 'day' ? target.day : undefined
  const placeCc = target.kind === 'place' ? target.cc : undefined
  const country = useCountry(placeCc, session, active, expire)
  const lastDay = useRef<string | undefined>(undefined)
  if (target.kind === 'day') lastDay.current = target.day
  const backdrop = useBackdrop(session, online, panel ? day : undefined, active)
  const records = live ? journal.records : backdrop
  const items = day ? dayItems(records ?? [], day, zone) : []
  const placeItems: TimelineItem[] = placeCc && country.records ? country.records.map(record => ({ kind: 'synced' as const, record })) : []
  const stamp = countryOf(placeCc)
  const refreshAll = useCallback(() => { refresh(); country.refresh() }, [refresh, country.refresh])

  // Entry detail (the loose sheet) reuses the established detail logic unchanged.
  const entry = journal.entry
  const detail: TimelineItem | undefined = entry ? { kind: 'synced', record: entry } : undefined
  const detailTime = detail ? itemTime(detail) : ''
  if (entryId && Number.isFinite(Date.parse(detailTime))) lastEntryDay.current = { id: entryId, day: journalDay(detailTime, zone) }
  const detailDay = lastEntryDay.current?.id === entryId ? lastEntryDay.current?.day ?? today : today
  const entryMissing = route.kind === 'entry' && journal.status === 'missing' && !detail
  useEffect(() => { if (entryMissing) back.current?.focus({ preventScroll: true }) }, [entryMissing])

  // ----- the notebook -----
  const [setStage, stage] = useElementSize<HTMLDivElement>()
  const measured = stage.w > 0 && stage.h > 0
  const mode = measured ? chooseMode(stage.w, stage.h) : 'spread'
  // While the welcome page hands over, tell it once the diary is laid out, so its cover can fly to the diary's own cover.
  useEffect(() => {
    if (!entering || !measured) return
    const frame = requestAnimationFrame(() => onReady?.())
    return () => cancelAnimationFrame(frame)
  }, [entering === undefined, measured]) // eslint-disable-line react-hooks/exhaustive-deps
  const wasEntering = useRef(!!entering)
  useEffect(() => {
    if (entering) { wasEntering.current = true; return }
    if (wasEntering.current) { wasEntering.current = false; heading.current?.focus({ preventScroll: true }) }
  }, [entering])
  const scale = measured ? fitScale(mode, stage.w, stage.h) : 0.5
  const dayText = items.map(item => dayTextOf(item, view)).filter(Boolean).join('\n\n')
  const atoms: Atom[] = target.kind === 'about' ? aboutAtoms(mode) : target.kind === 'howto' ? howToAtoms(mode)
    : target.kind === 'sample' ? sampleAtoms(mode)
      : target.kind === 'day' ? journalAtoms({
        day: target.day, items, view, zone, access: playback, mode, online, status: live ? journal.status : 'ready', hasRecords: !!records,
        refresh, copy: dayText, provisional: journal.provisionalZone, today, freshFrom,
      }) : target.kind === 'place' && stamp ? countryAtoms({
        country: stamp, items: placeItems, view, zone, access: playback, mode, status: country.status, hasRecords: !!country.records, refresh: country.refresh,
        back: !lastDay.current || lastDay.current === today ? journalLink({ kind: 'today' }, view) : archiveLink(lastDay.current, view), truncated: country.truncated, freshFrom,
      }) : []
  const book = useBook(atoms, mode)
  const chapter = target.kind === 'day' ? 'day:' + target.day : target.kind === 'place' ? 'place:' + target.cc : target.kind
  const order = target.kind === 'day' ? dayNumber(target.day) : target.kind === 'place' ? 100000 + countries.findIndex(item => item.cc === target.cc) : target.kind === 'cover' ? -10 : sectionOrder[target.kind]
  const perView = mode === 'spread' ? 2 : 1
  const [position, setPosition] = useState({ chapter: '', index: 0 })
  const arrival = useRef<'start' | 'end'>('start')
  const lastIndex = mode === 'spread' ? Math.max(0, book.pageCount - 1) & ~1 : Math.max(0, book.pageCount - 1)
  const rawIndex = position.chapter === chapter ? position.index : 0
  const index = Math.min(mode === 'spread' ? rawIndex & ~1 : rawIndex, lastIndex)
  const settled = target.kind === 'place' ? country.status !== 'loading' : target.kind !== 'day' || (live ? journal.status === 'ready' && !!journal.records : true)
  useLayoutEffect(() => {
    if (arrival.current === 'end' && book.ready && settled && chapter !== 'cover') {
      arrival.current = 'start'
      setPosition({ chapter, index: lastIndex })
    }
  }, [chapter, book.ready, settled, lastIndex])

  const hasPrevPage = index > 0
  const hasNextPage = index + perView < book.pageCount
  const previousDay = day && day > '0001-01-01' ? shiftDay(day, -1) : undefined
  const nextDay = day && day < today ? shiftDay(day, 1) : undefined
  const dayLink = (value: string) => value === today ? journalLink({ kind: 'today' }, view) : archiveLink(value, view)
  function next() {
    if (hasNextPage) { setPosition({ chapter, index: index + perView }); return }
    arrival.current = 'start'
    if (target.kind === 'day' && nextDay) location.hash = dayLink(nextDay)
    else if (target.kind === 'about' || target.kind === 'howto') location.hash = sectionLink(sectionAfter[target.kind]!)
  }
  function prev() {
    if (hasPrevPage) { setPosition({ chapter, index: Math.max(0, index - perView) }); return }
    arrival.current = 'end'
    if (target.kind === 'day' && previousDay) location.hash = dayLink(previousDay)
    else if (target.kind === 'howto' || target.kind === 'sample') location.hash = sectionLink(sectionBefore[target.kind]!)
    else arrival.current = 'start'
  }
  const canNext = hasNextPage || (target.kind === 'day' ? !!nextDay : target.kind === 'about' || target.kind === 'howto')
  const canPrev = hasPrevPage || (target.kind === 'day' ? !!previousDay : target.kind === 'howto' || target.kind === 'sample')
  const turnRef = useRef({ next, prev })
  turnRef.current = { next, prev }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      const el = event.target as HTMLElement | null
      if (el?.closest('input, textarea, select, audio, video, [contenteditable], dialog, summary')) return
      if (document.querySelector('dialog[open]') || window.getSelection()?.toString()) return
      if (!document.querySelector('.book-wrap[data-retreat="none"][data-state="open"]')) return
      if (event.key === 'ArrowRight') turnRef.current.next(); else turnRef.current.prev()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const retreat: Retreat = route.kind === 'capture' ? 'capture' : panel ? 'panel' : 'none'
  const pages = book.pages
  const journalRoute = target.kind === 'place' ? { kind: 'places' as const, cc: target.cc } : target.kind === 'day' ? (route.kind === 'archive' || route.kind === 'entry' || target.day !== today
    ? { kind: 'archive' as const, day: target.day } : { kind: 'today' as const }) : undefined
  const bookmark = target.kind === 'day' ? { text: shortDate(target.day), color: monthColor(monthKey(target.day)), token: target.day }
    : target.kind === 'place' ? { text: stamp?.name ?? target.cc, color: '#2f8f83', token: 'place:' + target.cc }
      : target.kind === 'cover' ? null : { text: sectionLabel[target.kind], color: sectionColor[target.kind], token: target.kind }

  function openToday() { location.hash = journalLink({ kind: 'today' }, view) }
  function pick(picked: string, origin: HTMLElement) {
    setArchiveOpen(false)
    if (target.kind === 'day' && target.day === picked && !panel) return
    arrival.current = 'start'
    setNudge(value => value + 1)
    setFly({ id: Date.now(), rect: origin.getBoundingClientRect(), text: shortDate(picked), color: monthColor(monthKey(picked)) })
    location.hash = dayLink(picked)
  }
  const captureDone = useCallback(() => {
    setFreshFrom(Date.now() - 1500)
    arrival.current = 'end'
    location.hash = journalLink({ kind: 'today' }, 'original')
  }, [])
  const closeHref = target.kind === 'place' ? placeLink(target.cc, view) : target.kind === 'day' ? dayLink(target.day) : target.kind === 'cover' ? '#cover' : sectionLink(target.kind)
  const captureTool: CaptureTool = route.kind === 'capture' ? route.tool ?? 'write' : 'write'
  const captureShown = useLinger(route.kind === 'capture', 520)
  const sheetShown = useLinger(route.kind === 'settings' || route.kind === 'entry', 420)
  const sheetKind = route.kind === 'settings' ? 'settings' : route.kind === 'entry' ? 'entry' : undefined
  const lastSheet = useRef<'settings' | 'entry'>('settings')
  if (sheetKind) lastSheet.current = sheetKind

  // The archive index follows the diary: it is read again whenever the entries on screen change (a capture, a delete).
  const refreshIndex = archive.refresh
  const recordsStamp = journal.records?.length ?? -1
  const isLive = live !== undefined
  useEffect(() => { if (day && isLive && journal.status === 'ready') refreshIndex() }, [recordsStamp, day, isLive, journal.status, refreshIndex])
  const placeStamp = country.records?.length ?? -1
  useEffect(() => { if (placeCc && country.status === 'ready') refreshIndex() }, [placeStamp, placeCc, country.status, refreshIndex])

  const delivery = () => 'Saved in this demo.'
  async function remove(id: string) {
    if (!active()) return
    await deleteMemory(session.csrf, id)
    if (!active()) return
    setEntryError('')
    journal.removeRecord(id)
    country.removeRecord(id)
    refreshAll()
    // The entry sheet is not a day route, so the effect above would only run once the sheet closes.
    refreshIndex()
  }

  const cover = <nav className="cover-labels" aria-label="Introduction">
    <a className="cover-label" data-n="1" href={sectionLink('about')}><span>About</span></a>
    <a className="cover-label" data-n="2" href={sectionLink('howto')}><span>How to use</span></a>
    <a className="cover-label" data-n="3" href={sectionLink('sample')}><span>Sample diary</span></a>
  </nav>
  const hello = greeting(zone)
  const coverHint = <div className="open-me" aria-hidden="true"><span><b>{hello.line}</b><small>{hello.date}</small><em>psst… open me</em></span>
    <svg viewBox="0 0 120 60" width="110" height="55" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M112 8C86 4 52 12 26 40"/><path d="M24 26c0 8 1 12 2 16 6-1 12-3 17-5"/></svg></div>

  const sideTabs = journalRoute ? <>
    <a className="ribbon original" data-sound="tap" href={journalLink(journalRoute, 'original')} aria-current={view === 'original' ? 'page' : undefined} aria-label="Original Timeline"><span>Original</span></a>
    <a className="ribbon refined" data-sound="tap" href={journalLink(journalRoute, 'refined')} aria-current={view === 'refined' ? 'page' : undefined} aria-label="Refined Journal"><span>Refined</span></a>
  </> : null
  const refineItems = items.flatMap(item => item.kind === 'synced' ? [item.record] : [])

  return <main className="desk" data-route={route.kind} data-mode={mode} data-archive={archiveOpen || undefined} data-entering={entering} inert={entering !== undefined}>
    <h1 ref={heading} tabIndex={-1} className="visually-hidden">{titles[route.kind]}</h1>

    <a className="brand" href="#cover" inert={drawerOpen} aria-label="Daymote. Close the diary and return to the cover" title="Close the diary">
      <Brand/>
    </a>
    <div className="desk-tools" inert={drawerOpen}>
      <SessionSlip expires={session.expires} current={route.kind === 'settings'}/>
      <a className="tool-link hand-link close-link" href="#cover" data-away={target.kind === 'cover' || panel ? true : undefined} tabIndex={target.kind === 'cover' || panel ? -1 : undefined}
        aria-hidden={target.kind === 'cover' || panel ? true : undefined} title="Close the diary"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M6 15h12"/></svg>Close diary</a>
      <a className="tool-link hand-link" data-sound="tap" href="#settings" aria-current={route.kind === 'settings' ? 'page' : undefined}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg>Demo settings</a>
      <SoundToggle/>
    </div>

    <button ref={toggle} className="archive-toggle" data-sound="archive" aria-expanded={archiveOpen} inert={drawerOpen} onClick={() => setArchiveOpen(value => !value)}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span>Archive</span></button>
    <Archive className={archiveOpen ? 'open' : ''} drawer={narrow} onClose={drawerClose} today={today} selected={target.kind === 'day' ? target.day : undefined} zone={zone}
      index={archive.index} summary={archive.summary} retry={archive.retry} online={online} onPick={pick}
      passport={usesImportedContent && !narrow ? <Passport places={archive.index.places} selected={placeCc}/> : undefined}/>
    {usesImportedContent && <button ref={placesToggle} className="places-toggle" data-sound="archive" aria-expanded={sheetOpen} inert={drawerOpen} aria-label="Places I’ve been" onClick={() => { setArchiveOpen(false); setPlacesOpen(value => !value) }}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.200 3 14.800 0 18M12 3c-3 3.200-3 14.800 0 18"/></svg></button>}
    {usesImportedContent && <section className="places-sheet" data-open={sheetOpen || undefined} inert={!sheetOpen} aria-label="Places I’ve been">
      <header className="archive-head"><span className="archive-title">Places I’ve been</span>
        <button className="archive-close" data-sound="archive" onClick={drawerClose} aria-label="Close the places">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" aria-hidden="true"><path d="M5 5c5 4 9 9 14 14M19 5C14 9 10 14 5 19"/></svg></button></header>
      {narrow && <Passport sheet places={archive.index.places} selected={placeCc} onChoose={drawerClose}/>}
    </section>}
    <button className="archive-scrim" data-sound="archive" data-open={drawerOpen || undefined} tabIndex={-1} aria-hidden="true" onClick={drawerClose}/>

    <section className="stage" aria-label="Diary desk" inert={drawerOpen}>
      <div className="stage-inner" ref={setStage}>
        {measured && <Notebook state={target.kind === 'cover' ? 'closed' : 'open'} layout={mode} scale={scale} chapter={chapter} order={order}
          index={index} pages={pages} cover={cover} coverHint={coverHint} onOpen={openToday} label="Daymote diary" bookmark={bookmark}
          sideTabs={sideTabs} retreat={retreat} nudge={nudge} swap={swap} folioStart={1}
          onPrev={canPrev ? prev : undefined} onNext={canNext ? next : undefined}
          prevLabel={hasPrevPage ? 'back' : target.kind === 'day' ? 'earlier day' : 'back'} nextLabel={hasNextPage ? 'next' : target.kind === 'day' ? 'later day' : 'next'}
          endNote={<p className="t-note end">· end of the pages ·</p>}/>}
        {measured && target.kind !== 'cover' && !panel && <p className="pager" aria-live="polite">
          {book.pageCount > 1 ? `${mode === 'spread' ? `pages ${index + 1}–${Math.min(index + 2, book.pageCount)}` : `page ${index + 1}`} of ${book.pageCount}` : ''}</p>}
      </div>

      {view === 'refined' && target.kind === 'day' && !panel && records && <div className="refine-slot">
        <RefineDay key={target.day} records={refineItems} zone={zone} refinements={refinements} online={online && journal.status === 'ready'} active={active}/>
      </div>}

      <div className="capture-sheet" data-open={route.kind === 'capture' || undefined} inert={route.kind !== 'capture'}>
        <Capture tool={captureTool} visible={captureShown} save={accept} delivery={delivery} transfer={transfer} active={active}
          onSaved={captureDone} onDirty={setDraftDirty} closeHref={closeHref}/>
      </div>

      {sheetShown && <section className="loose-sheet" data-kind={lastSheet.current} data-open={sheetKind ? true : undefined} inert={!sheetKind}
        aria-label={lastSheet.current === 'entry' ? 'Entry detail' : 'Demo settings'}>
        {lastSheet.current === 'entry' && <>
          <div className="sheet-bar">
            <a ref={back} className="sheet-close hand-link" href={target.kind === 'place' ? placeLink(target.cc, view) : detailDay === today ? journalLink({ kind: 'today' }, view) : archiveLink(detailDay, view)}><HandArrow/><span>Back to journal</span></a>
            <button className="mini-link hand-link" disabled={!online} onClick={refresh}><HandRefresh/><span>Refresh</span></button>
          </div>
          {journal.status === 'loading' && !entry && <p role="status">Loading entry…</p>}
          {journal.status === 'error' && <p role="alert">Could not load this entry.{entry ? ' Showing the last loaded copy.' : ' Select Refresh to try again.'}</p>}
          {entryMissing && <p role="status">This entry is no longer in the diary.</p>}
          {entryError && <p role="alert">{entryError}</p>}
          {detail && entryId && <EntryDetail key={entryId} item={detail} zone={zone} access={playback} view={view} refresh={refreshAll}
            canDelete={journal.status === 'ready'} remove={remove} refinements={refinements} onError={cause => {
            if (!active()) return
            if (requiresLogin(cause)) expire()
            else { setEntryError(errorMessage(cause)); refresh() }
          }}/>}
        </>}
        {lastSheet.current === 'settings' && <>
          <div className="sheet-bar"><h2>This demo</h2><a className="sheet-close hand-link" href={closeHref}><HandArrow/><span>Back to the diary</span></a></div>
          <DemoPanel session={session} demo={demo}/>
        </>}
      </section>}
    </section>

    {route.kind !== 'capture' && <Tray current={undefined} inert={drawerOpen}/>}
    {fly && <FlyTab key={fly.id} fly={fly} scale={scale} onDone={() => setFly(null)}/>}
  </main>
}

const dayTextOf = (item: TimelineItem, view: JournalView) => journalContent(item, view).text

/** A paper tab flies from the chosen archive slip to the bookmark of the diary, joining cause and effect. */
function FlyTab({ fly, scale, onDone }: { fly: { rect: DOMRect, text: string, color: string }, scale: number, onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    const book = document.querySelector('.book')
    if (!node || !book || matchMedia('(prefers-reduced-motion: reduce)').matches) { onDone(); return }
    const to = book.getBoundingClientRect()
    const dx = to.left + scale * 130 - fly.rect.left
    const dy = to.top - scale * 6 - fly.rect.top
    const animation = node.animate([
      { transform: 'translate(0, 0) rotate(0deg)', offset: 0 },
      { transform: `translate(${dx * 0.3}px, ${dy * 0.3 - 18}px) rotate(-6deg)`, offset: 0.35 },
      { transform: `translate(${dx}px, ${dy}px) rotate(1.5deg) scale(1.05)`, opacity: 1, offset: 0.9 },
      { transform: `translate(${dx}px, ${dy}px) rotate(0deg)`, opacity: 0, offset: 1 },
    ], { duration: 640, easing: 'cubic-bezier(.3,.1,.2,1)', fill: 'forwards' })
    animation.onfinish = onDone
    animation.oncancel = onDone
    return () => animation.cancel()
  }, [])
  const style = { left: fly.rect.left, top: fly.rect.top, width: fly.rect.width, height: Math.max(34, fly.rect.height), '--tab': fly.color } as CSSProperties
  return <div className="fly-tab" ref={ref} style={style} aria-hidden="true">{fly.text}</div>
}

