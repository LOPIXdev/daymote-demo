import { HandRefresh } from '../Hand'
import type { ReactNode } from 'react'
import { itemId, journalContent, memoryOf, type TimelineItem } from '../day'
import { assetLabels, dayLabel, isArchive, journalDay, localTime, methods, sources } from '../memories'
import { entryLink, type JournalView } from '../navigation'
import { PrivateMedia } from '../PrivateMedia'
import { CopyText } from '../Timeline'
import type { PlaybackAccess } from '../PrivateMedia'
import { MONTHS, shortDate, weekdayShort } from './calendar'
import type { Mode } from './geometry'
import { measureLines } from './measure'
import { dayPlace } from './places.ts'
import type { Atom } from './pages'

export type Tone = 'ok' | 'wait' | 'warn'
export type AssetView = { id: string, kind: 'image' | 'audio' | 'video', node: (stamp: string) => ReactNode }
export type EntryView = {
  id: string, time: string, /** What a photo or clip caption says. A clock time for visitor entries, the date for archive entries. */ caption: string, href?: string, where: string, tone: Tone, status: string, tag?: string,
  text: string, note: string | null, assets: AssetView[], fresh?: boolean,
}

function EntryHead({ entry }: { entry: EntryView }) {
  return <div className="head">
    {entry.href ? <a className="when" href={entry.href} aria-label={`Open entry: ${entry.time}`}>{entry.time}<i aria-hidden="true">↗</i></a>
      : <span className="when">{entry.time}</span>}
    <span className="where">{entry.where}</span>
    {entry.tag && <span className="tag">{entry.tag}</span>}
    <span className="stamp" data-tone={entry.tone} role="status">{entry.status}</span>
  </div>
}

export function entryAtoms(entry: EntryView, mode: Mode): Atom[] {
  const atoms: Atom[] = []
  const id = entry.id
  const text = entry.text.trim() ? entry.text : ''
  atoms.push({ key: id + ':head', lines: 1, keep: true, render: () => <EntryHead entry={entry}/> })
  const images = entry.assets.filter(asset => asset.kind === 'image')
  const others = entry.assets.filter(asset => asset.kind !== 'image')
  const fresh = entry.fresh ? ' fresh' : ''
  // One attachment with a short text sits beside it, like a snapshot with a caption written next to it.
  const sole = entry.assets.length === 1 ? entry.assets[0] : undefined
  // Phones use the compact variants of the same objects (about 80% size), so they take fewer lines and more memories share a page.
  const compact = mode === 'single'
  const lines = { image: compact ? 8 : 10, audio: compact ? 8 : 9, video: compact ? 8 : 10 }
  const soleLines = sole ? lines[sole.kind] : 0
  const narrow = compact ? 188 : sole?.kind === 'image' ? 290 : 250
  const beside = !!sole && !!text && (mode === 'spread' ? text.length <= 260 : sole.kind === 'image' && text.length <= 110)
    && measureLines('t-hand', text, narrow) <= soleLines
  if (beside && sole) {
    atoms.push({ key: id + ':row', lines: soleLines, render: () => <div className={'photo-row' + fresh} data-kind={sole.kind}>
      <p className="t-hand narrow">{text}</p>{sole.node(entry.caption)}</div> })
  } else {
    if (text) atoms.push({ key: id + ':text', text, cls: 't-hand', render: ({ chunk, part }) => <p className={'t-hand' + (part ? ' continued' : '') + fresh}>{chunk}</p> })
    if (mode === 'spread') {
      for (let i = 0; i < images.length; i += 2) {
        const pair = images.slice(i, i + 2)
        atoms.push({ key: id + ':prints:' + pair[0].id, lines: 10, render: () => <div className={'prints' + (pair.length === 2 ? ' duo' : '') + fresh}>{pair.map(a => <div key={a.id}>{a.node(entry.caption)}</div>)}</div> })
      }
    } else {
      for (const a of images) atoms.push({ key: id + ':print:' + a.id, lines: lines.image, render: () => <div className={'prints' + fresh}>{a.node(entry.caption)}</div> })
    }
    for (const a of others) {
      atoms.push({ key: id + ':' + a.kind + ':' + a.id, lines: lines[a.kind], render: () => <div className={'reel-slot ' + a.kind + fresh}>{a.node(entry.caption)}</div> })
    }
  }
  if (entry.note) {
    atoms.push({ key: id + ':note', text: entry.note, cls: 't-note', render: ({ chunk, part }) => <p className="t-note">{part === 0 && <b>note — </b>}{chunk}</p> })
  }
  const last = atoms[atoms.length - 1]
  last.gap = 1
  return atoms
}

/** Builds the presentation-only view of one timeline item. Playback and delivery states are unchanged. */
export function toEntry(item: TimelineItem, view: JournalView, zone: string, access: PlaybackAccess, freshFrom?: number): EntryView {
  const memory = memoryOf(item)
  const content = journalContent(item, view)
  const stamped = Number.isFinite(Date.parse(memory.captured_at))
  // Archive entries keep only their date: the order inside a day is a filing order, so no clock time is shown for them.
  const archive = isArchive(memory)
  const kind = memory.assets[0]?.kind
  const day = stamped ? journalDay(memory.captured_at, zone) : ''
  const time = archive ? (kind ? { image: 'Photo', video: 'Clip', audio: 'Voice' }[kind] : 'Diary note') : stamped ? localTime(memory.captured_at, zone) : '—'
  const caption = archive && day ? `${shortDate(day)}, ${day.slice(0, 4)}` : time
  const rev = content.revision
  const tag = rev ? (rev.kind === 'accepted' ? 'Sample AI proposal accepted' : 'Manual revision') + ' · v' + rev.result_version : undefined
  const assets: AssetView[] = item.record.assets.map(asset => ({ id: asset.id, kind: asset.kind, node: stamp => <ul className="media-ul" aria-label={assetLabels[asset.kind]}>
    <PrivateMedia memoryId={item.record.id} asset={asset} access={access} detail={false}
      skin={{ caption: asset.kind === 'image' ? stamp : asset.kind === 'audio' ? 'Voice memory' : `Clip · ${stamp}` }} stamp={stamp}/></ul> }))
  return {
    id: itemId(item), time, caption, href: entryLink(itemId(item), view), where: archive ? 'Personal archive' : `${sources[memory.source]} · ${methods[memory.capture_method]}`,
    tone: 'ok', status: archive ? 'From the archive' : 'Saved in this demo', tag,
    text: content.text, note: content.note, assets, fresh: freshFrom !== undefined && stamped && Date.parse(memory.captured_at) >= freshFrom,
  }
}

function DayHeader({ day, place, view, count, online, refresh, copy, provisional }: {
  day: string, place?: string, view: JournalView, count: number, online: boolean, refresh: () => void, copy: string, provisional: boolean,
}) {
  const [y, m, d] = day.split('-').map(Number)
  return <header className="day-head">
    <p className="t-caps"><span>{weekdayShort(day)} · {view === 'refined' ? 'Refined' : 'Original'}</span>
      <button className="mini-link hand-link" disabled={!online} onClick={refresh}><HandRefresh/><span>Refresh</span></button></p>
    <h2 className="t-title" id="journal-heading"><time dateTime={day} aria-label={dayLabel(day)}>{d} {MONTHS[m - 1]}</time></h2>
    <p className="meta"><span>{y}{place ? ` · ${place}` : ''}{provisional && place ? ' (provisional)' : ''} · {count} {count === 1 ? 'memory' : 'memories'}</span>
      {copy && <CopyText text={copy} label="Copy day"/>}</p>
  </header>
}

export type JournalInput = {
  day: string, items: TimelineItem[], view: JournalView, zone: string, access: PlaybackAccess, mode: Mode, online: boolean,
  status: 'loading' | 'ready' | 'error' | 'missing', hasRecords: boolean, refresh: () => void,
  copy: string, provisional: boolean, today: string, freshFrom?: number,
}

const say = (key: string, text: string, extra: Partial<Atom> = {}): Atom => ({
  key, text, cls: 't-note', ...extra, render: ({ chunk }) => <p className="t-note say" role={extra.keep ? 'alert' : 'status'}>{chunk}</p>,
})

/** All atoms of one day. The header is the first atom, then entries in the order they happened. */
export function journalAtoms(input: JournalInput): Atom[] {
  const { day, items, view, zone, access, mode, online, status } = input
  const atoms: Atom[] = [{
    key: 'day:' + day, lines: mode === 'single' ? 6 : 5, render: () => <DayHeader day={day} place={dayPlace(day, items.map(memoryOf), zone)} view={view} count={items.length} online={online}
      refresh={input.refresh} copy={input.copy} provisional={input.provisional}/>,
  }]
  if (status === 'loading') atoms.push(say('say:loading', 'Loading this day…', { gap: 1 }))
  if (status === 'error') atoms.push(say('say:error', `Could not load this day.${input.hasRecords ? ' Showing the last loaded copy.' : ' Select Refresh to try again.'}`, { gap: 1 }))
  if (status === 'ready' && input.hasRecords && !items.length) {
    atoms.push({ key: 'empty', lines: 6, render: () => <div className="empty-day">
      <p className="t-hand">Nothing captured on this day</p>
      {input.day === input.today ? <p className="t-note">A blank page, waiting. Write, record or add a photo from the tray below.</p>
        : <p className="t-note">A quiet day. Nothing was filed here.</p>}</div> })
  }
  for (const item of items) atoms.push(...entryAtoms(toEntry(item, view, zone, access, input.freshFrom), mode))
  return atoms
}

