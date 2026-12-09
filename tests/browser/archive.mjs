// Browser tests for the shipped personal archive and its "Through the years" selector. They run against the PRODUCTION
// build (dist), the one that really ships the archive:  npm run build && npm run test:archive
// Every context is a fresh, empty browser profile. Nothing here reads or writes the owner's media; the expected numbers are
// derived from the same manifest the build is made from, never hardcoded.
//   ONLY=<regexp> runs the matching tests.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  assert, context, countAll, enter, fakeMemory, freshDiary, goDay, open, openBook, origin, putRows, readMeta, readStore, saveText, settle, start, stop, traffic, waitFor,
} from './harness.mjs'

process.env.DAYMOTE_TEST_DIST ??= 'dist'
const manifest = JSON.parse(await readFile(fileURLToPath(new URL('../../src/demo/sampleContent.json', import.meta.url)), 'utf8'))
const days = Object.fromEntries(manifest.days.map(day => [day.when.date, day.items.length]))
const files = date => manifest.days.find(day => day.when.date === date).items.filter(item => item.asset).map(item => item.asset.file)
const byYear = new Map()
for (const [date, n] of Object.entries(days)) {
  const year = Number(date.slice(0, 4))
  const info = byYear.get(year) ?? { days: 0, memories: 0, first: date, last: date }
  info.days++; info.memories += n; info.first = date < info.first ? date : info.first; info.last = date > info.last ? date : info.last
  byYear.set(year, info)
}
const populatedYears = [...byYear.keys()].sort((a, b) => a - b)
// The journal's own day: when today is a day the archive already holds (2026-12-09 holds the creator's welcome), it routes to #today.
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`
const tally = info => `${plural(info.days, 'day')} with memories, ${plural(info.memories, 'memory', 'memories')}`
const media = '/demo-media/content/'

const results = []
async function test(name, run) {
  const began = Date.now()
  try { await run(); results.push(true); console.log(`PASS  ${name} (${Date.now() - began} ms)`) }
  catch (error) { results.push(false); console.log(`FAIL  ${name}\n      ${String(error?.stack ?? error).split('\n').slice(0, 7).join('\n      ')}`) }
}
const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : undefined
const t = (name, run) => (only && !only.test(name) ? undefined : test(name, run))
const hash = page => page.evaluate(() => location.hash)
const trigger = page => page.locator('.year-trigger')
const triggerLabel = page => trigger(page).getAttribute('aria-label')
const openIndex = async page => { if (await trigger(page).getAttribute('aria-expanded') !== 'true') await trigger(page).click(); await page.locator('#year-index').waitFor() }
const card = (page, year) => page.locator('.year-card', { hasText: String(year) }).first()
const memoriesToday = async page => (await readStore(page, 'memories')).filter(row => row.visitor).length

await start()
try {
  assert.ok(populatedYears.length >= 10 && populatedYears[0] === 2007, 'the manifest spans the archive: ' + populatedYears.join())

  await t('year index: every year from the first memory to now, populated and empty years told apart, counts match the manifest', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    const current = new Date().getFullYear()
    await openIndex(page)
    const cards = page.locator('.year-card')
    assert.equal(await cards.count(), current - 2007 + 1, 'one card per year, 2007 to the current year, nothing hardcoded')
    assert.equal(await card(page, 2007).count(), 1)
    assert.equal(await page.locator('.year-card[data-populated]').count(), populatedYears.length)
    for (const year of [2007, 2008, 2016, 2021, 2026]) {
      const label = await card(page, year).getAttribute('aria-label')
      assert.ok(label.includes(tally(byYear.get(year))), `${year}: ${label}`)
    }
    for (let year = 2007; year <= current; year++) {
      const populated = await card(page, year).evaluate(node => node.hasAttribute('data-populated'))
      assert.equal(populated, byYear.has(year), 'populated state of ' + year)
    }
    assert.match(await card(page, 2010).getAttribute('aria-label'), /no memories/)
    assert.equal(await page.locator(`.year-card[data-current]`).count(), 1)
    assert.equal(await page.locator('.year-card[data-selected="true"]').count(), 1)
    await page.screenshot({ path: 'test-results/archive-year-index.png' })
    await ctx.close()
  })

  await t('year index: direct jumps, First and Latest, empty years, Escape and keyboard', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    await openIndex(page)
    await card(page, 2007).click()
    assert.ok((await triggerLabel(page)).startsWith('2007,'), await triggerLabel(page))
    assert.equal(await page.locator('#year-index').count(), 0, 'picking a year closes the index')
    const meta = page.locator('.year-meta')
    assert.ok((await meta.innerText()).includes(plural(byYear.get(2007).days, 'day')))
    await meta.getByRole('button', { name: 'First' }).click()
    await waitFor(async () => (await hash(page)).includes(byYear.get(2007).first), 'the first day of 2007')
    await settle(page)
    await page.locator('.book').first().getByText('March').first().waitFor()
    await openIndex(page)
    await card(page, 2026).click()
    await page.locator('.year-meta').getByRole('button', { name: 'Latest' }).click()
    await waitFor(async () => { const h = await hash(page); return h.includes(byYear.get(2026).last) || (byYear.get(2026).last === todayIso && h.startsWith('#today')) }, 'the latest day of 2026')
    // an empty year is reachable and honest, and its folders stay quiet
    await openIndex(page)
    await card(page, 2010).click()
    assert.ok((await page.locator('.year-meta').innerText()).includes('Nothing filed in 2010'))
    assert.equal(await page.locator('.year-meta button').count(), 0, 'no First or Latest for an empty year')
    // the previous and next steps still move one year at a time
    await page.getByRole('button', { name: /^Previous year, 2009/ }).click()
    assert.ok((await triggerLabel(page)).startsWith('2009,'))
    await page.getByRole('button', { name: /^Next year, 2010/ }).click()
    // keyboard: the trigger opens the index, arrows move, Enter picks, Escape closes and returns focus
    await trigger(page).focus()
    await page.keyboard.press('Enter')
    await page.locator('#year-index').waitFor()
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('year-card')), true, 'focus enters the grid')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowDown')
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('year-card')), true)
    await page.keyboard.press('Escape')
    await page.locator('#year-index').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('year-trigger')), true, 'focus returns to the trigger')
    await page.keyboard.press('Enter')
    await page.locator('#year-index').waitFor()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.locator('#year-index').waitFor({ state: 'detached' })
    await ctx.close()
  })

  await t('month folders and day dots follow the manifest', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    await goDay(page, '2023-07-28'); await settle(page)
    const july = Object.keys(days).filter(date => date.startsWith('2023-07'))
    const folder = page.locator('.folder', { hasText: /^\s*July/i }).first()
    assert.match(await folder.innerText(), new RegExp(`${july.length}\\s*DAYS?`, 'i'))
    const row = page.getByRole('button', { name: /^Fri 28 July/ })
    assert.ok((await row.getAttribute('aria-label')).includes(plural(days['2023-07-28'], 'memory', 'memories')), await row.getAttribute('aria-label'))
    await ctx.close()
  })

  await t('the index follows the visitor: add, delete and reset move the counts, and the archive is untouched', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    const current = new Date().getFullYear()
    const before = await triggerLabel(page)
    const archiveRows = (await readStore(page, 'memories')).length
    assert.equal(archiveRows, Object.values(days).reduce((a, b) => a + b, 0), 'the whole archive is planted as metadata rows')
    await saveText(page, 'A visitor line for the archive test.')
    await page.waitForFunction(() => location.hash.startsWith('#today'))
    await waitFor(async () => (await triggerLabel(page)) !== before, 'the year index to count the new memory')
    const info = byYear.get(current) ?? { days: 0, memories: 0 }
    const newDay = days[todayIso] ? 0 : 1 // a visitor line on a day the archive already fills adds a memory, not a day
    assert.ok((await triggerLabel(page)).includes(`${plural(info.days + newDay, 'day')} with memories, ${plural(info.memories + 1, 'memory', 'memories')}`), await triggerLabel(page))
    const id = (await readStore(page, 'memories')).find(row => row.visitor).id
    await page.evaluate(h => { location.hash = h }, `#entry/${id}`)
    await page.getByRole('button', { name: 'Delete entry' }).click()
    await page.getByRole('button', { name: 'Delete permanently' }).click()
    await waitFor(async () => (await triggerLabel(page)) === before, 'the year index to drop the deleted memory')
    // reset: a visitor entry goes, the archive stays exactly as shipped
    await saveText(page, 'Another visitor line.')
    await page.waitForFunction(() => location.hash.startsWith('#today'))
    await page.evaluate(() => { location.hash = '#settings' })
    const panel = page.locator('.loose-sheet[data-kind="settings"]')
    await panel.waitFor()
    await panel.getByRole('button', { name: 'Restore original diary' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reset diary' }).click()
    await waitFor(async () => (await readMeta(page)).epoch === 2, 'the reset')
    await waitFor(async () => (await readStore(page, 'memories')).length === archiveRows, 'the archive to be planted again')
    await waitFor(async () => (await triggerLabel(page)) === before, 'the index after the reset')
    assert.equal(await memoriesToday(page), 0)
    await ctx.close()
  })

  await t('lazy media: entering the demo and browsing fetches no archive media until a page needs it', async () => {
    const ctx = await context()
    const page = await open(ctx)
    const seen = []
    page.on('response', response => { const url = new URL(response.url()); if (url.pathname.includes(media)) seen.push({ file: url.pathname.slice(url.pathname.indexOf(media) + 1), status: response.status() }) })
    await enter(page); await openBook(page)
    await goDay(page, '2023-07-28'); await settle(page)
    await page.waitForTimeout(800)
    // The diary opens on Today. When Today holds archive photos (2026-12-09 does) they are the day the visitor really sees first.
    const expected = [...files('2023-07-28'), ...(days[todayIso] ? files(todayIso) : [])].map(file => 'demo-media/' + file)
    assert.ok(seen.length > 0, 'the day shows its photos')
    assert.ok(seen.every(item => expected.includes(item.file)), 'only this day\'s files were requested: ' + JSON.stringify(seen))
    assert.ok(seen.every(item => item.status === 200 || item.status === 206), JSON.stringify(seen))
    const videos = expected.filter(file => file.endsWith('.mp4'))
    assert.ok(videos.length > 0 && seen.every(item => !videos.includes(item.file)), 'a video is not fetched before it is opened')
    // nothing was copied into the browser's database
    assert.deepEqual((await readStore(page, 'blobs')).length, 0, 'bundled media is never stored in IndexedDB')
    await ctx.close()
  })

  await t('a bundled video really plays when opened, and stays a same-origin file', async () => {
    const ctx = await context()
    const page = await open(ctx)
    const seen = []
    page.on('response', response => { const url = new URL(response.url()); if (url.pathname.endsWith('.mp4')) seen.push({ url: response.url(), status: response.status() }) })
    await enter(page); await openBook(page)
    await goDay(page, '2007-03-14'); await settle(page)
    await page.getByRole('button', { name: /video player/i }).first().click()
    const video = page.locator('.book video').first()
    await video.waitFor()
    await video.evaluate(node => node.play())
    await waitFor(() => video.evaluate(node => node.readyState >= 2 && node.currentTime > 0.1 && !node.paused), 'the video to play', 15000)
    assert.ok(await video.evaluate(node => node.videoWidth > 0 && node.duration > 0))
    assert.ok(seen.length > 0 && seen.every(item => item.url.startsWith(origin) && [200, 206].includes(item.status)), JSON.stringify(seen))
    await ctx.close()
  })

  await t('visitor limits stay in force and the shipped archive does not count against them', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    const anchor = (await readMeta(page)).anchorDay
    await page.evaluate(() => { location.hash = '#settings' })
    const panel = page.locator('.loose-sheet[data-kind="settings"]')
    await panel.waitFor()
    // the usage line is read from the database a moment after the panel opens
    await waitFor(async () => /\b0 of 50\b/.test(await panel.innerText()), 'the usage line to say 0 of 50: the archive is not counted')
    await page.evaluate(() => { location.hash = '#today' })
    await putRows(page, await Promise.all(Array.from({ length: 50 }, (_, i) => fakeMemory(i + 1, anchor))))
    await saveText(page, 'ONE TOO MANY')
    await page.locator('.composer [role="alert"]').first().waitFor()
    assert.match(await page.locator('.composer [role="alert"]').first().innerText(), /50/)
    assert.equal(await memoriesToday(page), 50)
    await ctx.close()
  })

  await t('under a path prefix: the same build works, every file resolves, media plays from the prefixed path', async () => {
    await stop()
    const prefix = '/live/daymote-demo/'
    await start({ base: prefix })
    const ctx = await context()
    const failed = []
    const page = await open(ctx, prefix)
    page.on('response', response => { if (response.status() >= 400) failed.push(response.status() + ' ' + response.url()) })
    const content = []
    page.on('request', request => { if (request.url().includes(media)) content.push(new URL(request.url()).pathname) })
    await enter(page); await openBook(page)
    await goDay(page, '2016-12-29'); await settle(page)
    await page.waitForTimeout(800)
    assert.ok(content.length > 0 && content.every(path => path.startsWith(prefix + 'demo-media/content/')), JSON.stringify(content))
    assert.ok(await page.locator('.book img').first().evaluate(node => node.complete && node.naturalWidth > 0), 'a photo decodes')
    await openIndex(page)
    await card(page, 2007).click()
    assert.ok((await triggerLabel(page)).startsWith('2007,'))
    assert.deepEqual(failed, [], 'no missing file under the prefix')
    await ctx.close()
  })

  await t('the day header names where the day’s own memories were, in order, and never a blanket Istanbul', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    const meta = async date => { await goDay(page, date); await settle(page); return page.locator('.day-head .meta span').first().innerText() }
    assert.equal(await meta('2026-07-16'), `2026 · Belgrade, Serbia · ${plural(days['2026-07-16'], 'memory', 'memories')}`)
    assert.equal(await meta('2025-09-14'), `2025 · Paris, France · ${plural(days['2025-09-14'], 'memory', 'memories')}`)
    assert.equal(await meta('2026-02-10'), `2026 · Copenhagen, Denmark → Zurich, Switzerland · ${plural(days['2026-02-10'], 'memory', 'memories')}`, 'a day that crossed a border names both places')
    assert.equal(await meta('2017-01-17'), '2017 · 1 memory')
    assert.ok(!(await meta('2023-07-28')).includes('Europe/Istanbul'))
    await page.evaluate(() => { location.hash = '#archive/2026-07-16' }); await settle(page)
    await page.screenshot({ path: 'test-results/day-place.png' })
    await ctx.close()
  })

  await t('nothing leaves the browser: no backend, no external request, no console error', async () => {
    assert.deepEqual(traffic.external, [], 'external requests')
    const api = traffic.requests.filter(request => /\/api\/|\/v1\//.test(new URL(request.url).pathname) || request.method !== 'GET')
    assert.deepEqual(api.map(request => request.method + ' ' + request.url), [], 'backend or non-GET requests')
    assert.deepEqual(traffic.consoleErrors, [], 'console errors')
  })
} finally { await stop().catch(() => undefined) }
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`)
process.exit(results.every(Boolean) ? 0 : 1)
