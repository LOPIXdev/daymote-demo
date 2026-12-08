import { ApiError, errorMessage, requiresLogin } from './api.ts'

/** A save that the store refused becomes a plain, honest message. A refused session also re-aligns this tab. */
export function explain(error: unknown, expire: () => void): unknown {
  if (!(error instanceof ApiError)) return error
  if (requiresLogin(error)) { expire(); return new Error('This demo session ended or was reset in another tab, so nothing was saved.') }
  return new Error(errorMessage(error))
}
