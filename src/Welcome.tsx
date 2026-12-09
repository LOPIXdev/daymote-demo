import { useEffect, useRef, useState } from 'react'
import type { Entering } from './App'
import { art } from './diary/art'
import type { DemoSession, EndReason } from './demo/session'
import { Icon } from './Icon'

export type Notice = EndReason | 'unavailable' | 'slow'

const notices: Record<Notice, string> = {
  expired: 'Your 60-minute session has ended. Everything you added was erased from this browser.',
  ended: 'The session was ended. Your temporary changes were erased from this browser.',
  cleared: 'The previous session is no longer available in this browser: it was ended, expired or cleared.',
  unavailable: 'This browser could not open its local storage, so the demo cannot start here. A private window or blocked site data can cause this. Tap Enter the demo to try again.',
  slow: 'Starting the demo is taking much longer than it should, so it was stopped. Tap Enter the demo to try again.',
}

/** How long starting a session may take before the visitor is told and can try again. */
const START_LIMIT_MS = 12000
const TIMED_OUT = Symbol('timed out')

/** Starts an animation if the browser can; an unsupported or failing animation is the same as none, never an error that stops the page. */
function play(node: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | undefined {
  try { return typeof node.animate === 'function' ? node.animate(keyframes, options) : undefined } catch { return undefined }
}

/** What the page needs from the app to hand its cover over to the diary (see App, `Entering`). */
export type Handoff = { ready: boolean, stage: (next: Entering) => void, done: () => void }

const COVER_RATIO = 992 / 1411
const LIFT_MS = 320

/**
 * Where the diary's own closed cover rests: the art starts at the leaf's left edge and fills its height. The leaf's layout box is used
 * (not its painted box), so a cover that happens to be tilted by a hovering pointer does not move the target.
 */
function closedCover() {
  const book = document.querySelector<HTMLElement>('.book[data-state="closed"]')
  const leaf = book?.querySelector<HTMLElement>('.cover-leaf')
  if (!book || !leaf) return null
  const box = book.getBoundingClientRect()
  const height = leaf.offsetHeight
  return height > 0 ? { left: box.left + leaf.offsetLeft, top: box.top + leaf.offsetTop, width: height * COVER_RATIO, height } : null
}

/**
 * The first page of the diary: its closed cover with a paper tag. The tag shows the one thing a visitor can do here,
 * enter a temporary demo session. There is no credential field. The private workspace is not part of this public build.
 */
export function Welcome({ notice, enter, entered, handoff }: { notice?: Notice, enter: () => Promise<DemoSession>, entered: (session: DemoSession) => void, handoff?: Handoff }) {
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<Notice | undefined>()
  const busy = useRef(false)
  const scene = useRef<HTMLElement>(null)
  const cover = useRef<HTMLDivElement>(null)
  const flying = useRef(false)
  const latest = useRef(handoff)
  latest.current = handoff

  async function go() {
    if (busy.current) return
    busy.current = true
    setError(undefined)
    setLeaving(true)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const began = performance.now()
    let timer = 0
    try {
      // Starting the session and the tag lifting away run together; the diary is shown only once both are done.
      // The session is what matters: it may not hang for ever, and the animation never decides whether the visitor gets in.
      const outcome = await Promise.race([enter(), new Promise<typeof TIMED_OUT>(resolve => { timer = window.setTimeout(() => resolve(TIMED_OUT), START_LIMIT_MS) })])
      if (outcome === TIMED_OUT) throw new Error('Starting the demo session took more than ' + START_LIMIT_MS / 1000 + ' s')
      const session = outcome
      if (!session) throw new Error('The demo session came back empty')
      const wait = reduced ? 0 : LIFT_MS - (performance.now() - began)
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
      entered(session)
    } catch (failure) {
      console.error('Daymote demo: the session could not be started.', failure)
      setLeaving(false)
      setError(failure instanceof Error && failure.message.startsWith('Starting the demo session took') ? 'slow' : 'unavailable')
      busy.current = false
    } finally {
      window.clearTimeout(timer)
    }
  }

  // The diary is mounted behind this page. When it has measured itself, the cover flies to where the diary's own cover is, the diary's desk
  // fades in around it, and the real cover takes over under the flying one. One continuous movement, and nothing is cut away.
  const ready = handoff?.ready
  useEffect(() => {
    if (!ready || flying.current) return
    flying.current = true
    const take = latest.current
    const layer = scene.current?.closest<HTMLElement>('.locked')
    const node = cover.current
    if (!take || !layer || !node) { take?.done(); return }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const to = closedCover()
    const animations: Animation[] = []
    let finished = false
    const timers: number[] = []
    const finish = () => { if (!finished) { finished = true; latest.current?.done() } }
    // The real cover is under the flying one; once the desk is up the page's layer fades away to show it.
    let landed = false
    const land = () => {
      if (landed) return
      landed = true
      take.stage('land')
      timers.push(window.setTimeout(() => {
        const fade = play(layer, [{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 220 : 260, easing: 'ease-out', fill: 'forwards' })
        if (!fade) { finish(); return }
        animations.push(fade)
        fade.onfinish = finish
        fade.oncancel = finish
      }, reduced ? 0 : 90))
    }
    // Never leave the page stuck on screen if the animation cannot finish.
    timers.push(window.setTimeout(finish, 3500))
    if (reduced || !to) { land(); return () => { timers.forEach(clearTimeout); animations.forEach(item => item.cancel()) } }
    // Where the cover sits without any transform, and where it is right now (it may still be settling in).
    const was = { transform: node.style.transform, animation: node.style.animation }
    node.style.animation = 'none'; node.style.transform = 'none'
    const home = node.getBoundingClientRect()
    node.style.animation = was.animation; node.style.transform = was.transform
    const from = getComputedStyle(node).transform
    const dx = to.left + to.width / 2 - (home.left + home.width / 2)
    const dy = to.top + to.height / 2 - (home.top + home.height / 2)
    const narrow = matchMedia('(max-width: 860px)').matches
    take.stage('fly')
    const bar = layer.querySelector('.locked-bar')
    const barFade = bar && play(bar, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' })
    if (barFade) animations.push(barFade)
    const duration = narrow ? 640 : 800
    const flight = play(node, [{ transform: from === 'none' ? 'none' : from }, { transform: `translate(${dx}px, ${dy}px) scale(${to.width / home.width})` }],
      { duration, easing: 'cubic-bezier(.45,.04,.2,1)', fill: 'forwards' })
    // No animation support, a cancelled flight or one that never reports back: the hand-over carries on to the landing regardless.
    if (!flight) { land(); return () => { timers.forEach(clearTimeout); animations.forEach(item => item.cancel()) } }
    animations.push(flight)
    flight.onfinish = land
    flight.oncancel = land
    timers.push(window.setTimeout(land, duration + 700))
    return () => { timers.forEach(clearTimeout); animations.forEach(item => item.cancel()) }
  }, [ready])

  const shown = error ?? notice
  return <section ref={scene} className="login-scene" aria-label="Welcome to the Daymote demo" data-leaving={leaving || undefined}>
    {leaving && !error && <p role="status" className="visually-hidden">Opening the diary…</p>}
    <div ref={cover} className="login-cover" aria-hidden="true"><img src={art.cover} alt="" width="992" height="1411" decoding="async"/></div>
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
