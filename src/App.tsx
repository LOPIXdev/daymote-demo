import { useCallback, useEffect, useState } from 'react'
import { Brand } from './Icon'
import { readRoute } from './navigation'
import { Welcome, type Notice } from './Welcome'
import { Workspace } from './Workspace'
import { boot, enter, end, reset, subscribe, verify, watch, type DemoSession } from './demo/session'
import { toSession } from './session'
import { attachControlSounds, sound } from './sound/index.ts'
import { SoundToggle } from './sound/SoundToggle'

type Slip = { id: number, text: string }
/** The welcome page hands over to the diary in three beats: the diary mounts out of sight (wait), the cover flies to its place while the desk fades in (fly), then the real cover takes over (land). */
export type Entering = 'wait' | 'fly' | 'land'
type Phase = { kind: 'booting' } | { kind: 'welcome', notice?: Notice } | { kind: 'active', session: DemoSession, entering?: Entering }

/** After this long without the diary reporting itself ready, the welcome page's cover is handed over anyway; after this long it is gone. */
const HANDOVER_READY_MS = 1400
const HANDOVER_LIMIT_MS = 3600

export function App() {
  const [route, setRoute] = useState(readRoute)
  const [phase, setPhase] = useState<Phase>({ kind: 'booting' })
  const [slip, setSlip] = useState<Slip>()
  const [ready, setReady] = useState(false)
  // A new count each time the welcome page is shown again, so its own state (a tap in progress) never outlives a session.
  const [epoch, setEpoch] = useState(0)

  useEffect(() => {
    let live = true
    watch()
    const detach = attachControlSounds()
    boot().then(result => {
      if (!live) return
      setPhase(result.kind === 'active' ? { kind: 'active', session: result.session }
        : { kind: 'welcome', notice: result.kind === 'expired' ? 'expired' : undefined })
    }, () => { if (live) setPhase({ kind: 'welcome', notice: 'unavailable' }) })
    const stop = subscribe(event => {
      // The soundscape belongs to the session: it ends with it, and a new session starts muted.
      if (event.type === 'ended') { sound.reset(); setReady(false); setEpoch(count => count + 1); setPhase({ kind: 'welcome', notice: event.reason }) }
      else {
        setPhase(old => old.kind === 'active' ? { ...old, session: event.session } : old)
        if (event.reason === 'reset') sound.cancelScheduled()
        if (event.reason === 'reset') setSlip({ id: Date.now(), text: 'The diary was restored to its original pages. Everything you added was removed. The session end time did not change.' })
      }
    })
    return () => { live = false; stop(); detach(); sound.reset() }
  }, [])

  useEffect(() => {
    const navigate = () => setRoute(readRoute())
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  // A write or read that finds the session gone asks the store to re-align this tab (ended, expired or reset elsewhere).
  useEffect(() => {
    if (!slip) return
    const timer = window.setTimeout(() => setSlip(undefined), 7000)
    return () => clearTimeout(timer)
  }, [slip])
  const expire = useCallback(() => { void verify() }, [])
  const demo = {
    reset: async () => { await reset(); location.hash = '#cover' },
    end: async () => { await end('ended') },
  }
  const entered = (session: DemoSession) => {
    history.replaceState(null, '', location.pathname + location.search)
    setRoute({ kind: 'cover' })
    setReady(false)
    setPhase({ kind: 'active', session, entering: 'wait' })
  }
  const entering = phase.kind === 'active' ? phase.entering : undefined
  // The hand-over from the welcome page is a courtesy. Whatever goes wrong with it (the diary never reports itself ready, an animation that
  // never finishes or is cancelled, a browser without the animation API), the visitor reaches the interactive diary within a few seconds.
  const handing = entering !== undefined
  useEffect(() => {
    if (!handing) return
    const proceed = window.setTimeout(() => setReady(true), HANDOVER_READY_MS)
    const release = window.setTimeout(() => setPhase(old => old.kind === 'active' && old.entering ? { kind: 'active', session: old.session } : old), HANDOVER_LIMIT_MS)
    return () => { window.clearTimeout(proceed); window.clearTimeout(release) }
  }, [handing])
  const handoff = entering ? {
    ready,
    stage: (next: Entering) => setPhase(old => old.kind === 'active' && old.entering ? { ...old, entering: next } : old),
    done: () => setPhase(old => old.kind === 'active' && old.entering ? { kind: 'active', session: old.session } : old),
  } : undefined

  return <div className="app">
    <button className="skip-content" onClick={() => document.querySelector<HTMLElement>('main h1, main h2')?.focus()}>Skip to content</button>
    {slip && <p key={slip.id} role="status" className="login-notice demo-slip">{slip.text}</p>}
    {phase.kind === 'active' && <Workspace key={toSession(phase.session).generation} session={toSession(phase.session)} route={route} expire={expire} demo={demo}
      entering={phase.entering} onReady={() => setReady(true)}/>}
    {/* The welcome page stays mounted while the diary is made ready behind it, so its cover can fly to the diary's cover instead of being cut away. */}
    {(phase.kind !== 'active' || entering) && <main className="locked" data-handoff={phase.kind === 'active' ? phase.entering : undefined}>
      <div className="locked-bar"><span className="brand" role="img" aria-label="Daymote"><Brand/></span><SoundToggle/></div>
      <h1 className="visually-hidden">Daymote public demo</h1>
      {(phase.kind === 'welcome' || entering) && <Welcome key={epoch} notice={phase.kind === 'welcome' ? phase.notice : undefined} enter={enter} entered={entered} handoff={handoff}/>}
    </main>}
  </div>
}
