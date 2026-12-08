const MiB = 1024 * 1024

/**
 * Public-demo resource limits. They are enforced inside the IndexedDB write transaction (see store.ts),
 * so a rejected save never leaves a partial record behind. Documented in README.md.
 */
export const demoLimits = {
  /** Fixed lifetime of a temporary session, counted from the explicit "Enter the demo" click. */
  sessionMs: 60 * 60 * 1000,
  /** Visitor-created memories per session. The curated sample memories do not count. */
  memories: 50,
  /** Total visitor-added media per session. */
  mediaBytes: 50 * MiB,
  /** One imported asset. Type-specific limits in mediaFormats.ts can be stricter. */
  assetBytes: 25 * MiB,
  /** Manual and accepted revisions per session, so edits cannot grow storage without bound. */
  revisions: 200,
}

export const WARN_MS = 5 * 60 * 1000
export const mib = (bytes: number) => (bytes / MiB).toLocaleString('en-GB', { maximumFractionDigits: 1 })
