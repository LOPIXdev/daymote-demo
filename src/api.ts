import { ApiError } from './apiError.ts'
import { localRequest } from './demo/localApi.ts'

export { ApiError }

/** In the public demo a session problem (ended, expired, replaced, reset elsewhere) is reported as a 401. */
export function requiresLogin(error: unknown) {
  return error instanceof ApiError && error.status === 401
}

export function errorMessage(error: unknown) {
  if (requiresLogin(error)) return 'This demo session has ended.'
  if (error instanceof ApiError && error.detail === 'storage_full') return 'Your browser has no storage space left for this demo. Nothing was changed.'
  if (error instanceof ApiError && error.detail === 'memory_limit') return 'This demo keeps up to 50 of your memories per session. Delete one or reset the diary.'
  if (error instanceof ApiError && error.detail === 'revision_limit') return 'This demo keeps a limited number of edits per session. Reset the diary to start over.'
  if (error instanceof ApiError && error.status === 404) return 'This entry is no longer in the diary.'
  if (error instanceof ApiError && error.detail === 'revision_conflict') return 'This entry changed in another tab.'
  return 'Something went wrong in this browser. Please try again.'
}

/**
 * The one data seam of the public demo. The private product sends these calls to its server. Here they are answered by
 * the browser-local store in `demo/localApi.ts`, so the unchanged interface runs without any backend or network.
 * `csrf` is kept only for signature compatibility. There is no credential in this build.
 */
export async function request(path: string, method = 'GET', _csrf?: string, body?: unknown, cancellation?: AbortSignal) {
  const response = await localRequest(path, method, body, cancellation)
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(response.status, data?.detail ?? 'request_failed')
  }
  return response
}
