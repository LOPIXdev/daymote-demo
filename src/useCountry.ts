import { useCallback, useEffect, useRef, useState } from 'react'
import { requiresLogin } from './api'
import type { MemoryRecord } from './memories'
import { listCountry } from './records'
import type { Session } from './session'

type Snapshot = { cc: string, items: MemoryRecord[], truncated: boolean }

/**
 * The memories of one country for the passport notebook, in the diary's own order. They are read through the same local API as a day
 * and never copied: a delete, a revision or a reset in the day view changes what the next read returns, so both views always agree.
 */
export function useCountry(cc: string | undefined, session: Session, active: () => boolean, expire: () => void) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [revision, setRevision] = useState(0)
  const request = useRef<AbortController | null>(null)

  const refresh = useCallback(() => { request.current?.abort(); setRevision(value => value + 1) }, [])
  useEffect(() => {
    if (!cc || !active()) return
    const controller = new AbortController()
    request.current = controller
    const live = () => !controller.signal.aborted && active()
    setStatus(old => snapshot?.cc === cc && old === 'ready' ? old : 'loading')
    listCountry(session.csrf, cc, controller.signal).then(result => {
      if (!live()) return
      setSnapshot({ cc, ...result })
      setStatus('ready')
    }).catch(cause => {
      if (!live()) return
      if (requiresLogin(cause)) { expire(); return }
      setStatus('error')
    })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, cc, expire, revision, session.csrf])

  const removeRecord = useCallback((id: string) => setSnapshot(old => old && { ...old, items: old.items.filter(item => item.id !== id) }), [])
  return { records: cc && snapshot?.cc === cc ? snapshot.items : undefined, truncated: snapshot?.truncated ?? false, status: cc && snapshot?.cc !== cc && status === 'ready' ? 'loading' as const : status, refresh, removeRecord }
}
