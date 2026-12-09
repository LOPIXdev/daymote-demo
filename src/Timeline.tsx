import { useCallback, useRef, useState } from 'react'
import { errorMessage } from './api'
import { ConfirmDialog } from './ConfirmDialog'
import { dayLabel, isArchive, journalDay, localTime, methods, sources } from './memories'
import { itemId, journalContent, memoryOf, type TimelineItem } from './day'
import { Icon } from './Icon'
import { PrivateMedia, type PlaybackAccess } from './PrivateMedia'
import { entryLink, placeLink, type JournalView } from './navigation'
import { placeLabel, takenLabel } from './places'
import { RefineEntry } from './Refine'
import { RevisionEditor, type DraftSeed } from './RevisionEditor'
import type { Refinements } from './useRefinements'
import { uuid } from './uuid.ts'

export function CopyText({ text, label = 'Copy' }: { text: string, label?: string }) {
  const [feedback, setFeedback] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setFeedback('Copied.') }
    catch { setFeedback('Select the text to copy it manually.') }
  }
  return <span className="copy-action"><button className="hand-link" data-sound="tap" onClick={copy}><Icon name="copy"/>{label}</button><span role="status">{feedback}</span></span>
}

function Metadata({ item, zone, includeDay = false }: { item: TimelineItem, zone: string, includeDay?: boolean }) {
  const memory = memoryOf(item)
  const hasCaptureTime = Number.isFinite(Date.parse(memory.captured_at))
  if (isArchive(memory)) return <div className="metadata">
    <time dateTime={journalDay(memory.captured_at, zone)}>{dayLabel(journalDay(memory.captured_at, zone))}</time>
    <span>Personal archive</span>
    <span className="status"><Icon name="check"/>From the archive</span>
  </div>
  return <div className="metadata">
    {hasCaptureTime ? <time dateTime={memory.captured_at}>{includeDay && `${dayLabel(journalDay(memory.captured_at, zone))} · `}
      {localTime(memory.captured_at, zone)}</time> : <span>Capture time unavailable</span>}
    <span>{sources[memory.source]} · {methods[memory.capture_method]}</span>
    <span className="status"><Icon name="check"/>Saved in this demo</span>
  </div>
}

function EntryContent({ item, access, detail = false, view = 'original' }: {
  item: TimelineItem, access?: PlaybackAccess, detail?: boolean, view?: JournalView,
}) {
  const { text, note, revision } = journalContent(item, view)
  return <>
    {revision && <p className="revision-label">{revision.kind === 'accepted' ? revision.provenance === 'owner_acceptance'
      ? 'Sample AI proposal accepted' : 'Accepted revision' : revision.provenance === 'legacy_capture_import'
      ? 'Imported manual revision' : 'Manual revision'} · Version {revision.result_version}</p>}
    {text && <p className="original">{text}</p>}
    {note && <div className="original-note"><strong>Note</strong><p className="original">{note}</p></div>}
    {access && item.record.assets.length > 0 && <ul className="journal-assets" aria-label="Original attachments">
      {item.record.assets.map(asset => <PrivateMedia key={asset.id} memoryId={item.record.id} asset={asset} access={access} detail={detail}/>)}
    </ul>}
  </>
}

export function JournalCards({ items, zone, access, view }: { items: TimelineItem[], zone: string, access: PlaybackAccess, view: JournalView }) {
  return <div className="journal-cards" aria-label="Journal entries">{items.map(item =>
    <article key={itemId(item)} className="panel entry summary-card" data-id={itemId(item)}>
      <Metadata item={item} zone={zone}/><EntryContent item={item} access={access} view={view}/>
      <a className="control" href={entryLink(itemId(item), view)}>Open entry <Icon name="arrow"/></a>
    </article>)}
  </div>
}

export function EntryDetail({ item, zone, access, view, canDelete, refresh, remove, onError, refinements }: {
  item: TimelineItem, zone: string, access: PlaybackAccess, view: JournalView, canDelete: boolean, refresh: () => void,
  remove: (id: string) => Promise<void>, onError: (cause: unknown) => void, refinements: Refinements,
}) {
  const [confirm, setConfirm] = useState(false)
  const [editing, setEditing] = useState(false)
  const [seed, setSeed] = useState<DraftSeed>()
  const { dismiss } = refinements
  const id = itemId(item)
  const saved = useCallback((fromProposal: boolean) => { if (fromProposal) dismiss(id) }, [dismiss, id])
  const [busy, setBusy] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const deleting = useRef(false)
  const { text, revision } = journalContent(item, view)
  async function confirmDelete() {
    if (!canDelete || deleting.current) return
    deleting.current = true
    setBusy(true)
    setDialogError('')
    try { await remove(itemId(item)); setConfirm(false) }
    catch (cause) { setDialogError(errorMessage(cause)); onError(cause) }
    finally { deleting.current = false; setBusy(false) }
  }
  return <article className="panel entry detail" data-id={itemId(item)}>
    <Metadata item={item} zone={zone}/>
    {isArchive(item.record) ? <dl className="entry-times">
      <dt>Filed under</dt><dd><time dateTime={journalDay(item.record.captured_at, zone)}>{dayLabel(journalDay(item.record.captured_at, zone))}</time></dd>
      {placeLabel(item.record.place) && <><dt>Place</dt><dd><a className="hand-link" data-sound="archive" href={placeLink(item.record.place!.cc, view)}>{placeLabel(item.record.place)}</a></dd></>}
      {takenLabel(item.record.place?.taken) && <><dt>Taken</dt><dd>{takenLabel(item.record.place?.taken)} <small>(local time there)</small></dd></>}
    </dl> : <dl className="entry-times">
      <dt>Captured</dt><dd>{Number.isFinite(Date.parse(memoryOf(item).captured_at)) ? <time dateTime={memoryOf(item).captured_at}>
        {dayLabel(journalDay(memoryOf(item).captured_at, zone))} · {localTime(memoryOf(item).captured_at, zone)} · {zone}
      </time> : 'Capture time unavailable'}</dd>
      <><dt>Saved</dt><dd><time dateTime={item.record.received_at}>
        {dayLabel(journalDay(item.record.received_at, zone))} · {localTime(item.record.received_at, zone)}
      </time></dd></>
    </dl>}
    <h2 className="entry-heading">{view === 'refined' && revision ? 'Refined' : 'Original'}</h2>
    <EntryContent item={item} access={access} detail view={view}/>
    <RevisionEditor record={item.record} visible={view === 'refined'} csrf={access.csrf} canSave={canDelete}
      active={access.active} expire={access.expire} refresh={refresh} seed={seed} onEditing={setEditing} onSaved={saved}/>
    {view === 'refined' && <RefineEntry record={item.record} refinements={refinements} online={canDelete}
      editing={editing} onEdit={proposal => setSeed({ key: uuid(), text: proposal.text ?? '', note: proposal.note ?? '' })}/>}
    <div className="entry-actions">
      {text && <CopyText text={text} label={revision ? 'Copy refined text' : 'Copy original'}/>}
      <button className="destructive" data-sound="tap" disabled={!canDelete} onClick={() => { setDialogError(''); setConfirm(true) }}>Delete entry</button>
      {confirm && <ConfirmDialog title="Delete this entry?" description="This removes the entry and its originals from this demo session. It cannot be undone."
        confirm="Delete permanently" busy={busy} disabled={!canDelete} error={dialogError} onConfirm={confirmDelete} onCancel={() => setConfirm(false)}/>}
    </div>
  </article>
}
