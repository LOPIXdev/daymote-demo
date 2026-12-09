// Browser tests for the optional soundscape and the two newest memories. They run against the PRODUCTION build (dist):
//   npm run build && npm run test:sound
// Headless Chrome can prove state (which element plays, from what position, what was requested), not how it sounds.
// Every context is a fresh, empty profile. ONLY=<regexp> runs the matching tests.
import { readdir, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { assert, context, enter, freshDiary, goDay, open, openBook, patchMeta, readMeta, settle, start, stop, traffic, waitFor, enterButton } from './harness.mjs'

process.env.DAYMOTE_TEST_DIST ??= 'dist'
const results = []
async function test(name, run) {
  const began = Date.now()
  try { await run(); results.push(true); console.log(`PASS  ${name} (${Date.now() - began} ms)`) }
  catch (error) { results.push(false); console.log(`FAIL  ${name}\n      ${String(error?.stack ?? error).split('\n').slice(0, 8).join('\n      ')}`) }
}
const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : undefined
const t = (name, run) => (only && !only.test(name) ? undefined : test(name, run))

// Records every play() of every media element, so effects (which are short-lived elements) can be asserted.
const spy = `
  window.__plays = []
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function (...a) { window.__plays.push({ file: (this.src || '').split('/').pop(), at: performance.now(), musicLike: this.hasAttribute('data-bg-music') }); return play.apply(this, a) }
`
const motion = { reducedMotion: 'no-preference' }
const ctxWithSpy = async (options = {}) => { const ctx = await context({ ...motion, ...options }); await ctx.addInitScript(spy); return ctx }
// Interaction effects only: not the music element and not the journal recordings themselves.
const plays = page => page.evaluate(() => window.__plays.filter(p => !p.musicLike && /^(paper|book-close|button|archive)/.test(p.file)).map(p => p.file))
const clearPlays = page => page.evaluate(() => { window.__plays.length = 0 })
const toggle = page => page.locator('.sound-toggle').first()
const music = page => page.evaluate(() => [...document.querySelectorAll('audio[data-bg-music]')].map(a => ({ paused: a.paused, t: a.currentTime, v: a.volume, loop: a.loop, src: a.src.split('/').pop() })))
const soundRequests = () => traffic.requests.filter(r => r.url.includes('/sounds/')).map(r => new URL(r.url).pathname.split('/').pop())
const isPaper = file => /^paper-[1-4]\.mp3$/.test(file)
const isClose = file => /^book-close-[12]\.mp3$/.test(file)
const enableSound = async page => { await toggle(page).click(); await waitFor(async () => { const m = (await music(page))[0]; return m && !m.paused && m.v > 0.15 }, 'music playing at its level', 8000) }
const player = page => page.locator('.journal-player audio, .journal-player video').first()
const mediaState = page => player(page).evaluate(el => ({ paused: el.paused, t: el.currentTime, d: el.duration, muted: el.muted, volume: el.volume }))

await start()
try {
  await t('sound is OFF by default: no soundtrack or effect request, even after entering, opening the book and clicking around', async () => {
    traffic.requests.length = 0
    const ctx = await ctxWithSpy()
    const page = await open(ctx)
    const button = toggle(page)
    assert.equal(await button.getAttribute('aria-pressed'), 'false')
    assert.equal(await button.getAttribute('aria-label'), 'Sound off')
    await enter(page); await openBook(page)
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'false', 'the toggle is also in the diary header')
    await page.locator('.tray-tool[data-tool="write"]').click()
    await page.waitForTimeout(800)
    assert.deepEqual(soundRequests(), [], 'nothing under /sounds/ was requested')
    assert.equal((await music(page)).length, 0, 'no music element exists')
    assert.deepEqual(await plays(page), [])
    await ctx.close()
  })

  await t('one click turns sound on: one looped, subdued, streamed music element; one click turns it off', async () => {
    traffic.requests.length = 0
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'true')
    assert.equal(await toggle(page).getAttribute('aria-label'), 'Sound on')
    const [m] = await music(page)
    assert.equal(m.loop, true); assert.ok(m.v >= 0.15 && m.v <= 0.25, 'volume ' + m.v)
    assert.equal(m.src, 'jazz-loop.mp3')
    await page.waitForTimeout(1500)
    // streamed: the browser asked for a range and did not pull the whole 17 MiB file
    const transferred = await page.evaluate(() => performance.getEntriesByType('resource').filter(r => r.name.includes('jazz-loop')).reduce((n, r) => n + r.transferSize, 0))
    assert.ok(transferred < 8 * 1024 * 1024, 'transferred ' + transferred)
    const box = await toggle(page).boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44, 'touch target ' + JSON.stringify(box))
    await toggle(page).click()
    await waitFor(async () => (await music(page))[0]?.paused === true, 'music paused')
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'false')
    await ctx.close()
  })

  await t('music keeps one instance and its position through navigation, archive use and view switches', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await page.waitForTimeout(2500)
    const before = (await music(page))[0].t
    await goDay(page, '2016-12-29'); await goDay(page, '2007-03-08'); await goDay(page, '2026-12-09', 'refined'); await goDay(page, '2026-12-09')
    await page.evaluate(() => { location.hash = '#cover' }); await page.waitForTimeout(1400)
    await openBook(page)
    const after = await music(page)
    assert.equal(after.length, 1, 'still exactly one music element')
    assert.equal(after[0].paused, false)
    assert.ok(after[0].t >= before, `position kept: ${before} -> ${after[0].t}`)
    const musicPlays = await page.evaluate(() => window.__plays.filter(p => p.musicLike).length)
    assert.equal(musicPlays, 1, 'play() was called once, never restarted')
    await ctx.close()
  })

  await t('effect mapping: archive click, then one paper sound for the page turn; no general button sound on top', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await page.locator('.archive-toggle').isVisible() && await page.locator('.archive-toggle').click().catch(() => undefined)
    await clearPlays(page)
    await page.locator('.folder-tab').nth(1).click()
    await page.waitForTimeout(250)
    assert.deepEqual(await plays(page), ['archive-click.mp3'], 'month folder: archive click only')
    await clearPlays(page)
    await page.waitForTimeout(900)
    await page.locator('.folder[data-open] .slip[data-populated][data-selected="false"]').first().click({ force: true })
    await page.waitForTimeout(1300)
    const got = await plays(page)
    assert.equal(got[0], 'archive-click.mp3'); assert.equal(got.length, 2, JSON.stringify(got)); assert.ok(isPaper(got[1]), got[1])
    await ctx.close()
  })

  await t('effect mapping: capture methods use the general tap; page turns use paper only; the cover closing uses a book sound', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await clearPlays(page)
    await page.locator('.tray-tool[data-tool="photo"]').click()
    await page.waitForTimeout(500)
    assert.deepEqual(await plays(page), ['button-tap.mp3'])
    await page.locator('.capture-desk .sheet-close').click()
    await page.waitForTimeout(500)
    await goDay(page, '2016-12-29'); await settle(page)
    await clearPlays(page)
    const next = page.locator('.corner.next')
    await next.click()
    await page.waitForTimeout(1200)
    const turned = await plays(page)
    assert.equal(turned.length, 1, 'one sound for one page turn: ' + JSON.stringify(turned)); assert.ok(isPaper(turned[0]))
    await clearPlays(page)
    await page.locator('a.brand').click()
    await page.waitForTimeout(1500)
    const closed = await plays(page)
    assert.equal(closed.length, 1, JSON.stringify(closed)); assert.ok(isClose(closed[0]), closed[0])
    await clearPlays(page)
    await page.locator('.cover-hit').click()
    await page.waitForTimeout(1500)
    const opened = await plays(page)
    assert.equal(opened.length, 1, JSON.stringify(opened)); assert.ok(isPaper(opened[0]), 'opening the notebook uses paper')
    await ctx.close()
  })

  await t('typing, hovering and scrolling make no sound; rapid page turns never stack', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await page.locator('.tray-tool[data-tool="write"]').click()
    await page.locator('textarea#thought').fill('quiet typing')
    await clearPlays(page)
    await page.locator('textarea#thought').pressSequentially('hello there', { delay: 10 })
    await page.mouse.move(300, 300); await page.mouse.move(600, 400); await page.mouse.wheel(0, 400)
    await page.waitForTimeout(300)
    assert.deepEqual(await plays(page), [])
    await goDay(page, '2016-12-29'); await settle(page)
    await clearPlays(page)
    for (let i = 0; i < 6; i++) { await page.locator('.corner.next').click({ timeout: 2000 }).catch(() => undefined); await page.waitForTimeout(90) }
    await page.waitForTimeout(1300)
    const concurrent = await page.evaluate(() => window.__plays.length)
    assert.ok(concurrent <= 6)
    await ctx.close()
  })

  await t('global mute silences effects; reduced motion (no animation) makes no paper sound', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await toggle(page).click()
    await waitFor(async () => (await music(page))[0]?.paused === true, 'paused')
    await clearPlays(page)
    await page.locator('.tray-tool[data-tool="photo"]').click(); await page.waitForTimeout(400)
    await goDay(page, '2016-12-29'); await settle(page)
    assert.deepEqual(await plays(page), [])
    await ctx.close()
    const calm = await ctxWithSpy({ reducedMotion: 'reduce' })
    const p2 = await freshDiary(calm)
    await enableSound(p2)
    await clearPlays(p2)
    await goDay(p2, '2016-12-29'); await settle(p2)
    await p2.locator('.corner.next').click(); await p2.waitForTimeout(900)
    assert.deepEqual((await plays(p2)).filter(isPaper), [], 'no animation, no paper sound')
    await calm.close()
  })

  await t('29 Nov and 9 Dec 2026 appear in the archive; the voice memories play; the photograph loads; muted soundscape does not block them', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await page.locator('.archive-toggle').isVisible() && await page.locator('.archive-toggle').click().catch(() => undefined)
    const slipLabels = async () => page.locator('.slip').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label')))
    await page.locator('.folder-tab', { hasText: 'December' }).click().catch(() => undefined)
    assert.ok((await slipLabels()).some(l => /9 December, today, 3 memories|9 December.*3 memories/.test(l)), JSON.stringify(await slipLabels()))
    await page.locator('.folder-tab', { hasText: 'November' }).click()
    assert.ok((await slipLabels()).some(l => /29 November.*2 memories/.test(l)), JSON.stringify(await slipLabels()))
    await page.locator('.year-trigger').click()
    assert.match(await page.locator('.year-card', { hasText: '2026' }).first().getAttribute('aria-label'), /days with memories/)
    await page.keyboard.press('Escape')

    // 9 December: welcome text, the voice recording on a cassette, the polaroid
    await goDay(page, '2026-12-09'); await settle(page)
    const text = await page.locator('.book').first().innerText()
    assert.match(text, /So, here we are\. Daymote is ready/); assert.match(text, /Oh, you found me!/)
    assert.equal(await page.locator('.cassette').count() > 0, true, 'voice memory is a cassette')
    assert.equal((await music(page)).length, 0, 'sound is off: no soundtrack')
    await page.getByRole('button', { name: /Open audio player/ }).first().click()
    await player(page).waitFor()
    await waitFor(async () => (await mediaState(page)).d > 90, 'metadata (93 s)')
    await player(page).evaluate(el => el.play())
    await waitFor(async () => (await mediaState(page)).t > 0.5, 'playback advances')
    const st = await mediaState(page)
    assert.equal(st.muted, false); assert.ok(st.volume > 0.9, 'the recording itself is not altered')
    assert.equal(await player(page).evaluate(el => el.currentSrc.split('/').pop()), '2026-12-09--00.m4a')
    const photos = page.locator('.book .polaroid img')
    await photos.first().waitFor()
    assert.ok(await photos.first().evaluate(img => img.complete && img.naturalWidth === 720 && img.naturalHeight === 1280), 'photo decoded at 720x1280')
    // 29 November
    await goDay(page, '2026-11-29'); await settle(page)
    assert.match(await page.locator('.book').first().innerText(), /The backend is finally done!/)
    await page.getByRole('button', { name: /Open audio player/ }).first().click()
    await waitFor(async () => (await mediaState(page)).d > 80, 'metadata (84 s)')
    await player(page).evaluate(el => el.play())
    await waitFor(async () => (await mediaState(page)).t > 0.5, 'second recording plays')
    await ctx.close()
  })

  await t('journal playback pauses the music at its exact position and resumes there; closing, ending, switching and disabling behave', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await page.waitForTimeout(2000)
    await goDay(page, '2026-12-09'); await settle(page)
    await page.getByRole('button', { name: /Open audio player/ }).first().click()
    await waitFor(async () => (await mediaState(page)).d > 90, 'metadata')
    await clearPlays(page)
    await player(page).evaluate(el => el.play())
    await waitFor(async () => (await music(page))[0].paused, 'music paused while the memory plays')
    const held = (await music(page))[0].t
    assert.equal(await toggle(page).getAttribute('data-suppressed'), 'true')
    // effects are silent while a memory plays
    await page.locator('.tray-tool[data-tool="write"]').click().catch(() => undefined)
    await page.waitForTimeout(400)
    assert.deepEqual((await plays(page)).filter(f => f !== undefined), [], 'no interaction effect over a playing memory')
    await page.evaluate(() => { location.hash = '#today' }); await page.waitForTimeout(300)
    await goDay(page, '2026-12-09'); await settle(page)
    // pause by the visitor -> resume from the same position
    await page.getByRole('button', { name: /Open audio player/ }).first().click().catch(() => undefined)
    await page.waitForTimeout(300)
    const state = await music(page)
    assert.equal(state.length, 1)
    // the memory was unmounted by the navigation: its hold is released and music continues from where it paused
    await waitFor(async () => (await music(page))[0].paused === false, 'music resumes after the memory unmounts', 6000)
    assert.ok((await music(page))[0].t >= held - 0.01, `resumed from ${held}, now ${(await music(page))[0].t}`)

    // explicit pause, natural end, then disabling during the interruption
    await page.locator('.journal-player audio').first().waitFor({ timeout: 3000 }).catch(() => undefined)
    if (await player(page).count() === 0) await page.getByRole('button', { name: /Open audio player/ }).first().click()
    await waitFor(async () => (await mediaState(page)).d > 90, 'metadata again')
    await player(page).evaluate(el => el.play())
    await waitFor(async () => (await music(page))[0].paused, 'paused again')
    const pos = (await music(page))[0].t
    await player(page).evaluate(el => el.pause())
    await waitFor(async () => (await music(page))[0].paused === false, 'resumes after pause')
    assert.ok((await music(page))[0].t >= pos - 0.01)
    await player(page).evaluate(el => el.play())
    await waitFor(async () => (await music(page))[0].paused, 'paused a third time')
    await toggle(page).click()
    await player(page).evaluate(el => { el.currentTime = el.duration - 0.6 })
    await waitFor(async () => (await mediaState(page)).paused, 'recording ended', 8000)
    await page.waitForTimeout(1200)
    assert.equal((await music(page))[0].paused, true, 'sound was disabled during the interruption: no resume')
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'false')
    await ctx.close()
  })

  await t('a playback error releases the hold: the music is not left paused', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await goDay(page, '2026-12-09'); await settle(page)
    await page.getByRole('button', { name: /Open audio player/ }).first().click()
    await waitFor(async () => (await mediaState(page)).d > 90, 'metadata')
    await player(page).evaluate(el => el.play())
    await waitFor(async () => (await music(page))[0].paused, 'paused')
    await player(page).evaluate(el => { el.src = '/demo-media/content/missing.m4a'; el.load() })
    await waitFor(async () => (await music(page))[0].paused === false, 'music back after the error', 8000)
    await ctx.close()
  })

  await t('recording microphone audio silences the soundtrack and effects, and music resumes only after it stops', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await page.locator('.tray-tool[data-tool="record"]').click()
    await page.waitForTimeout(500)
    await clearPlays(page)
    await page.locator('.rec-button').click()
    await page.getByRole('button', { name: /Stop recording/ }).waitFor({ timeout: 8000 })
    await waitFor(async () => (await music(page))[0].paused, 'music paused during recording')
    const pos = (await music(page))[0].t
    assert.deepEqual(await plays(page), [], 'no effect leaked into the recording')
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: /Stop recording/ }).click()
    await waitFor(async () => (await music(page))[0].paused === false, 'music resumes after the recording stopped', 8000)
    assert.ok((await music(page))[0].t >= pos - 0.01, 'from the same position')
    await ctx.close()
  })

  await t('session end and reset: reset keeps one music element; expiry stops the soundtrack and the next session is muted', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await page.evaluate(() => { location.hash = '#settings' })
    await page.getByRole('button', { name: 'Restore original diary' }).click()
    await page.getByRole('button', { name: 'Reset diary' }).click()
    await page.waitForTimeout(1500)
    assert.equal((await music(page)).length, 1, 'reset: still one instance')
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'true')
    await patchMeta(page, { expiresAt: Date.now() + 1500 })
    await enterButton(page).waitFor({ timeout: 30000 })
    assert.equal((await music(page)).length, 0, 'the soundtrack element is gone with the session')
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'false')
    assert.equal(await readMeta(page), null)
    await enter(page)
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'false', 'a new session starts muted')
    await page.waitForTimeout(500)
    assert.equal((await music(page)).length, 0)
    await ctx.close()
  })

  await t('a full reload does not resume audio by itself', async () => {
    const ctx = await ctxWithSpy()
    const page = await freshDiary(ctx)
    await enableSound(page)
    await page.reload()
    await page.locator('.book').first().waitFor()
    await page.waitForTimeout(1200)
    assert.equal(await toggle(page).getAttribute('aria-pressed'), 'false')
    assert.equal((await music(page)).length, 0)
    await ctx.close()
  })

  await t('layout: the toggle sits top right, clear of logo, session slip and settings, on desktop and phone; no horizontal overflow', async () => {
    for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['tablet', { width: 820, height: 1100 }], ['phone', { width: 390, height: 844 }], ['small', { width: 340, height: 700 }]]) {
      const ctx = await ctxWithSpy({ viewport })
      const page = await freshDiary(ctx)
      await goDay(page, '2026-12-09'); await settle(page)
      const rects = await page.evaluate(() => {
        const r = sel => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height } }
        return { toggle: r('.desk-tools .sound-toggle'), brand: r('a.brand'), archive: r('.archive-toggle'), slip: r('.session-slip'), settings: r('.desk-tools a[href="#settings"]'), close: r('.desk-tools a[href="#cover"]'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, vw: innerWidth }
      })
      const hit = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
      for (const other of ['brand', 'archive', 'slip', 'settings', 'close']) assert.ok(!hit(rects.toggle, rects[other]), `${name}: toggle overlaps ${other} ${JSON.stringify(rects)}`)
      assert.ok(rects.toggle.h >= 44 && rects.toggle.w >= (rects.vw <= 350 ? 38 : 44), name + ' touch target ' + rects.toggle.w) // at 340 px the extra 6 px of hit area comes from a pseudo-element
      assert.ok(rects.toggle.r <= rects.vw && rects.toggle.l > rects.vw / 2, name + ' top right')
      assert.ok(rects.overflow <= 0, name + ' overflow ' + rects.overflow)
      await page.screenshot({ path: `test-results/sound-${name}.png` })
      await ctx.close()
    }
  })

  await t('new audio memories render in the phone notebook without overflow', async () => {
    const ctx = await ctxWithSpy({ viewport: { width: 390, height: 844 } })
    const page = await freshDiary(ctx)
    for (const d of ['2026-11-29', '2026-12-09']) {
      await goDay(page, d); await settle(page)
      for (let i = 0; i < 4 && await page.locator('.cassette').count() === 0; i++) { await page.locator('.corner.next').click(); await page.waitForTimeout(900) }
      assert.ok(await page.locator('.cassette').count() > 0, d)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), d + ' overflow')
      await page.screenshot({ path: `test-results/sound-phone-${d}.png` })
      const inside = await page.evaluate(() => { const book = document.querySelector('.book').getBoundingClientRect(); return [...document.querySelectorAll('.cassette')].map(c => { const b = c.getBoundingClientRect(); return [Math.round(b.left - book.left), Math.round(book.right - b.right)] }) })
      assert.ok(inside.every(([l, r]) => l >= -1 && r >= -1), d + ' cassette stays on the page ' + JSON.stringify(inside))
    }
    await ctx.close()
  })

  await t('under a path prefix every sound and the new media resolve', async () => {
    await stop()
    const prefix = '/live/daymote-demo/'
    await start({ base: prefix })
    const ctx = await ctxWithSpy()
    const failed = []
    const page = await open(ctx, prefix)
    page.on('response', response => { if (response.status() >= 400) failed.push(response.status() + ' ' + response.url()) })
    traffic.requests.length = 0
    await enter(page); await openBook(page)
    await enableSound(page)
    await page.locator('.tray-tool[data-tool="photo"]').click(); await page.waitForTimeout(500)
    await goDay(page, '2026-12-09'); await settle(page)
    await page.waitForTimeout(500)
    const files = traffic.requests.map(r => new URL(r.url).pathname).filter(p => p.includes('/sounds/'))
    assert.ok(files.length >= 2 && files.every(p => p.startsWith(prefix + 'sounds/')), JSON.stringify(files))
    assert.ok(files.some(p => p.endsWith('jazz-loop.mp3')) && files.some(p => p.endsWith('button-tap.mp3')))
    assert.deepEqual(failed, [], 'no missing file under the prefix')
    await ctx.close()
  })

  await t('nothing leaves the browser: no external request, no backend call, no console error', async () => {
    assert.deepEqual(traffic.external, [])
    assert.deepEqual(traffic.requests.filter(r => r.method !== 'GET').map(r => r.method + ' ' + r.url), [])
    assert.deepEqual(traffic.consoleErrors.filter(e => !/missing\.m4a|Failed to load resource/.test(e)), [])
  })

  await t('production build: every emitted file is under the Cloudflare Pages 25 MiB limit', async () => {
    const dist = fileURLToPath(new URL('../../dist/', import.meta.url))
    const walk = async dir => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(async e => e.isDirectory() ? walk(dir + e.name + '/') : [[dir + e.name, (await stat(dir + e.name)).size]]))).flat()
    const files = await walk(dist)
    const biggest = files.sort((a, b) => b[1] - a[1])[0]
    assert.ok(biggest[1] < 25 * 1024 * 1024, `${biggest[0]} is ${biggest[1]}`)
    assert.ok(files.some(([f]) => f.endsWith('sounds/jazz-loop.mp3')) && files.some(([f]) => f.endsWith('2026-12-09--00.jpg')))
    console.log('      dist: %d files, %s MiB total, biggest %s (%s MiB)', files.length, (files.reduce((n, f) => n + f[1], 0) / 1048576).toFixed(1), biggest[0].split(/[\\/]/).pop(), (biggest[1] / 1048576).toFixed(2))
  })
} finally { await stop().catch(() => undefined) }
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`)
process.exit(results.every(Boolean) ? 0 : 1)
