import { SessionGone, STORES, request, transact, type Tx } from './db.ts'
import { demoLimits } from './limits.ts'
import { journalDay } from '../memories.ts'
import { seedRows } from './seed.ts'
import { uuid } from '../uuid.ts'

/**
 * The temporary demo session. It lives in IndexedDB (store `meta`, key `session`) so that a refresh resumes it and
 * every tab of one browser profile sees the same clock. Nothing here talks to a server.
 *
 * - `expiresAt` is fixed at entry (start + 60 min). Refresh, reset and extra tabs never move it.
 * - `epoch` increases on every reset. A write is accepted only when the stored session id, expiry and epoch still
 *   match the tab's view, so a stale tab can never write into, or resurrect, expired or reset data.
 * - Browsers cannot run cleanup while closed. Expired data is erased the next time the page runs, when the
 *   timer fires while open, or when another tab notices. See README.md.
 */
export type DemoSession = { id: string, startedAt: number, expiresAt: number, epoch: number, anchorDay: string }
export type EndReason = 'expired' | 'ended' | 'cleared'
export type SessionEvent =
  | { type: 'ended', reason: EndReason }
  | { type: 'adopted', session: DemoSession, reason: 'reset' | 'entered' }

export const ZONE = 'Europe/Istanbul'
const KEY = 'session'
const CHANNEL = 'daymote-demo-session'

let current: DemoSession | null = null
const listeners = new Set<(event: SessionEvent) => void>()
const channel = typeof window === 'undefined' || typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL)

const emit = (event: SessionEvent) => listeners.forEach(listener => listener(event))
export const subscribe = (listener: (event: SessionEvent) => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const peek = () => current && Date.now() < current.expiresAt ? current : null
const tell = (message: { kind: 'changed' }) => { try { channel?.postMessage(message) } catch { /* Closed channel. */ } }

const isSession = (value: unknown): value is DemoSession => {
  const s = value as Partial<DemoSession> | undefined
  return !!s && typeof s.id === 'string' && Number.isFinite(s.startedAt) && Number.isFinite(s.expiresAt)
    && Number.isSafeInteger(s.epoch) && typeof s.anchorDay === 'string'
}

async function readStored(tx: Tx): Promise<DemoSession | undefined> {
  const value = await request(tx.store('meta').get(KEY))
  return isSession(value) ? value : undefined
}

async function wipe(tx: Tx, includingSession: boolean) {
  for (const name of STORES) {
    if (name === 'meta' && !includingSession) continue
    await request(tx.store(name).clear())
  }
}

async function plant(tx: Tx, session: DemoSession) {
  const rows = seedRows(session.anchorDay)
  for (const row of rows.memories) await request(tx.store('memories').put(row))
  for (const row of rows.revisions) await request(tx.store('revisions').put(row.revision, [row.memoryId, row.revision.id]))
  await request(tx.store('meta').put(session, KEY))
}

/**
 * Called inside every write transaction. Throws SessionGone when this tab's session is expired, ended, replaced by a
 * new one, or reset in another tab.
 */
export async function assertCurrent(tx: Tx, options: { epoch?: boolean } = { epoch: true }) {
  const stored = await readStored(tx)
  if (!stored) throw new SessionGone('missing')
  if (Date.now() >= stored.expiresAt) throw new SessionGone('expired')
  if (!current || stored.id !== current.id) throw new SessionGone('replaced')
  if (options.epoch !== false && stored.epoch !== current.epoch) throw new SessionGone('reset')
  return stored
}

export type Boot = { kind: 'none' } | { kind: 'expired' } | { kind: 'active', session: DemoSession }

/** On every page load: resume a live session, or clear a dead one before anything can be shown. */
export async function boot(): Promise<Boot> {
  const outcome = await transact(STORES, 'readwrite', async tx => {
    const stored = await readStored(tx)
    if (!stored) { await wipe(tx, true); return { kind: 'none' } as Boot }
    if (Date.now() >= stored.expiresAt) { await wipe(tx, true); return { kind: 'expired' } as Boot }
    return { kind: 'active', session: stored } as Boot
  })
  if (outcome.kind === 'active') current = outcome.session
  return outcome
}

/** The explicit "Enter the demo" action. Resumes a live session if another tab already started one. */
export async function enter(): Promise<DemoSession> {
  const session = await transact(STORES, 'readwrite', async tx => {
    const stored = await readStored(tx)
    if (stored && Date.now() < stored.expiresAt) return stored
    await wipe(tx, true)
    const now = Date.now()
    const fresh: DemoSession = { id: uuid(), startedAt: now, expiresAt: now + demoLimits.sessionMs, epoch: 1, anchorDay: journalDay(new Date(now), ZONE) }
    await plant(tx, fresh)
    return fresh
  })
  current = session
  tell({ kind: 'changed' })
  return session
}

/** Restores the original sample diary. The expiry timestamp is preserved: the 60 minutes never restart. */
export async function reset(): Promise<DemoSession> {
  const session = await transact(STORES, 'readwrite', async tx => {
    const stored = await assertCurrent(tx)
    await wipe(tx, false)
    const next: DemoSession = { ...stored, epoch: stored.epoch + 1 }
    await plant(tx, next)
    return next
  })
  current = session
  tell({ kind: 'changed' })
  emit({ type: 'adopted', session, reason: 'reset' })
  return session
}

/** Ends this tab's session and erases all of its data. Never touches a newer session started elsewhere. */
export async function end(reason: EndReason): Promise<void> {
  const id = current?.id
  current = null
  await transact(STORES, 'readwrite', async tx => {
    const stored = await readStored(tx)
    // Erase only this session's data, an expired session, or leftovers without a session record.
    if (!stored || stored.id === id || Date.now() >= stored.expiresAt) await wipe(tx, true)
    return undefined
  }).catch(() => undefined)
  tell({ kind: 'changed' })
  emit({ type: 'ended', reason })
}

/**
 * Re-reads the stored session and aligns this tab with it. Used on timer, focus, visibility, page show and when
 * another tab announces a change.
 */
export async function verify(): Promise<void> {
  if (!current) return
  let stored: DemoSession | undefined
  try { stored = await transact(['meta'], 'readonly', readStored) }
  catch { return } // Storage unavailable right now. The timer and the next focus will try again.
  const mine = current
  if (!stored || stored.id !== mine.id) { await end(stored && Date.now() < stored.expiresAt ? 'ended' : 'cleared'); return }
  if (Date.now() >= stored.expiresAt) { await end('expired'); return }
  if (stored.epoch !== mine.epoch) { current = stored; emit({ type: 'adopted', session: stored, reason: 'reset' }) }
}

let watching = false
/** Installs the page-lifetime watchers once. */
export function watch() {
  if (watching) return
  watching = true
  const check = () => { void verify() }
  window.addEventListener('focus', check)
  window.addEventListener('pageshow', check)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check() })
  channel?.addEventListener('message', check)
  let timer: number | undefined
  const arm = () => {
    window.clearTimeout(timer)
    const left = current ? current.expiresAt - Date.now() : 5000
    // Re-arm at least every 20 s so a throttled background timer or a clock change is caught quickly.
    timer = window.setTimeout(() => { check(); arm() }, Math.max(250, Math.min(20000, left + 50)))
  }
  arm()
  subscribe(arm)
}

export async function sessionUsage() {
  return transact(['memories'], 'readonly', async tx => {
    const rows = await request(tx.store('memories').getAll()) as { visitor: boolean, record: { assets: { size_bytes: number }[] } }[]
    const visitor = rows.filter(row => row.visitor)
    return { memories: visitor.length, bytes: visitor.reduce((sum, row) => sum + row.record.assets.reduce((a, b) => a + b.size_bytes, 0), 0) }
  })
}
