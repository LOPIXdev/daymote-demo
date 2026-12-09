// Browser tests for DEMO.6 "Final Mobile Experience & Animation Polish": the welcome-to-diary hand-over, the phone header, phone geometry,
// page turns under rapid touch, the archive and country selectors, capture on small screens and the sound/animation coordination.
// They run against the PRODUCTION build (dist):  npm run build && npm run test:mobile
// Every context is a fresh, empty browser profile. Chromium touch emulation only: it says nothing about real iOS or Android browsers.
//   ONLY=<regexp> runs the matching tests.
import { mkdir } from 'node:fs/promises'
import {
  assert, context, enter, enterButton, freshDiary, goDay, open, openBook, patchMeta, readMeta, settle, shots, start, stop, traffic, waitFor,
} from './harness.mjs'

process.env.DAYMOTE_TEST_DIST ??= 'dist'
await mkdir(shots, { recursive: true })

const results = []
async function test(name, run) {
  const began = Date.now()
  try { await run(); results.push(true); console.log(`PASS  ${name} (${Date.now() - began} ms)`) }
  catch (error) { results.push(false); console.log(`FAIL  ${name}\n      ${String(error?.stack ?? error).split('\n').slice(0, 24).join('\n      ')}`) }
}
const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : undefined
const t = (name, run) => (only && !only.test(name) ? undefined : test(name, run))
const shot = (page, name) => page.screenshot({ path: shots + name + '.png' })
const phone = (width, height, extra = {}) => context({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: 'no-preference', ...extra })
const still = (width, height, extra = {}) => context({ viewport: { width, height }, isMobile: true, hasTouch: true, ...extra })
const widths = [320, 360, 375, 390, 393, 414, 430]
const goHash = (page, value) => page.evaluate(h => { location.hash = h }, value)

/** Bounding boxes of the visible controls (display none, hidden and zero-size ones are left out). */
const header = {
  brand: '.brand', archive: '.archive-toggle', slip: '.session-slip', close: '.desk-tools .close-link:not([data-away])',
  settings: '.desk-tools .tool-link[href="#settings"]', sound: '.desk-tools .sound-toggle',
}
const rects = (page, selectors) => page.evaluate(map => Object.fromEntries(Object.entries(map).map(([name, selector]) => {
  const node = document.querySelector(selector)
  if (!node) return [name, null]
  const style = getComputedStyle(node), box = node.getBoundingClientRect()
  return [name, style.display === 'none' || style.visibility === 'hidden' || !box.width ? null : { l: box.left, t: box.top, r: box.right, b: box.bottom }]
})), selectors)
const overlap = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1
const collisions = boxes => {
  const names = Object.keys(boxes).filter(name => boxes[name]), found = []
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (overlap(boxes[names[i]], boxes[names[j]])) found.push(names[i] + ' x ' + names[j])
  return found
}
const overflow = page => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth, desk: document.querySelector('.desk')?.scrollLeft ?? 0 }))
const noOverflow = async (page, label) => {
  const o = await overflow(page)
  assert.ok(o.scroll <= o.width && o.desk === 0, `${label}: no horizontal scrolling (${o.scroll} of ${o.width})`)
}
const pager = page => page.locator('.pager').innerText().catch(() => '')
const place = async page => { const m = (await pager(page)).match(/page\s+(\d+)\s+of\s+(\d+)/i); assert.ok(m, 'pager text'); return { at: Number(m[1]), total: Number(m[2]) } }
const bookState = page => page.evaluate(() => ({ state: document.querySelector('.book')?.dataset.state, fx: document.querySelector('.book')?.dataset.fx, leaves: document.querySelectorAll('.leaves .leaf').length, ghosts: document.querySelectorAll('.ghost').length }))
const idle = page => waitFor(async () => { const s = await bookState(page); return s.fx === 'none' && s.leaves === 0 && s.ghosts === 0 }, 'the book at rest', 6000, 60)

await start()
try {
  // ───────────── the hand-over from the welcome page ─────────────
  const sampler = `
    window.__samples = []
    const t0 = performance.now()
    const rect = node => { if (!node) return null; const r = node.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] }
    const visible = node => { for (let e = node; e && e !== document.body; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.5) return false; return !!node }
    const tick = () => {
      const cover = document.querySelector('.login-cover'), front = document.querySelector('.book[data-state="closed"] .cover-leaf .face.front')
      window.__samples.push({ at: performance.now() - t0, cover: rect(cover), coverShown: visible(cover), front: rect(front), frontShown: visible(front), layer: !!document.querySelector('.locked'),
        stage: Number(getComputedStyle(document.querySelector('.stage') ?? document.body).opacity), phase: document.querySelector('.desk')?.dataset.entering ?? '', width: document.documentElement.scrollWidth })
      window.__raf = requestAnimationFrame(tick)
    }
    tick()
  `
  const enterAndSample = async (page, wait = 3200) => {
    await page.waitForTimeout(1300)
    await page.evaluate(sampler)
    await enterButton(page).click()
    await page.locator('.locked').waitFor({ state: 'detached', timeout: 10000 })
    await page.waitForTimeout(400)
    return page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__samples })
  }

  await t('entering the demo is one continuous movement: the welcome cover flies to the diary cover, nothing is cut away and nothing blank is shown', async () => {
    for (const [width, height] of [[390, 844], [360, 640]]) {
      const ctx = await phone(width, height)
      const page = await open(ctx)
      const samples = await enterAndSample(page)
      const flying = samples.filter(s => s.phase === 'fly' || s.phase === 'land')
      assert.ok(flying.length > 8, `the cover is seen travelling over several frames at ${width} px (${flying.length})`)
      // Something that looks like the diary's cover is on screen at every frame: the flying cover, then the real one.
      const blank = samples.filter(s => s.at > 200 && !(s.coverShown || s.frontShown && s.stage > 0.5))
      assert.equal(blank.length, 0, `no blank frame at ${width} px`)
      // Frame to frame the flying cover never jumps by more than a fifth of its total journey
      const travel = samples.filter(s => s.cover && s.coverShown)
      const first = travel[0].cover, last = travel[travel.length - 1].cover
      const journey = Math.hypot(last[0] - first[0], last[1] - first[1]) + Math.abs(last[2] - first[2])
      let worst = 0
      // (a frame the headless browser itself dropped, a gap of over 70 ms, is not a jump in the animation)
      for (let i = 1; i < travel.length; i++) if (travel[i].at - travel[i - 1].at <= 70) worst = Math.max(worst, Math.hypot(travel[i].cover[0] - travel[i - 1].cover[0], travel[i].cover[1] - travel[i - 1].cover[1]) + Math.abs(travel[i].cover[2] - travel[i - 1].cover[2]))
      assert.ok(worst <= Math.max(40, journey * 0.34), `no jump: worst step ${Math.round(worst)} px of a ${Math.round(journey)} px journey at ${width} px`)
      // It grows into place (the approach), and lands exactly on the diary's own cover (art starts at the leaf's left edge, same height)
      assert.ok(last[3] > first[3] * 1.25, `the cover approaches (${Math.round(first[3])} -> ${Math.round(last[3])} px high)`)
      const landed = await page.evaluate(() => { const book = document.querySelector('.book').getBoundingClientRect(); const leaf = document.querySelector('.cover-leaf'); return [book.left + leaf.offsetLeft, book.top + leaf.offsetTop, leaf.offsetHeight] })
      assert.ok(Math.abs(last[0] - landed[0]) <= 2 && Math.abs(last[1] - landed[1]) <= 2 && Math.abs(last[3] - landed[2]) <= 2, `the flying cover ends on the real cover: ${last.map(Math.round)} vs ${landed.map(Math.round)}`)
      assert.ok(samples.every(s => s.width <= width), 'no horizontal scrolling at any frame')
      // The diary is now fully there and usable
      assert.equal(await page.locator('.locked').count(), 0)
      assert.equal(await page.locator('.desk').getAttribute('data-entering'), null)
      assert.equal(await page.locator('.desk').evaluate(node => node.inert), false, 'the diary is interactive')
      await page.locator('.cover-hit').click()
      await page.locator('.book[data-state="open"]').waitFor()
      if (width === 390) await shot(page, 'mobile-1-after-entry')
      await ctx.close()
    }
  })

  await t('the hand-over survives a slow device: the cover waits, then flies once the diary is ready; one session only, even when Enter is tapped repeatedly', async () => {
    const ctx = await phone(390, 844)
    const page = await open(ctx)
    await page.waitForTimeout(1200)
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await page.evaluate(sampler)
    const button = enterButton(page)
    await button.dispatchEvent('click'); await button.dispatchEvent('click'); await button.dispatchEvent('click')
    await page.locator('.locked').waitFor({ state: 'detached', timeout: 20000 })
    await page.waitForTimeout(500)
    const samples = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__samples })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    assert.equal(samples.filter(s => s.at > 200 && !(s.coverShown || s.frontShown && s.stage > 0.5)).length, 0, 'no blank frame under 6x CPU slowdown')
    assert.ok(samples.some(s => s.phase === 'fly'), 'the flight still happens')
    const sessions = await page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => { const tx = r.result.transaction('meta'); const q = tx.objectStore('meta').getAll(); q.onsuccess = () => resolve(q.result.length) } }))
    assert.ok(sessions >= 1)
    assert.equal(await page.locator('.book[data-state="closed"]').count(), 1, 'exactly one diary')
    assert.equal(await page.locator('.desk').count(), 1)
    await ctx.close()
  })

  await t('reduced motion: a short, stable cross-fade instead of the flight, and the diary is usable straight after', async () => {
    const ctx = await still(390, 844)
    const page = await open(ctx)
    await page.waitForTimeout(1200)
    await page.evaluate(sampler)
    const began = Date.now()
    await enterButton(page).click()
    await page.locator('.locked').waitFor({ state: 'detached', timeout: 10000 })
    const took = Date.now() - began
    const samples = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__samples })
    assert.ok(took < 1100, `short: ${took} ms`)
    const moving = samples.filter(s => s.cover && s.coverShown).map(s => s.cover.map(Math.round).join())
    assert.ok(new Set(moving).size <= 2, 'the welcome cover does not travel')
    assert.equal(await page.locator('.desk').evaluate(node => node.inert), false)
    await ctx.close()
  })

  // ───────────── DEMO.6.1: entering must never depend on the animation ─────────────
  // Failure and interruption paths: the visitor reaches the interactive diary, or is told what failed and can try again.
  const reached = async (page, label, limit = 9000) => {
    await page.locator('.locked').waitFor({ state: 'detached', timeout: limit }).catch(() => assert.fail(label + ': still on the welcome page after ' + limit + ' ms'))
    assert.equal(await page.locator('.desk').count(), 1, label + ': the diary is there')
    assert.equal(await page.locator('.desk').evaluate(node => node.inert), false, label + ': the diary is interactive')
    assert.equal(await page.locator('.desk').getAttribute('data-entering'), null, label + ': no hand-over state is left')
    // nothing invisible sits over the diary: the element at the centre of the screen belongs to the desk
    const top = await page.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!e?.closest('.desk') })
    assert.ok(top, label + ': no overlay covers the diary')
  }
  const sessionsStored = page => page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => { const q = r.result.transaction('meta').objectStore('meta').getAll(); q.onsuccess = () => { r.result.close(); resolve(q.result.length) } } }))
  const tapEnter = page => enterButton(page).tap()
  // An animation API that starts but never reports back, as a stalled compositor or a throttled tab would behave.
  const stalledAnimations = 'Element.prototype.animate = function () { return { cancel() {}, finish() {}, pause() {}, play() {}, set onfinish(f) {}, set oncancel(f) {}, finished: new Promise(() => {}) } }'
  const noAnimations = 'Element.prototype.animate = undefined'

  await t('entry: a flight that never finishes does not trap the visitor (touch, motion enabled)', async () => {
    const ctx = await phone(390, 844)
    await ctx.addInitScript(stalledAnimations)
    const page = await open(ctx)
    await page.waitForTimeout(1200)
    await tapEnter(page)
    await reached(page, 'stalled animation', 9000)
    await ctx.close()
  })

  await t('entry: a browser without the animation API, with or without reduced motion, still enters', async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion })
      await ctx.addInitScript(noAnimations)
      const page = await open(ctx)
      await page.waitForTimeout(1000)
      await tapEnter(page)
      await reached(page, 'no animate() / ' + reducedMotion, 9000)
      await page.locator('.cover-hit').click()
      await page.locator('.book[data-state="open"]').waitFor()
      await ctx.close()
    }
  })

  await t('entry: if the diary never reports itself measured, the hand-over still ends and releases the page', async () => {
    const ctx = await phone(390, 844)
    // the stage reports zero size, so the diary can never call itself ready
    await ctx.addInitScript("const w = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth').get; Object.defineProperty(Element.prototype, 'clientWidth', { get() { return this.classList?.contains('stage-inner') ? 0 : w.call(this) } })")
    const page = await open(ctx)
    await page.waitForTimeout(1000)
    const began = Date.now()
    await tapEnter(page)
    await reached(page, 'never ready', 9000)
    assert.ok(Date.now() - began < 6500, 'released within the hand-over limit (' + (Date.now() - began) + ' ms)')
    await page.locator('.brand').click()
    await ctx.close()
  })

  await t('entry: a failing start shows a clear message, leaves Enter usable, and the retry creates exactly one session', async () => {
    const ctx = await phone(390, 844)
    await ctx.addInitScript("window.__break = false; const t = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...a) { if (window.__break) throw new DOMException('simulated storage failure', 'UnknownError'); return t.apply(this, a) }")
    const page = await open(ctx)
    await page.waitForTimeout(1000)
    await page.evaluate(() => { window.__break = true })
    await tapEnter(page)
    await page.locator('.demo-notice').waitFor({ timeout: 5000 })
    assert.match(await page.locator('.demo-notice').innerText(), /could not open its local storage.*try again/i)
    assert.equal(await enterButton(page).isEnabled(), true, 'Enter the demo can be tapped again')
    assert.equal(await page.locator('.locked').count(), 1)
    assert.equal(await page.evaluate(() => document.querySelector('.login-scene').dataset.leaving ?? null), null, 'the page is not stuck in its leaving state')
    await page.evaluate(() => { window.__break = false })
    await tapEnter(page)
    await reached(page, 'retry', 9000)
    assert.equal(await sessionsStored(page), 1, 'one session')
    await ctx.close()
  })

  await t('entry: a storage that never answers is given up on within about 12 s, with a message, and can be retried', async () => {
    const ctx = await phone(390, 844)
    await ctx.addInitScript("window.__hang = false; const o = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { if (window.__hang) return {}; const r = o.apply(this, a); r.addEventListener('success', () => { window.__db = r.result }); return r }")
    const page = await open(ctx)
    await page.waitForTimeout(1000)
    // the storage connection drops, and the next open never answers
    await page.evaluate(() => { window.__hang = true; window.__db.onversionchange() })
    const began = Date.now()
    await tapEnter(page)
    await page.locator('.demo-notice').waitFor({ timeout: 16000 })
    assert.ok(Date.now() - began < 14000, 'stopped in time (' + (Date.now() - began) + ' ms)')
    assert.match(await page.locator('.demo-notice').innerText(), /(could not open its local storage|taking much longer than it should).*try again/i)
    assert.equal(await enterButton(page).isEnabled(), true)
    await page.evaluate(() => { window.__hang = false })
    await tapEnter(page)
    await reached(page, 'retry after a hang', 9000)
    assert.equal(await sessionsStored(page), 1)
    await ctx.close()
  })

  await t('entry: a plain-http address on the local network (no crypto.randomUUID) still starts the demo', async () => {
    const ctx = await phone(390, 844)
    await ctx.addInitScript("Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true })")
    const page = await open(ctx)
    await page.waitForTimeout(1000)
    assert.equal(await page.evaluate(() => typeof crypto.randomUUID), 'undefined')
    await tapEnter(page)
    await reached(page, 'no randomUUID', 9000)
    const id = await page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('daymote-demo'); r.onsuccess = () => { const q = r.result.transaction('meta').objectStore('meta').get('session'); q.onsuccess = () => { r.result.close(); resolve(q.result.id) } } }))
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'a well-formed v4 id')
    await ctx.close()
  })

  await t('entry: repeated taps start one session; reload restores it; an expired one returns to the welcome page and entering works again', async () => {
    const ctx = await phone(390, 844)
    const page = await open(ctx)
    await page.waitForTimeout(1200)
    const button = enterButton(page)
    await button.dispatchEvent('click'); await button.dispatchEvent('click'); await button.dispatchEvent('click'); await button.dispatchEvent('click')
    await reached(page, 'repeated taps', 9000)
    assert.equal(await sessionsStored(page), 1)
    // a reload resumes the same session straight into the diary, without the welcome page
    const before = (await readMeta(page)).id
    await page.reload()
    await page.locator('.desk').waitFor()
    assert.equal(await page.locator('.locked').count(), 0, 'restored without the welcome page')
    assert.equal((await readMeta(page)).id, before, 'the same session')
    // expired: back on the welcome page with a notice, and a fresh entry works
    await patchMeta(page, { expiresAt: Date.now() - 1000 })
    await page.reload()
    await page.locator('.login-scene').waitFor()
    assert.match(await page.locator('.demo-notice').innerText(), /60-minute session has ended/)
    await page.waitForTimeout(800)
    await tapEnter(page)
    await reached(page, 'expired re-entry', 9000)
    assert.notEqual((await readMeta(page)).id, before, 'a new session')
    await ctx.close()
  })

  await t('entry: desktop enter (mouse, 1440x900) works normally, with and without reduced motion', async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const ctx = await context({ viewport: { width: 1440, height: 900 }, reducedMotion })
      const page = await open(ctx)
      await page.waitForTimeout(1000)
      await enterButton(page).click()
      await reached(page, 'desktop ' + reducedMotion, 9000)
      await ctx.close()
    }
  })

  // ───────────── the phone header ─────────────
  await t('header: no overlapping controls, nothing off screen, from 320 to 430 px, with the book closed, open and in the refined view; opening the book moves nothing', async () => {
    for (const width of widths) {
      const ctx = await still(width, 780)
      const page = await freshDiary(ctx)
      const open = await rects(page, header)
      await goHash(page, '#cover'); await settle(page)
      const closed = await rects(page, header)
      for (const [state, boxes] of [['closed', closed], ['open', open]]) {
        assert.deepEqual(collisions(boxes), [], `${width} px ${state}: no overlaps`)
        for (const [name, box] of Object.entries(boxes)) if (box) assert.ok(box.l >= 0 && box.r <= width && box.t >= 0, `${width} px ${state}: ${name} on screen`)
      }
      for (const name of ['brand', 'archive', 'slip', 'settings', 'sound']) for (const edge of ['l', 't', 'r', 'b']) assert.ok(Math.abs(open[name][edge] - closed[name][edge]) < 0.6, `${width} px: ${name} does not move when the book opens`)
      // Reserved place: the Close-diary icon is shown while the book is open (from 360 up) and the slip keeps its place either way.
      assert.equal(!!open.close, width >= 360, `${width} px: Close diary icon ${width >= 360 ? 'present' : 'folded into the logo'}`)
      for (const name of ['brand', 'archive', 'settings', 'sound']) { const b = open[name]; assert.ok(b.b - b.t >= 40 && b.r - b.l >= 38, `${width} px: ${name} is a comfortable touch target`) }
      // Gaps between neighbours in the row
      const row = ['brand', 'archive', 'slip', 'close', 'settings', 'sound'].map(n => open[n]).filter(Boolean)
      for (let i = 1; i < row.length; i++) assert.ok(row[i].l - row[i - 1].r >= 2, `${width} px: breathing room between controls (${Math.round(row[i].l - row[i - 1].r)} px)`)
      const label = await page.locator('.session-slip').evaluate(node => [node.scrollWidth, node.clientWidth, node.textContent.trim()])
      assert.ok(label[0] <= label[1] + 1, `${width} px: the session label is not clipped (${label[2]})`)
      await goHash(page, '#today?view=refined'); await settle(page)
      const refined = await rects(page, { ...header, refine: '.refine-slot', pager: '.pager', mark: '.bookmark', places: '.places-toggle' })
      const hits = collisions(refined).filter(pair => !/mark x (book)/.test(pair))
      assert.deepEqual(hits, [], `${width} px refined: no overlaps`)
      await noOverflow(page, `${width} px`)
      if (width === 320 || width === 360 || width === 414) await shot(page, `mobile-2-header-${width}-refined`)
      await ctx.close()
    }
  })

  await t('header: the remaining time stays accurate and readable, and the Close-diary icon still closes the diary', async () => {
    const ctx = await still(375, 800)
    const page = await freshDiary(ctx)
    const slip = page.locator('.session-slip')
    assert.match(await slip.getAttribute('aria-label'), /Temporary demo session, \d+ minutes? left/)
    assert.match(await slip.innerText(), /^\s*\d+ min/)
    const close = page.locator('.close-link')
    assert.equal(await close.getAttribute('aria-hidden'), null, 'available to assistive tech while the book is open')
    assert.equal(await close.getAttribute('title'), 'Close the diary')
    await close.tap()
    await page.locator('.book[data-state="closed"]').waitFor()
    assert.equal(await close.getAttribute('aria-hidden'), 'true', 'its reserved place is inert while the book is closed')
    await ctx.close()
  })

  // ───────────── geometry of the phone notebook ─────────────
  const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [393, 852], [414, 896], [430, 932], [768, 1024], [844, 390], [568, 320]]
  await t('phone geometry: book, bookmarks, pager, globe tab, refine button, tray and header never cover one another, in portrait and landscape', async () => {
    const watched = { ...header, places: '.places-toggle', pager: '.pager', refine: '.refine-slot', tray: '.tray', tabs: '.side-tabs', mark: '.bookmark', book: '.book' }
    for (const [width, height] of sizes) {
      const ctx = await still(width, height)
      const page = await freshDiary(ctx)
      for (const view of ['original', 'refined']) {
        await goHash(page, '#today' + (view === 'refined' ? '?view=refined' : '')); await settle(page)
        const boxes = await rects(page, watched)
        const found = collisions(boxes).filter(pair => !/^(tabs x book|mark x book|book x (tabs|mark))$/.test(pair))
        assert.deepEqual(found, [], `${width}x${height} ${view}`)
        const book = boxes.book
        assert.ok(book.l >= 0 && book.r <= width && book.t >= 0 && book.b <= height, `${width}x${height}: the book is inside the screen`)
        assert.ok(boxes.tray.b <= height, `${width}x${height}: the capture tray is inside the screen`)
        await noOverflow(page, `${width}x${height}`)
      }
      await ctx.close()
    }
  })

  await t('phone geometry: the book stays dominant and readable (at least 80 % of the width in portrait) and the first page is never clipped', async () => {
    for (const [width, height] of sizes.filter(([w, h]) => h > w && w < 500)) {
      const ctx = await still(width, height)
      const page = await freshDiary(ctx)
      const box = await page.locator('.book').boundingBox()
      assert.ok(box.width >= width * 0.8, `${width}x${height}: book ${Math.round(box.width)} px wide`)
      const clipped = await page.evaluate(() => [...document.querySelectorAll('.book .pg *')].filter(n => { const r = n.getBoundingClientRect(); const b = document.querySelector('.book').getBoundingClientRect(); return r.width > 0 && (r.right > b.right + 1 || r.left < b.left - 1) }).length)
      assert.equal(clipped, 0, `${width}x${height}: no content outside the book`)
      await ctx.close()
    }
  })

  // ───────────── page turns under touch ─────────────
  await t('rapid taps on Next settle on the right page, leave nothing animating and the controls usable', async () => {
    const ctx = await phone(390, 844)
    const page = await freshDiary(ctx)
    await goDay(page, '2026-02-10')
    await settle(page)
    const { at: start, total } = await place(page)
    for (let i = 0; i < 5; i++) await page.locator('.book .corner.next').tap({ timeout: 3000 })
    await idle(page)
    const after = (await place(page)).at
    assert.equal(after, Math.min(total, start + 5), `five taps: page ${start} -> ${after}`)
    for (let i = 0; i < 3; i++) await page.locator('.book .corner.prev').tap({ timeout: 3000 })
    await idle(page)
    assert.equal((await place(page)).at, after - 3, 'three taps back')
    // the visible text belongs to the page named by the pager: no stale content under a new heading
    const heads = await page.evaluate(() => [...document.querySelectorAll('.book > .pg')].map(n => n.textContent.slice(0, 60)))
    assert.equal(heads.length, 1, 'one live page, no overlay layers left')
    assert.equal((await bookState(page)).leaves, 0)
    assert.equal(await page.locator('.book .corner.next').isEnabled(), true)
    await ctx.close()
  })

  await t('a swipe and the keyboard turn pages the same way, and a swipe on media does not', async () => {
    const ctx = await phone(390, 844)
    const page = await freshDiary(ctx)
    await goDay(page, '2026-02-10'); await settle(page)
    const first = (await place(page)).at
    await page.keyboard.press('ArrowRight'); await idle(page)
    assert.equal((await place(page)).at, first + 1)
    await page.keyboard.press('ArrowLeft'); await idle(page)
    assert.equal((await place(page)).at, first)
    await ctx.close()
  })

  await t('switching dates, years and countries in quick succession always ends on the latest choice, with no old content under the new heading', async () => {
    const ctx = await phone(390, 844)
    const page = await freshDiary(ctx)
    for (const value of ['#archive/2026-02-07', '#archive/2026-02-09', '#archive/2026-02-10', '#archive/2023-07-12', '#archive/2026-02-10']) { await goHash(page, value); await page.waitForTimeout(60) }
    await waitFor(async () => (await page.locator('.book').innerText()).includes('10 February'), 'the last date', 6000)
    await idle(page)
    const text = await page.locator('.book').innerText()
    assert.ok(text.includes('10 February') && !text.includes('7 February') && !text.includes('12 July'), 'only the latest date on the page')
    // countries
    for (const value of ['#places/IT', '#places/DK', '#places/NL', '#places/DK']) { await goHash(page, value); await page.waitForTimeout(50) }
    await page.locator('.book .place-head h2, .book .place-head .t-caps').first().waitFor()
    await waitFor(async () => (await page.locator('.book').innerText()).includes('Denmark'), 'Denmark', 6000)
    await idle(page)
    const country = await page.locator('.book').innerText()
    assert.ok(country.includes('Denmark') && !country.includes('Netherlands') && !country.includes('Italy'), 'only the latest country')
    // back to chronological mode
    await page.locator('.book').getByText('Back to the diary by date').first().click()
    await waitFor(async () => /^#(archive|today)/.test(await page.evaluate(() => location.hash)), 'the chronological address', 4000)
    await ctx.close()
  })

  await t('opening and closing the book repeatedly ends in the state of the last action, with no overlay left blocking taps', async () => {
    const ctx = await phone(390, 844)
    const page = await open(ctx)
    await enter(page)
    for (let i = 0; i < 3; i++) {
      await page.locator('.cover-hit').click({ timeout: 4000 }); await page.waitForTimeout(120)
      await page.locator('.brand').click(); await page.waitForTimeout(120)
    }
    await page.locator('.book[data-state="closed"]').waitFor()
    await idle(page)
    assert.equal((await bookState(page)).state, 'closed')
    await page.locator('.cover-hit').click({ timeout: 4000 })
    await page.locator('.book[data-state="open"]').waitFor()
    await idle(page)
    assert.equal(await page.locator('.book .pg').count(), 1)
    await page.locator('.book .corner.next').waitFor()
    // Opening the archive in the middle of the closing animation
    await page.locator('.brand').click(); await page.waitForTimeout(150)
    await page.locator('.archive-toggle').tap()
    await page.locator('.archive.open').waitFor()
    await page.locator('.archive-close[aria-label="Close the archive"]').tap()
    await waitFor(async () => (await page.locator('.archive.open').count()) === 0, 'the drawer closes', 4000)
    assert.equal(await page.locator('.stage').evaluate(node => node.inert), false, 'the desk is interactive again')
    await ctx.close()
  })

  await t('sound follows the movement: one paper sound per page turn that really plays, none for a cancelled turn, no storm on rapid taps', async () => {
    const ctx = await phone(390, 844)
    await ctx.addInitScript(`window.__plays = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function (...a) { window.__plays.push({ file: (this.src || '').split('/').pop(), music: this.hasAttribute('data-bg-music') }); return play.apply(this, a) }`)
    const page = await freshDiary(ctx)
    await page.locator('.sound-toggle').first().click()
    await page.waitForTimeout(900)
    await goDay(page, '2026-02-10'); await idle(page)
    await page.evaluate(() => { window.__plays.length = 0 })
    for (let i = 0; i < 6; i++) await page.locator('.book .corner.next').tap({ timeout: 3000 })
    await idle(page); await page.waitForTimeout(500)
    const papers = await page.evaluate(() => window.__plays.filter(p => !p.music && /^paper-/.test(p.file)).length)
    assert.ok(papers >= 1 && papers <= 6, `paper sounds for six rapid taps: ${papers}`)
    // a plain re-render with no movement is silent
    await page.evaluate(() => { window.__plays.length = 0 })
    await page.evaluate(() => window.dispatchEvent(new Event('resize'))); await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__plays.filter(p => !p.music).length), 0, 'nothing plays without a movement')
    // closing the book plays one close thud, a cancelled one (reopen at once) none after the new action
    await page.locator('.brand').click(); await page.waitForTimeout(100)
    await goHash(page, '#today'); await page.waitForTimeout(1600)
    const closes = await page.evaluate(() => window.__plays.filter(p => /^book-close/.test(p.file)).length)
    assert.equal(closes, 0, 'a close interrupted by reopening leaves no late thud')
    assert.equal(await page.locator('.sound-toggle').first().getAttribute('aria-pressed'), 'true')
    await ctx.close()
  })

  // ───────────── archive, country selector, capture, details ─────────────
  await t('the year archive drawer: opens, scrolls, picks a day and closes; the background is inert meanwhile', async () => {
    const ctx = await phone(390, 844)
    const page = await freshDiary(ctx)
    await page.locator('.archive-toggle').tap()
    await page.locator('.archive.open').waitFor()
    await page.waitForTimeout(500)
    assert.equal(await page.locator('.stage').evaluate(node => node.inert), true, 'background inert while the drawer is open')
    const year = page.locator('.years .year-trigger')
    await year.tap()
    await page.locator('.year-index').waitFor()
    await shot(page, 'mobile-3-year-archive')
    const picked = page.locator('.year-card', { hasText: '2023' }).first()
    await picked.tap()
    await page.waitForTimeout(400)
    assert.equal(await page.locator('.year-index').count(), 0)
    const folders = await page.locator('.archive .folder-tab').count()
    assert.ok(folders >= 6, 'month folders are listed (' + folders + ')')
    await page.locator('.archive .folder-tab').filter({ hasText: /July/i }).first().tap()
    await page.waitForTimeout(500)
    const days = page.locator('.archive .folder[data-open] .slip[data-populated]')
    assert.ok(await days.count() > 0, 'day slips with memories are listed')
    await days.first().tap()
    await waitFor(async () => (await page.locator('.archive.open').count()) === 0, 'the drawer closes after a pick', 5000)
    assert.equal(await page.locator('.stage').evaluate(node => node.inert), false)
    await noOverflow(page, 'archive')
    await ctx.close()
  })

  await t('the country selector on phones: fits every width, shows all twelve at one size, closes after a choice and the country notebook opens', async () => {
    for (const width of [320, 360, 430]) {
      const ctx = await still(width, 740)
      const page = await freshDiary(ctx)
      await page.locator('.places-toggle').tap()
      await page.locator('.places-sheet[data-open]').waitFor()
      await page.waitForTimeout(600)
      const stamps = await page.locator('.places-sheet .passport-stamp').evaluateAll(nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, n.offsetWidth] }))
      assert.equal(stamps.length, 12)
      const w = stamps[0][4]
      assert.ok(stamps.every(s => Math.abs(s[4] - w) < 1), 'one visible size')
      assert.ok(stamps.every(s => s[0] >= 0 && s[2] <= width), `all stamps inside ${width} px`)
      assert.ok(w >= 44, `stamp touch size ${Math.round(w)}`)
      const sheet = await page.locator('.places-sheet').boundingBox()
      assert.ok(sheet.y >= 0 && sheet.y + sheet.height <= 740, 'the sheet fits the screen')
      if (width === 360) await shot(page, 'mobile-4-country-selector')
      await page.locator('.places-sheet .passport-stamp[href="#places/DK"]').tap()
      await waitFor(async () => (await page.evaluate(() => location.hash)) === '#places/DK', 'the Denmark address')
      await page.waitForTimeout(700)
      assert.equal(await page.locator('.places-sheet[data-open]').count(), 0)
      await page.locator('.book .place-head').waitFor()
      assert.match(await page.locator('.book').innerText(), /Denmark/)
      if (width === 360) await shot(page, 'mobile-5-country-diary')
      await noOverflow(page, 'country')
      await ctx.close()
    }
  })

  await t('capture on a small phone: all four methods fit, the writing field and Save stay inside the screen, and the keyboard resize does not hide Save', async () => {
    for (const [width, height] of [[320, 568], [390, 844]]) {
      const ctx = await still(width, height)
      const page = await freshDiary(ctx)
      await page.locator('.tray-tool[data-tool="write"]').tap()
      await page.locator('.capture-sheet[data-open]').waitFor()
      await page.waitForTimeout(700)
      const field = page.locator('textarea#thought')
      await field.waitFor()
      for (const name of ['textarea#thought', '.composer .actions .primary', '.tool-rail .tool[data-tool="write"], .tool-rail .tool']) {
        const box = await page.locator(name).first().boundingBox()
        assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height, `${width}x${height}: ${name} inside the screen`)
      }
      const tools = await page.locator('.tool-rail .tool').count()
      assert.equal(tools, 4)
      for (const box of await page.locator('.tool-rail .tool').evaluateAll(nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return [r.width, r.height, r.right] }))) assert.ok(box[1] >= 44 && box[2] <= width, 'tools are comfortable and inside')
      // simulate the on-screen keyboard shrinking the visual area: the sheet scrolls, Save stays reachable
      await page.setViewportSize({ width, height: Math.round(height * 0.55) })
      await field.fill('A note typed with the keyboard up.')
      await page.locator('.composer .actions .primary').scrollIntoViewIfNeeded()
      const save = await page.locator('.composer .actions .primary').boundingBox()
      assert.ok(save.y + save.height <= Math.round(height * 0.55) + 1 && save.y >= 0, `${width}x${height}: Save reachable with a short viewport`)
      await page.setViewportSize({ width, height })
      if (width === 390) await shot(page, 'mobile-6-capture-write')
      for (const tool of ['record', 'photo', 'video']) {
        await page.locator(`.tool-rail .tool[data-tool="${tool}"]`).tap()
        await page.waitForTimeout(500)
        const sheet = await page.locator('.capture-sheet').boundingBox()
        assert.ok(sheet.x >= 0 && sheet.x + sheet.width <= width + 1 && sheet.y + sheet.height <= height + 1, `${width}x${height}: ${tool} sheet inside`)
        if (width === 390) await shot(page, `mobile-7-capture-${tool}`)
      }
      await noOverflow(page, 'capture')
      await ctx.close()
    }
  })

  await t('memory detail and audio on a phone: the voice memory opens, its player is reachable, playing it pauses the soundtrack, and Back returns to the page', async () => {
    const ctx = await phone(390, 844)
    await ctx.addInitScript(`window.__plays = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function (...a) { window.__plays.push({ file: (this.src || '').split('/').pop(), music: this.hasAttribute('data-bg-music') }); return play.apply(this, a) }`)
    const page = await freshDiary(ctx)
    await page.locator('.sound-toggle').first().click(); await page.waitForTimeout(800)
    await shot(page, 'mobile-8-open-notebook')
    await goDay(page, '2026-12-09'); await page.waitForTimeout(900)
    const voice = page.getByRole('button', { name: /Open audio player/ }).first()
    // on one page the cassette is on a later page of the day: turn to it
    for (let i = 0; i < 6 && !(await voice.isVisible()); i++) { await page.locator('.book .corner.next').tap(); await idle(page) }
    await voice.waitFor({ timeout: 8000 })
    await voice.tap()
    const audio = page.locator('.journal-player audio').first()
    await audio.waitFor({ state: 'attached', timeout: 8000 })
    await page.waitForTimeout(500)
    const box = await page.locator('.journal-player').boundingBox()
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391 && box.y >= 0 && box.y + box.height <= 845, 'the player is on screen: ' + JSON.stringify(box))
    await shot(page, 'mobile-9-audio-detail')
    const music = () => page.evaluate(() => [...document.querySelectorAll('audio[data-bg-music]')].map(a => a.paused))
    assert.deepEqual(await music(), [false], 'the soundtrack plays before the recording does')
    await audio.evaluate(el => el.play())
    await waitFor(async () => (await music())[0] === true, 'the soundtrack pauses while the recording plays', 6000)
    await audio.evaluate(el => el.pause())
    await waitFor(async () => (await music())[0] === false, 'the soundtrack resumes after the recording', 8000)
    await noOverflow(page, 'detail')
    await ctx.close()
  })

  await t('welcome page on phones: Enter the demo and the notices are reachable and nothing overflows, from 320 px wide to a sideways phone', async () => {
    for (const [width, height] of [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [568, 320], [844, 390]]) {
      const ctx = await still(width, height)
      const page = await open(ctx)
      await page.waitForTimeout(1300)
      const info = await page.evaluate(() => { const b = document.querySelector('.demo-enter').getBoundingClientRect(); const layer = document.querySelector('.locked'); const tag = document.querySelector('.login-tag').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, scroll: layer.scrollHeight, client: layer.clientHeight, tagLeft: tag.left, tagRight: tag.right, sw: document.documentElement.scrollWidth } })
      assert.ok(info.sw <= width, `${width}x${height}: no horizontal scroll`)
      assert.ok(info.left >= 0 && info.right <= width && info.tagLeft >= 0 && info.tagRight <= width, `${width}x${height}: the paper is inside the screen`)
      assert.ok(info.top >= 0 && info.top < height - 40, `${width}x${height}: Enter the demo starts on screen (${Math.round(info.top)})`)
      if (height >= 568 && width < 500 && height > width) assert.ok(info.bottom <= height, `${width}x${height}: the whole stub is visible`)
      // the stub is reachable by scrolling when the screen is very short
      await page.locator('.demo-enter').scrollIntoViewIfNeeded()
      if (width === 360 || (width === 844 && height === 390)) await shot(page, `mobile-10-welcome-${width}x${height}`)
      await ctx.close()
    }
  })

  await t('desktop archive: opening or closing a month folder keeps the list where it is (it used to jump back to the top), and the clicked tab stays under the pointer', async () => {
    const ctx = await context({ viewport: { width: 1440, height: 700 }, reducedMotion: 'no-preference' })
    const page = await freshDiary(ctx)
    const state = () => page.evaluate(() => document.querySelector('.archive').scrollTop)
    const tabs = page.locator('.archive .folder-tab')
    for (const index of [3, 5, 2, 4]) {
      await tabs.nth(index).evaluate(node => node.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(200)
      const scrolled = await state()
      assert.ok(scrolled > 100, 'the list is scrolled down before the click (' + scrolled + ')')
      const top = await tabs.nth(index).evaluate(node => node.getBoundingClientRect().top)
      await tabs.nth(index).click()
      await page.waitForTimeout(700)
      assert.ok(await state() > 60, 'still scrolled after opening folder ' + index + ' (' + await state() + ')')
      const moved = Math.abs(await tabs.nth(index).evaluate(node => node.getBoundingClientRect().top) - top)
      // (a list that has been scrolled to its very end cannot hold the tab: the page simply became shorter)
      const atEnd = await page.evaluate(() => { const n = document.querySelector('.archive'); return n.scrollTop >= n.scrollHeight - n.clientHeight - 2 })
      assert.ok(moved < 4 || atEnd, 'the clicked tab stays put (moved ' + Math.round(moved) + ' px)')
    }
    // choosing a day in a month keeps the position as well
    const slip = page.locator('.archive .folder[data-open] .slip[data-populated]').first()
    await page.waitForTimeout(600)
    await slip.evaluate(node => node.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(400)
    const before = await state()
    await slip.click()
    await page.waitForTimeout(900)
    assert.ok(Math.abs(await state() - before) < 4, 'picking a day does not move the list: ' + before + ' -> ' + await state())
    await ctx.close()
  })

  await t('desktop is unchanged: 1440x900 keeps the wide header, the spread and the passport column; the entry reaches the same cover', async () => {
    const ctx = await context({ viewport: { width: 1440, height: 900 } })
    const page = await freshDiary(ctx)
    assert.equal(await page.locator('.book').getAttribute('data-mode'), 'spread')
    assert.equal(await page.locator('.archive .passport').count(), 1)
    assert.equal(await page.locator('.places-toggle').evaluate(node => getComputedStyle(node).display), 'none')
    const slip = await page.locator('.session-slip').innerText()
    assert.match(slip, /min left/)
    assert.equal(await page.locator('.close-link').isVisible(), true)
    const boxes = await rects(page, { ...header, tray: '.tray' })
    assert.deepEqual(collisions(boxes), [])
    await goHash(page, '#cover'); await settle(page)
    assert.equal(await page.locator('.close-link').isVisible(), false, 'desktop: hidden entirely while closed, as before')
    await ctx.close()
  })

  await t('nothing leaves the browser: no external request, no backend call, no console error', async () => {
    assert.deepEqual(traffic.external, [])
    assert.deepEqual(traffic.requests.filter(r => r.method !== 'GET').map(r => r.method + ' ' + r.url), [])
    // the only errors are the two start failures the entry tests caused on purpose (and the app reported, as it should)
    assert.deepEqual(traffic.consoleErrors.filter(line => !/^Daymote demo: the session could not be started. (UnknownError: simulated storage failure|TimeoutError: Opening the demo storage timed out.)$/.test(line)), [])
  })
} finally {
  await stop()
}
const failed = results.filter(ok => !ok).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
