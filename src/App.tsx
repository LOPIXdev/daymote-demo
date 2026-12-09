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
type Phase = { kind: 'booting' } | { kind: 'welcome', notice?: Notice } | { kind: 'active', session: DemoSession, entering?: boolean }

export function App() {
  const [route, setRoute] = useState(readRoute)
  const [phase, setPhase] = useState<Phase>({ kind: 'booting' })
  const [slip, setSlip] = useState<Slip>()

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
      if (event.type === 'ended') { sound.reset(); setPhase({ kind: 'welcome', notice: event.reason }) }
      else {
        setPhase(old => old.kind === 'active' ? { kind: 'active', session: event.session } : old)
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
    setPhase({ kind: 'active', session, entering: true })
  }

  return <div className="app">
    <button className="skip-content" onClick={() => document.querySelector<HTMLElement>('main h1, main h2')?.focus()}>Skip to content</button>
    {slip && <p key={slip.id} role="status" className="login-notice demo-slip">{slip.text}</p>}
    {phase.kind === 'active'
      ? <Workspace key={toSession(phase.session).generation} session={toSession(phase.session)} route={route} expire={expire} demo={demo} entering={phase.entering}/>
      : <main className="locked">
        <div className="locked-bar"><span className="brand" role="img" aria-label="Daymote"><Brand/></span><SoundToggle/></div>
        <h1 className="visually-hidden">Daymote public demo</h1>
        {phase.kind === 'welcome' && <Welcome notice={phase.notice} enter={enter} entered={entered}/>}
      </main>}
  </div>
}
