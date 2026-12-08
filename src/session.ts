import { DEFAULT_JOURNAL_ZONE } from './memories.ts'
import { peek, type DemoSession } from './demo/session.ts'

/**
 * The interface's view of the demo session. `generation` changes when the session is replaced or reset, which remounts the
 * workspace. `csrf` is a placeholder kept for compatibility. This build has no credential, token or cookie.
 */
export type Session = { csrf: string, owner: string, generation: string, expires: number, journalZone: string }

export const toSession = (session: DemoSession): Session => ({
  csrf: 'demo', owner: 'demo:' + session.id, generation: `${session.id}:${session.epoch}`, expires: session.expiresAt,
  journalZone: DEFAULT_JOURNAL_ZONE,
})

/** The live session of this tab, or null once it has expired or ended. */
export function readSession(): Session | null {
  const live = peek()
  return live ? toSession(live) : null
}

/** The demo's journal zone is fixed, so there is nothing to remember. */
export function rememberJournalZone(_session?: unknown, _zone?: string) {}
