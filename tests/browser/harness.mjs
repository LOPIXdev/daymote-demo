// Shared helpers for the browser tests. The suite drives the production build in headless Chrome. It never touches a
// real diary: every context is a fresh, empty browser profile, so there is no stored session, owner content or credential.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

export const root = fileURLToPath(new URL('../../', import.meta.url))
export const PORT = Number(process.env.DAYMOTE_DEMO_TEST_PORT ?? 18482)
export const origin = `http://127.0.0.1:${PORT}`
export const shots = fileURLToPath(new URL('../../test-results/screenshots/', import.meta.url))
export const media = name => fileURLToPath(new URL('../../public/demo-media/' + name, import.meta.url))
export { assert }

let server, browser
export async function start({ base } = {}) {
  server = await preview({ root, ...(base ? { base } : {}), build: { outDir: process.env.DAYMOTE_TEST_DIST ?? 'dist-fixture' }, logLevel: 'error', preview: { host: '127.0.0.1', port: PORT, strictPort: true } })
  browser = await chromium.launch({
    ...(process.env.DAYMOTE_TEST_BROWSER ? { executablePath: process.env.DAYMOTE_TEST_BROWSER } : { channel: 'chrome' }),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  })
  return browser
}
export async function stop() {
  await browser?.close()
  await new Promise(resolve => server ? server.httpServer.close(resolve) : resolve())
}

/** Every request made by every page, so the suite can prove nothing leaves the browser or reaches a backend. */
export const traffic = { requests: [], external: [], consoleErrors: [] }

const probe = `
  window.__urls = new Set(); window.__beacons = 0; window.__quota = false
  const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL)
  URL.createObjectURL = o => { const u = create(o); window.__urls.add(u); return u }
  URL.revokeObjectURL = u => { window.__urls.delete(u); return revoke(u) }
  const beacon = navigator.sendBeacon?.bind(navigator)
  navigator.sendBeacon = (...a) => { window.__beacons++; return beacon ? beacon(...a) : false }
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (...a) {
    if (window.__quota === true || window.__quota === this.name) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    return put.apply(this, a)
  }
`

export async function context(options = {}, { stubChannel = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', permissions: ['microphone'], ...options })
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin && url.protocol.startsWith('http')) { traffic.external.push(url.href); return route.abort() }
    return route.continue()
  })
  ctx.on('request', request => traffic.requests.push({ url: request.url(), method: request.method(), body: request.postData() ?? '' }))
  await ctx.addInitScript(probe)
  if (stubChannel) {
    // Simulates a tab that missed every cross-tab message (for example one frozen in the background).
    await ctx.addInitScript(() => { window.BroadcastChannel = class { postMessage() {} addEventListener() {} close() {} } })
  }
  return ctx
}

export async function open(ctx, path = '/') {
  const page = await ctx.newPage()
  page.on('console', message => { if (message.type() === 'error') traffic.consoleErrors.push(message.text()) })
  page.on('pageerror', error => traffic.consoleErrors.push('pageerror: ' + error.message))
  await page.goto(origin + path)
  return page
}

export const enterButton = page => page.getByRole('button', { name: /Enter the demo/ })
export async function enter(page) {
  await enterButton(page).click()
  await page.locator('.book[data-state="closed"]').waitFor({ timeout: 10000 })
  // The welcome page hands over to the diary with a short animation; the diary is usable once its layer has gone.
  await page.locator('.locked').waitFor({ state: 'detached', timeout: 10000 })
}
export async function openBook(page) {
  await page.locator('.cover-hit').click()
  await page.locator('.book[data-state="open"]').waitFor({ timeout: 10000 })
  await settle(page)
}
export async function freshDiary(ctx, path = '/') {
  const page = await open(ctx, path)
  await enter(page)
  await openBook(page)
  return page
}
export const settle = page => page.waitForTimeout(450)

export async function waitFor(fn, message, timeout = 10000, every = 120) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last } catch (error) { last = error }
    await new Promise(resolve => setTimeout(resolve, every))
  }
  throw new Error('Timed out waiting for ' + message + (last instanceof Error ? ': ' + last.message : ''))
}

export const bookText = page => page.locator('.book').first().evaluate(node => node.textContent ?? '')
export const hasText = (page, text) => bookText(page).then(value => value.includes(text))
export const waitText = (page, text, timeout) => waitFor(() => hasText(page, text), `"${text}" in the notebook`, timeout)

export const day = (offset, anchor) => {
  const date = new Date(`${anchor}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - offset)
  return date.toISOString().slice(0, 10)
}
export async function goDay(page, value, view) {
  await page.evaluate(([v, w]) => { location.hash = `#archive/${v}` + (w ? '?view=refined' : '') }, [value, view === 'refined'])
  await page.waitForTimeout(500)
}

// ----- raw IndexedDB access (the same database the app uses) -----
// Plain functions are serialised by Playwright, so nothing is evaluated from a string (the page's CSP forbids that).
export const readStore = (page, store) => page.evaluate(async name => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  try {
    const rows = await new Promise((res, rej) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
    return name === 'blobs' ? rows.map(b => ({ size: b.size, type: b.type })) : rows
  } finally { db.close() }
}, store)
export const readMeta = page => page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  try { return await new Promise((res, rej) => { const r = db.transaction('meta').objectStore('meta').get('session'); r.onsuccess = () => res(r.result ?? null); r.onerror = () => rej(r.error) }) } finally { db.close() }
})
export const patchMeta = (page, patch) => page.evaluate(async change => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  try {
    const tx = db.transaction('meta', 'readwrite'); const store = tx.objectStore('meta')
    const current = await new Promise(res => { const r = store.get('session'); r.onsuccess = () => res(r.result) })
    store.put({ ...current, ...change }, 'session')
    await new Promise(res => { tx.oncomplete = res })
  } finally { db.close() }
}, patch)
export const putRows = (page, rows) => page.evaluate(async list => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  try {
    const tx = db.transaction('memories', 'readwrite')
    for (const row of list) tx.objectStore('memories').put(row)
    await new Promise(res => { tx.oncomplete = res })
  } finally { db.close() }
}, rows)
export const countAll = async page => Object.fromEntries(await Promise.all(['memories', 'revisions', 'blobs', 'refinements'].map(async s => [s, (await readStore(page, s)).length])))

export async function saveText(page, text, note = '') {
  await page.evaluate(() => { location.hash = '#capture/write' })
  const box = page.locator('textarea#thought')
  await box.waitFor()
  await box.fill(text)
  if (note) { await page.locator('.capture-note summary').click(); await page.locator('#capture-note').fill(note) }
  await page.getByRole('button', { name: /^Send/ }).click()
}

export async function fakeMemory(index, anchor) {
  const id = `fa4e${String(index).padStart(4, '0')}-0000-4000-8000-${String(index).padStart(12, '0')}`
  const captured = `${anchor}T1${index % 6}:${String(index % 60).padStart(2, '0')}:00.000000Z`
  return { id, visitor: true, record: { id, captured_at: captured, received_at: captured, capture_method: 'text', source: 'web', capture_offset_minutes: null,
    capture_zone: null, original_text: 'filler ' + index, original_transcript: null, transcript_segments: [], original_note: null, original_audio_asset_id: null,
    assets: [], state: 'ready', version: 0, current_revision: null } }
}
export const file = path => readFile(path)
