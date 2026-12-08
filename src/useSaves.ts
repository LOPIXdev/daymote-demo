import { useCallback, useMemo } from 'react'
import { explain } from './saveErrors'
import { createMemory } from './records'
import type { MemoryCreate, MemoryRecord } from './memories'
import { MediaTransfer } from './mediaTransfer'
import type { Session } from './session'

/**
 * Saving in the public demo is a single committed write to this browser's IndexedDB. There is no delivery queue: a save
 * either succeeds, and the memory is in the diary, or it fails and the draft stays where it was.
 */
export function useSaves(session: Session, acknowledge: (record: MemoryRecord) => void, changed: () => void, expire: () => void) {
  const accept = useCallback(async (memory: MemoryCreate) => {
    try { acknowledge(await createMemory(session.csrf, memory)) } catch (error) { throw explain(error, expire) }
  }, [acknowledge, expire, session])
  const transfer = useMemo(() => new MediaTransfer(changed, expire), [changed, expire])
  return { accept, transfer }
}
