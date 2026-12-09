/**
 * The only place that opens IndexedDB for the public demo. One database, one version. Everything the visitor
 * creates lives here as plain records and Blobs, and everything is removed together when a session ends.
 */
export const DB_NAME = 'daymote-demo'
const DB_VERSION = 1
export const STORES = ['meta', 'memories', 'revisions', 'blobs', 'refinements'] as const
export type StoreName = typeof STORES[number]

/** The session record is not valid for this write. The caller should re-read the session state. */
export class SessionGone extends Error {
  reason: 'missing' | 'expired' | 'replaced' | 'reset'
  constructor(reason: 'missing' | 'expired' | 'replaced' | 'reset') {
    super('demo_session_' + reason)
    this.reason = reason
  }
}

let opened: Promise<IDBDatabase> | undefined
const OPEN_LIMIT_MS = 10000

export function openDatabase(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION)
    // A storage that never answers must not leave the page waiting for ever: give up, so the next attempt opens it afresh.
    let gaveUp = false
    const timer = setTimeout(() => { gaveUp = true; reject(new DOMException('Opening the demo storage timed out.', 'TimeoutError')) }, OPEN_LIMIT_MS)
    open.onupgradeneeded = () => {
      const db = open.result
      db.createObjectStore('meta')
      db.createObjectStore('memories', { keyPath: 'id' })
      db.createObjectStore('revisions')
      db.createObjectStore('blobs')
      db.createObjectStore('refinements', { keyPath: 'id' })
    }
    open.onblocked = () => { clearTimeout(timer); reject(new DOMException('Another tab holds an older version of the demo storage open.', 'InvalidStateError')) }
    open.onsuccess = () => {
      clearTimeout(timer)
      const db = open.result
      if (gaveUp) { db.close(); return }
      // Never block another tab's upgrade or a deleteDatabase. Reopen lazily afterwards.
      db.onversionchange = () => { db.close(); opened = undefined }
      db.onclose = () => { opened = undefined }
      resolve(db)
    }
    open.onerror = () => { clearTimeout(timer); reject(open.error) }
  }).catch(error => { opened = undefined; throw error })
  return opened
}

export const request = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})

export type Tx = { store: (name: StoreName) => IDBObjectStore }

/**
 * Runs `work` in one transaction. Only IndexedDB requests may be awaited inside `work`, otherwise the transaction
 * would auto-commit. Any thrown error aborts the whole transaction, including quota errors raised at commit time.
 */
export async function transact<T>(names: readonly StoreName[], mode: IDBTransactionMode, work: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction([...names], mode)
    let result: T
    let failure: unknown
    let failed = false
    tx.oncomplete = () => (failed ? reject(failure) : resolve(result))
    tx.onabort = () => reject(failed ? failure : tx.error ?? new DOMException('The storage transaction was aborted.', 'AbortError'))
    work({ store: name => tx.objectStore(name) }).then(value => { result = value }, error => {
      failed = true
      failure = error
      try { tx.abort() } catch { /* Already finished. */ }
    })
  })
}

export const isQuotaError = (error: unknown) => error instanceof DOMException
  && (error.name === 'QuotaExceededError' || error.code === 22 || error.name === 'UnknownError')
