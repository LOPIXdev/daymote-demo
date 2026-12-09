import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { requiresLogin } from '../api'
import { listDayCounts, type PlaceCounts } from '../records'
import type { Session } from '../session'
import { summarizeDays } from './archiveIndex'

/** `places` is how many memories each country holds (and each city in it): the same read that counts the days, so both stay in step. */
export type DayIndex = { status: 'loading' | 'ready' | 'error', days: Record<string, number>, places: PlaceCounts }

/**
 * The archive index: how many memories each journal day holds, for the whole diary, read in one cheap request that
 * touches no media. It is read when the diary opens and read again when the day's entries change (a capture, a delete),
 * so the year, month and day indicators always follow the active session's records.
 */
export function useArchive(session: Session, online: boolean, active: () => boolean, expire: () => void) {
  const [index, setIndex] = useState<DayIndex>({ status: 'loading', days: {}, places: {} })
  // Callers pass inline values. Reading them through a ref keeps load and refresh referentially stable.
  const latest = useRef({ session, online, active, expire })
  latest.current = { session, online, active, expire }
  const controller = useRef<AbortController>(undefined)
  const loaded = useRef(false)

  const load = useCallback(() => {
    const { session, online, active, expire } = latest.current
    if (!online || !active()) return
    controller.current?.abort()
    const mine = new AbortController()
    controller.current = mine
    // Keep showing the previous counts while a newer read is under way.
    setIndex(old => old.status === 'ready' ? old : { status: 'loading', days: old.days, places: old.places })
    listDayCounts(session.csrf, mine.signal).then(result => {
      if (mine.signal.aborted || !latest.current.active()) return
      loaded.current = true
      setIndex({ status: 'ready', days: result.days, places: result.places })
    }).catch(cause => {
      if (mine.signal.aborted || !latest.current.active()) return
      if (requiresLogin(cause)) { expire(); return }
      setIndex(old => ({ status: 'error', days: old.days, places: old.places }))
    })
  }, [])

  /** Read again after the diary's entries changed. */
  const refresh = useCallback(() => { if (loaded.current) load() }, [load])
  useEffect(() => { if (online && !loaded.current) load() }, [online, load])
  useEffect(() => () => controller.current?.abort(), [])

  const summary = useMemo(() => summarizeDays(index.days), [index.days])
  return { index, summary, refresh, retry: load }
}
