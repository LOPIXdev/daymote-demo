import { useEffect, useState } from 'react'
import { ConfirmDialog } from './ConfirmDialog'
import { Icon } from './Icon'
import { demoLimits, mib, WARN_MS } from './demo/limits'
import { curatedCount } from './demo/seed'
import { sessionUsage } from './demo/session'
import type { Session } from './session'

export type DemoControls = { reset: () => Promise<void>, end: () => Promise<void> }

const minutesLeft = (expires: number) => Math.max(0, Math.ceil((expires - Date.now()) / 60000))

/** A small paper slip on the desk showing the remaining temporary session. It links to the demo notes. */
export function SessionSlip({ expires, current }: { expires: number, current?: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10000)
    const tick = () => setNow(Date.now())
    window.addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick) }
  }, [])
  const left = Math.max(0, expires - now)
  const minutes = Math.ceil(left / 60000)
  const label = left <= 0 ? 'Ending…' : minutes <= 1 ? '<1 min' : `${minutes} min`
  return <a className="session-slip hand-link" data-sound="tap" href="#settings" data-low={left <= WARN_MS || undefined} aria-current={current ? 'page' : undefined}
    aria-label={`Temporary demo session, ${left <= 0 ? 'ending' : minutes <= 1 ? 'under one minute' : minutes + ' minutes'} left. Open demo notes.`}>
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/></svg>
    <span>{label}{left > 0 && <span className="word"> left</span>}</span>
  </a>
}

const clock = (value: number) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(value))

/** The demo's notes and controls, shown on the loose settings sheet. */
export function DemoPanel({ session, demo }: { session: Session, demo: DemoControls }) {
  const [usage, setUsage] = useState<{ memories: number, bytes: number }>()
  const [asking, setAsking] = useState<'reset' | 'end'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void sessionUsage().then(value => { if (live) setUsage(value) }, () => undefined)
    const timer = window.setInterval(() => { void sessionUsage().then(value => { if (live) setUsage(value) }, () => undefined) }, 5000)
    return () => { live = false; clearInterval(timer) }
  }, [session.generation])

  async function confirm() {
    if (!asking || busy) return
    setBusy(true)
    setError('')
    try { await (asking === 'reset' ? demo.reset() : demo.end()); setAsking(undefined) }
    catch { setError('That could not be completed. Nothing was changed. Please try again.') }
    finally { setBusy(false) }
  }

  const left = minutesLeft(session.expires)
  return <>
    <section className="settings-block demo-block" aria-labelledby="demo-session">
      <h3 id="demo-session">Temporary session</h3>
      <p role="status">{left > 0 ? `${left} ${left === 1 ? 'minute' : 'minutes'} left` : 'Ending now'}. Started {clock(session.expires - demoLimits.sessionMs)}, ends {clock(session.expires)}.
        The 60 minutes begin when you enter the demo. A refresh, a second tab or a reset never restarts them.</p>
      <div className="demo-actions">
        <button data-sound="tap" className="outlined" onClick={() => { setError(''); setAsking('reset') }}>Restore original diary</button>
        <button data-sound="tap" className="outlined" onClick={() => { setError(''); setAsking('end') }}>End session now</button>
      </div>
      <p className="demo-fine">Restoring brings back the original archive pages and removes everything you added or changed. It keeps the current end time.
        Ending erases this session’s data from this browser now.</p>
      {asking === 'reset' && <ConfirmDialog title="Restore the original diary?" confirm="Reset diary" cancel="Keep my changes" busy={busy} error={error}
        description={`Everything you added, edited or deleted is removed, and the diary returns to the pages it shipped with. The session end time stays ${clock(session.expires)}. This cannot be undone.`}
        onConfirm={() => { void confirm() }} onCancel={() => setAsking(undefined)}/>}
      {asking === 'end' && <ConfirmDialog title="End this session now?" confirm="Erase and end" cancel="Keep going" busy={busy} error={error}
        description="Your changes and uploads are erased from this browser and you return to the welcome page. You can start a fresh demo straight away."
        onConfirm={() => { void confirm() }} onCancel={() => setAsking(undefined)}/>}
    </section>

    <section className="settings-block demo-block" aria-labelledby="demo-storage">
      <h3 id="demo-storage">Saved in this demo</h3>
      <p><Icon name="lock"/> Everything stays in <b>this browser’s own storage</b> (IndexedDB). Nothing is uploaded, nobody else can read it, and there is no account,
        server, analytics or tracking.</p>
      {usage && <p role="status" className="demo-usage">You have added {usage.memories} of {demoLimits.memories} memories and {mib(usage.bytes)} of {mib(demoLimits.mediaBytes)} MiB of media.
        Single files can be up to {mib(demoLimits.assetBytes)} MiB (photos 15 MiB).</p>}
      <p className="demo-fine">This is <b>not</b> the private product’s synchronized storage. Your browser may clear local storage at any time, private windows forget it
        when they close, and the demo is not meant for permanent memories. Please don’t add sensitive or irreplaceable content.</p>
      <p className="demo-fine">When the session ends the data is erased the next time this page runs, or immediately if it is open. Browsers cannot delete anything while closed, so the data can
        remain on disk until then. Clearing the site’s data in your browser settings removes it right away.</p>
      <p className="demo-fine">The archive notebook is not part of your session. Its notes, photos and videos are public files of this demo, they stay in place when your session ends,
        and only what you add or change is erased.</p>
    </section>

    <section className="settings-block demo-block" aria-labelledby="demo-ai">
      <h3 id="demo-ai">About the AI suggestions</h3>
      <p>They are <b>simulated</b>. No AI service is called and no key is needed. {curatedCount === 1 ? 'One sample entry carries a curated suggestion' : curatedCount ? `${curatedCount} sample entries carry curated suggestions` : 'No sample entry carries a curated suggestion in this build'}{curatedCount ? ' so you can try the whole review-and-accept flow.' : '.'} Text you write yourself gets no canned answer: edit it by hand under Refined Journal.</p>
    </section>

    <section className="settings-block demo-block" aria-labelledby="demo-private">
      <h3 id="demo-private">The private product</h3>
      <p>Daymote itself is a private diary with a server, accounts and synchronization. That workspace is not part of this public build: no credential is requested,
        checked or stored here.</p>
    </section>

    <section className="settings-block demo-block" aria-labelledby="demo-credits">
      <h3 id="demo-credits">Credits</h3>
      <p className="demo-fine">Fonts Caveat, Fraunces and DM Sans are used under the SIL Open Font License 1.1:
        {' '}<a href="licenses/OFL-Caveat.txt" target="_blank" rel="noopener">Caveat</a>,
        {' '}<a href="licenses/OFL-Fraunces.txt" target="_blank" rel="noopener">Fraunces</a>,
        {' '}<a href="licenses/OFL-DM-Sans.txt" target="_blank" rel="noopener">DM Sans</a>.
        {' '}<a href="licenses/README.txt" target="_blank" rel="noopener">All notices</a>.</p>
    </section>
  </>
}
