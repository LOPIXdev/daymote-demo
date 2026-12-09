// Browser tests for DEMO.5 "A World of Memories": the passport stamps, the country notebook, the place labels and the phone selector.
// They run against the PRODUCTION build (dist):  npm run build && npm run test:places
// Every context is a fresh, empty browser profile. Expected numbers come from the manifest the build is made from, never hardcoded.
//   ONLY=<regexp> runs the matching tests.
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  assert, context, enter, freshDiary, goDay, open, openBook, origin, readStore, saveText, settle, shots, start, stop, traffic, waitFor,
} from './harness.mjs'

process.env.DAYMOTE_TEST_DIST ??= 'dist'
await mkdir(shots, { recursive: true })
const manifest = JSON.parse(await readFile(fileURLToPath(new URL('../../src/demo/sampleContent.json', import.meta.url)), 'utf8'))
const items = manifest.days.flatMap(day => day.items.map(item => ({ ...item, date: day.when.date })))
const placed = items.filter(item => item.place)
const perCountry = {}
for (const item of placed) perCountry[item.place.cc] = (perCountry[item.place.cc] ?? 0) + 1
const codes = Object.keys(perCountry).sort()
const names = { TR: 'Türkiye', NL: 'Netherlands', DE: 'Germany', IT: 'Italy', AL: 'Albania', AT: 'Austria', CZ: 'Czechia', FR: 'France', DK: 'Denmark', CH: 'Switzerland', RS: 'Serbia', XK: 'Kosovo' }
const plural = n => `${n} ${n === 1 ? 'memory' : 'memories'}`

const results = []
async function test(name, run) {
  const began = Date.now()
  try { await run(); results.push(true); console.log(`PASS  ${name} (${Date.now() - began} ms)`) }
  catch (error) { results.push(false); console.log(`FAIL  ${name}\n      ${String(error?.stack ?? error).split('\n').slice(0, 30).join('\n      ')}`) }
}
const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : undefined
const t = (name, run) => (only && !only.test(name) ? undefined : test(name, run))
const shot = (page, name) => page.screenshot({ path: shots + name + '.png' })
const hash = page => page.evaluate(() => location.hash)
const stamp = (page, cc) => page.locator(`.passport-stamp[href="#places/${cc}"]`)
const stampCounts = async page => Object.fromEntries(await page.locator('.archive .passport-stamp').evaluateAll(nodes => nodes.map(node => [node.getAttribute('href').slice(-2), Number(node.querySelector('b').textContent)])))
const goHash = (page, value) => page.evaluate(h => { location.hash = h }, value)
const bookDates = page => page.locator('.book .place-day time').evaluateAll(nodes => nodes.map(node => node.getAttribute('datetime')))
/** Turns every page of a country notebook, collecting the dates, cities and memory heads shown. */
async function readCountry(page) {
  const seen = { dates: [], cities: [], heads: 0 }
  for (let guard = 0; guard < 80; guard++) {
    await settle(page)
    seen.dates.push(...await bookDates(page))
    seen.cities.push(...await page.locator('.book .place-city span').allInnerTexts())
    seen.heads += await page.locator('.book .head .when').count()
    const next = page.locator('.book-wrap .corner[aria-label], .book-wrap button.corner').filter({ hasText: /next/i }).first()
    if (!await next.count() || !await next.isEnabled()) break
    await page.keyboard.press('ArrowRight')
  }
  return seen
}
const deleteRows = (page, test) => page.evaluate(async cc => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  try {
    const tx = db.transaction('memories', 'readwrite'); const store = tx.objectStore('memories')
    const rows = await new Promise(res => { const r = store.getAll(); r.onsuccess = () => res(r.result) })
    for (const row of rows) if (row.record.place?.cc === cc) store.delete(row.id)
    await new Promise(res => { tx.oncomplete = res })
  } finally { db.close() }
}, test)

await start()
try {
  assert.ok(codes.length === 12 && placed.length > 250, 'the manifest places memories in twelve countries: ' + codes.join())

  await t('the stamp collection: twelve stamps with the real memory counts, a collapsible "Places I’ve been" near the top of the archive', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    const passport = page.locator('.archive .passport')
    await passport.waitFor()
    assert.match(await passport.innerText(), /Places I’ve been/)
    assert.match(await passport.innerText(), /A little world of memories\./)
    assert.equal(await page.locator('.archive .passport-stamp').count(), 12)
    assert.deepEqual(await stampCounts(page), perCountry)
    for (const cc of codes) {
      const label = await stamp(page, cc).getAttribute('aria-label')
      assert.equal(label, `${names[cc]}, ${plural(perCountry[cc])}`)
    }
    // it sits above the calendar, and every stamp image is the bundled WebP
    const order = await page.evaluate(() => [...document.querySelector('.archive').children].map(node => node.className.split(' ')[0] || node.tagName))
    assert.ok(order.indexOf('passport') > order.indexOf('today-tab') && order.indexOf('passport') < order.indexOf('years'), order.join())
    assert.equal(await page.locator('.passport-stamp img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth === 360 && /\/stamps\/[a-z]+\.webp$/.test(image.src))), true)
    // collapsible
    const toggle = page.locator('.passport-toggle')
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await shot(page, 'places-1-stamp-collection')
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    assert.equal(await page.locator('.archive .passport-stamp:visible').count(), 0)
    await toggle.click()
    assert.equal(await page.locator('.archive .passport-stamp:visible').count(), 12)
    await ctx.close()
  })

  await t('a stamp has hover and press feedback, and plays the archive sound hook; reduced motion keeps it still', async () => {
    const lively = await context({ reducedMotion: 'no-preference' })
    const page = await freshDiary(lively)
    const italy = stamp(page, 'IT')
    assert.equal(await italy.getAttribute('data-sound'), 'archive', 'the existing delegated archive sound')
    const rest = await italy.evaluate(node => getComputedStyle(node).transform)
    await italy.hover(); await page.waitForTimeout(450)
    const hover = await italy.evaluate(node => getComputedStyle(node).transform)
    assert.notEqual(hover, rest, 'hover moves the stamp')
    await page.mouse.down(); await page.waitForTimeout(200)
    const pressed = await italy.evaluate(node => getComputedStyle(node).transform)
    assert.notEqual(pressed, hover, 'pressing moves it again')
    await page.mouse.up()
    await lively.close()
    const calm = await context({ reducedMotion: 'reduce' })
    const still = await freshDiary(calm)
    const node = stamp(still, 'IT')
    const before = await node.evaluate(el => getComputedStyle(el).transform)
    await node.hover(); await still.waitForTimeout(450)
    assert.equal(await node.evaluate(el => getComputedStyle(el).transform), before, 'reduced motion: no hover movement')
    assert.ok(parseFloat(await node.evaluate(el => getComputedStyle(el).transitionDuration)) < 0.001, 'no transition')
    await calm.close()
  })

  await t('a country opens its memories at once, in order, with the city transitions, page-only navigation and a way back', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    await stamp(page, 'IT').click()
    await waitFor(async () => (await hash(page)) === '#places/IT', 'the Italy address')
    await page.locator('.book .place-head').waitFor()
    assert.match(await page.locator('.book .place-head h2').innerText(), /Italy/)
    assert.match(await page.locator('.book .place-head .t-caps').innerText(), /A little world of memories/i)
    const mine = items.filter(item => item.place?.cc === 'IT')
    await waitFor(async () => new RegExp(`${mine.length} memories`).test(await page.locator('.book .place-head .meta').first().innerText()), 'the memory count of Italy')
    await page.waitForTimeout(500)
    await shot(page, 'places-2-selected-country')
    const seen = await readCountry(page)
    const expectedDates = [...new Set(mine.map(item => item.date))]
    assert.deepEqual(seen.dates, expectedDates, 'every day once, oldest first')
    assert.deepEqual(seen.dates, [...seen.dates].sort(), 'chronological')
    // a city is named where it changes: Bari, Naples, Rome in the order of the trip (more than once if the trip returns)
    const cityOrder = []
    for (const item of mine) if (item.place.city && cityOrder.at(-1) !== item.place.city) cityOrder.push(item.place.city)
    assert.deepEqual(seen.cities, cityOrder)
    assert.ok(new Set(seen.cities).size >= 3, 'a multi-city trip: ' + seen.cities.join())
    assert.equal(seen.heads, mine.length, 'every memory of the country is a page entry, none twice')
    // page-only navigation: the last page has no "later day"
    assert.equal(await page.locator('.book-wrap .corner').filter({ hasText: /later day|earlier day/ }).count(), 0)
    // another country's first page, then the way back to the chronological diary
    await goHash(page, '#places/DK'); await page.locator('.book .place-head h2', { hasText: 'Denmark' }).waitFor(); await settle(page)
    const back = page.locator('.book .place-head').getByRole('link', { name: /Back to the diary by date/ })
    await back.click()
    await waitFor(async () => /^#(today|archive\/\d{4}-\d\d-\d\d)$/.test(await hash(page)), 'a chronological address')
    await ctx.close()
  })

  await t('the multi-city trip, a labeled spread and the plain archive, as pictures', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    await goDay(page, '2026-02-10'); await settle(page)
    await page.waitForTimeout(700)
    assert.match(await page.locator('.day-head .meta span').first().innerText(), /Copenhagen, Denmark → Zurich, Switzerland/)
    assert.ok(await page.locator('.book .head .pin').count() >= 2, 'a day with two places labels where it changes')
    await shot(page, 'places-3-labeled-spread')
    await goHash(page, '#places/DK'); await settle(page); await page.waitForTimeout(600)
    await shot(page, 'places-4-multi-city-denmark')
    await goHash(page, '#archive/2019-10-19'); await settle(page)
    await shot(page, 'places-5-normal-archive')
    await ctx.close()
  })

  await t('place labels: written once where the place changes, never an invented default, kept coordinates and capture time in the detail view', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    // a single-place day names the place in its header and not on each entry
    await goDay(page, '2026-07-16'); await settle(page)
    assert.match(await page.locator('.day-head .meta span').first().innerText(), /Belgrade, Serbia/)
    assert.equal(await page.locator('.book .head .pin').count(), 0, 'no repeated labels on a single-place day')
    // a day with no known place claims none
    const quiet = items.find(item => !item.place && manifest.days.find(day => day.when.date === item.date).items.every(other => !other.place) && item.date.startsWith('2018'))
    await goDay(page, quiet.date); await settle(page)
    assert.ok(!/Europe\/Istanbul/.test(await page.locator('.day-head .meta').first().innerText()))
    assert.equal(await page.locator('.book .head .pin').count(), 0)
    // the entry detail shows the place and the capture time of a travel photograph
    const photo = items.find(item => item.place?.taken && item.asset?.kind === 'image' && item.place.cc === 'DK')
    await goHash(page, '#entry/' + photo.id); await page.locator('.loose-sheet[data-kind="entry"] .entry-times').waitFor()
    const times = await page.locator('.loose-sheet .entry-times').innerText()
    assert.match(times, /place\s+copenhagen, denmark/i)
    assert.match(times, /taken\s+\d{1,2} \w{3} \d{4}, \d\d:\d\d/i)
    assert.ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(photo.place.taken) && Number.isFinite(photo.place.lat) && Number.isFinite(photo.place.lon), 'the seed keeps the original capture time and coordinates')
    await ctx.close()
  })

  await t('counts follow edits: deleting from the country view updates the stamp and the day view; visitors’ own entries count nowhere; reset restores', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    const before = await stampCounts(page)
    await saveText(page, 'A visitor line that has no place at all.')
    await page.waitForFunction(() => location.hash.startsWith('#today'))
    await page.waitForTimeout(500)
    assert.deepEqual(await stampCounts(page), before, 'a visitor’s memory is not assigned to any country')
    await stamp(page, 'XK').click()
    await page.locator('.book .place-head').waitFor(); await settle(page)
    const victim = items.find(item => item.place?.cc === 'XK' && item.asset?.kind === 'image')
    await goHash(page, '#entry/' + victim.id)
    await page.locator('.loose-sheet[data-kind="entry"] .entry.detail').waitFor()
    await page.getByRole('button', { name: 'Delete entry' }).click()
    await page.getByRole('button', { name: 'Delete permanently' }).click()
    await waitFor(async () => (await stampCounts(page)).XK === before.XK - 1, 'the Kosovo stamp to count one memory less')
    await goHash(page, '#places/XK'); await settle(page)
    assert.match(await page.locator('.book .place-head .meta').first().innerText(), new RegExp(`${before.XK - 1} memories`))
    assert.deepEqual(await stampCounts(page), { ...before, XK: before.XK - 1 })
    await goDay(page, victim.date); await settle(page)
    assert.equal((await readStore(page, 'memories')).some(row => row.id === victim.id), false, 'the day view and the store agree')
    // reset brings the whole archive back
    await page.evaluate(() => { location.hash = '#settings' })
    const panel = page.locator('.loose-sheet[data-kind="settings"]')
    await panel.waitFor()
    await panel.getByRole('button', { name: 'Restore original diary' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reset diary' }).click()
    await waitFor(async () => (await readStore(page, 'memories')).some(row => row.id === victim.id), 'the archive to be planted again')
    await goHash(page, '#today'); await page.waitForTimeout(800)
    assert.deepEqual(await stampCounts(page), before, 'reset: the real counts again')
    await ctx.close()
  })

  await t('an emptied country is honest: its stamp fades, its notebook says so, and no other country is touched', async () => {
    const ctx = await context()
    const page = await freshDiary(ctx)
    const before = await stampCounts(page)
    await deleteRows(page, 'XK')
    await goHash(page, '#places/XK'); await settle(page); await page.waitForTimeout(600)
    assert.match(await page.locator('.book').first().innerText(), /Nothing is filed under Kosovo right now/)
    assert.deepEqual(await stampCounts(page), { ...before, XK: 0 })
    assert.equal(await stamp(page, 'XK').getAttribute('data-empty'), 'true')
    assert.match(await stamp(page, 'XK').getAttribute('aria-label'), /no memories left/)
    await ctx.close()
  })

  await t('phones: a small globe tab opens a paper sheet of stamps, closes after a choice, and the archive drawer stays free of the stamps', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const page = await freshDiary(ctx)
    const toggle = page.locator('.places-toggle')
    await toggle.waitFor()
    assert.equal(await page.locator('.archive .passport').count(), 0, 'twelve stamps are not permanently on the phone')
    assert.equal(await page.locator('.places-sheet').evaluate(node => getComputedStyle(node).visibility), 'hidden')
    const box = await toggle.boundingBox()
    assert.ok(box.width >= 40 && box.height >= 40, 'a comfortable touch target')
    await shot(page, 'places-6-mobile-closed')
    await toggle.tap()
    await page.locator('.places-sheet[data-open]').waitFor()
    await page.waitForTimeout(600)
    assert.equal(await page.locator('.places-sheet .passport-stamp').count(), 12)
    assert.deepEqual(Object.fromEntries(await page.locator('.places-sheet .passport-stamp').evaluateAll(nodes => nodes.map(node => [node.getAttribute('href').slice(-2), Number(node.querySelector('b').textContent)]))), perCountry)
    await shot(page, 'places-7-mobile-selector')
    await page.locator('.places-sheet .passport-stamp[href="#places/NL"]').tap()
    await waitFor(async () => (await hash(page)) === '#places/NL', 'the Netherlands address')
    await page.waitForTimeout(700)
    assert.equal(await page.locator('.places-sheet[data-open]').count(), 0, 'the sheet closes after a choice')
    await page.locator('.book .place-head').waitFor()
    await shot(page, 'places-8-mobile-country')
    // the archive drawer still opens on its own
    await page.locator('.archive-toggle').tap()
    await page.locator('.archive.open').waitFor()
    assert.equal(await page.locator('.archive .passport').count(), 0)
    await ctx.close()
  })

  await t('under a path prefix the stamps and the places routes work, and nothing is missing', async () => {
    await stop()
    const prefix = '/live/daymote-demo/'
    await start({ base: prefix })
    const ctx = await context()
    const failed = []
    const page = await open(ctx, prefix)
    page.on('response', response => { if (response.status() >= 400) failed.push(response.status() + ' ' + response.url()) })
    const stamps = []
    page.on('request', request => { if (request.url().includes('/stamps/')) stamps.push(new URL(request.url()).pathname) })
    await enter(page); await openBook(page)
    await page.locator('.passport-stamp').first().waitFor()
    await page.waitForTimeout(800)
    assert.ok(stamps.length >= 12 && stamps.every(path => path.startsWith(prefix + 'stamps/')), JSON.stringify(stamps))
    await stamp(page, 'DE').click()
    await page.locator('.book .place-head').waitFor(); await page.waitForTimeout(800)
    assert.ok(await page.locator('.place-stamp').evaluate(node => node.complete && node.naturalWidth > 0), 'the country stamp decodes')
    assert.deepEqual(failed, [], 'no missing file under the prefix')
    await ctx.close()
  })

  await t('nothing leaves the browser: no external request, no backend, no console error', async () => {
    assert.deepEqual(traffic.external, [], 'external requests')
    const api = traffic.requests.filter(request => /\/api\/|\/v1\//.test(new URL(request.url).pathname) || request.method !== 'GET')
    assert.deepEqual(api.map(request => request.method + ' ' + request.url), [], 'backend or non-GET requests')
    assert.deepEqual(traffic.consoleErrors, [], 'console errors')
  })
} finally { await stop().catch(() => undefined) }
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`)
process.exit(results.every(Boolean) ? 0 : 1)
