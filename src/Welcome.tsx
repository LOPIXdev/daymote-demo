import { useRef, useState } from 'react'
import { art } from './diary/art'
import type { DemoSession, EndReason } from './demo/session'
import { Icon } from './Icon'

export type Notice = EndReason | 'unavailable'

const notices: Record<Notice, string> = {
  expired: 'Your 60-minute session has ended. Everything you added was erased from this browser.',
  ended: 'The session was ended. Your temporary changes were erased from this browser.',
  cleared: 'The previous session is no longer available in this browser: it was ended, expired or cleared.',
  unavailable: 'This browser could not open its local storage, so the demo cannot start here. A private window or blocked site data can cause this.',
}

/**
 * The first page of the diary: its closed cover with a paper tag. The tag shows the one thing a visitor can do here,
 * enter a temporary demo session. There is no credential field. The private workspace is not part of this public build.
 */
export function Welcome({ notice, enter, entered }: { notice?: Notice, enter: () => Promise<DemoSession>, entered: (session: DemoSession) => void }) {
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<Notice | undefined>()
  const busy = useRef(false)

  async function go() {
    if (busy.current) return
    busy.current = true
    setError(undefined)
    setLeaving(true)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    try {
      const [session] = await Promise.all([enter(), new Promise(resolve => setTimeout(resolve, reduced ? 0 : 620))])
      entered(session)
    } catch {
      setLeaving(false)
      setError('unavailable')
      busy.current = false
    }
  }

  const shown = error ?? notice
  return <section className="login-scene" aria-label="Welcome to the Daymote demo" data-leaving={leaving || undefined}>
    <div className="login-cover" aria-hidden="true"><img src={art.cover} alt="" width="992" height="1411" decoding="async"/></div>
    <div className="login-tag">
      <p className="whisper">Come on in.</p>
      <h2>A real diary you can add to</h2>
      <p className="lede">Browse the demo author’s own notebook, from 2007 to today, then add memories, photos, voice and video of your own. Public demo of Daymote, a private diary.</p>
      {shown && <p role="status" className="demo-notice">{notices[shown]}</p>}
      <button type="button" className="demo-stub demo-enter" data-sound="tap" onClick={() => { void go() }} disabled={leaving}>
        <span className="demo-perf" aria-hidden="true"/>
        <span className="demo-copy">
          <b>Enter the demo</b>
          <span>60-minute temporary session</span>
          <small>No account needed. Your changes are temporary.</small>
        </span>
        <span className="demo-go" aria-hidden="true"><Icon name="arrow"/></span>
      </button>
      <p className="tiny"><Icon name="lock"/> Private workspace sign-in is not available in this public build. No credentials are asked for, checked or stored.</p>
      <details className="demo-privacy">
        <summary>Privacy in this demo</summary>
        <p>Everything you write or add stays in this browser’s own storage and nothing is uploaded. There is no server, account, analytics or tracking.
          The session is temporary and the browser may clear it sooner, so please don’t add sensitive or irreplaceable content.</p>
        <p>The notebook you browse is different: its pages, photos and videos are public files of this demo. They are not private to your browser, anyone can open or download them, and they do not expire. Only what you add ends with the session.</p>
      </details>
    </div>
  </section>
}
