// End-to-end check of the folder-based content import (tools/import-content.mjs). It never touches the owner's media or the
// repository's seed: it builds a throwaway folder from this project's own generated sample media and placeholder sentences,
// imports it into a THROWAWAY COPY of the project, builds and tests that copy, and deletes it afterwards.
//   node tests/browser/content.mjs
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assert, context, day, enter, enterButton, goDay, hasText, media, open, openBook, origin, readMeta, readStore, shots, start, stop, traffic, waitFor, waitText } from './harness.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const work = await mkdtemp(join(tmpdir(), 'daymote-content-e2e-'))
const source = join(work, 'content'), project = join(work, 'project'), dist = join(project, 'dist')
const run = (args, label, cwd = root) => {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(label + ' failed:\n' + result.stdout + result.stderr)
  return result.stdout
}
const shot = (page, name) => page.screenshot({ path: shots + name + '.png' })
const goHash = (page, hash) => page.evaluate(h => { location.hash = h }, hash)
const istanbul = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' })

const long = Array.from({ length: 14 }, (_, i) => `Placeholder sentence ${i + 1}, written for the import test and not part of any diary.`).join(' ')
const layout = {
  'today/01-morning.txt': 'Placeholder: a short handwritten-style line.',
  'today/02-window.webp': 'photo-window.webp', 'today/02-window.note.txt': 'Placeholder caption for a portrait photo.',
  'today/03-thoughts.txt': long, 'today/03-thoughts.proposal.txt': 'TIDIED PLACEHOLDER. ' + long,
  'yesterday/01-walk.webp': 'photo-river.webp', 'yesterday/01-walk.note.txt': 'Placeholder caption for a landscape photo.',
  'yesterday/02-tune.mp3': 'melody.mp3', 'yesterday/02-tune.note.txt': 'Placeholder note on a tune.',
  'yesterday/03-tidy.txt': 'Placeholder original wording.', 'yesterday/03-tidy.refined.txt': 'Placeholder refined wording.',
  '3-days-ago/01-clip.mp4': 'clip-dusk.mp4', '3-days-ago/01-clip.note.txt': 'Placeholder caption for a clip.',
  '3-days-ago/02-after.txt': 'Placeholder: later that day.',
  '7-days-ago/01-sketch.webp': 'photo-sketch.webp',
  'previous-month/01-sunset.webp': 'photo-sunset.webp', 'previous-month/02-words.txt': long,
}
for (const [path, value] of Object.entries(layout)) {
  await mkdir(join(source, path, '..'), { recursive: true })
  if (/\.(webp|mp3|mp4)$/.test(value)) await cp(media(value), join(source, path))
  else await writeFile(join(source, path), value)
}

const results = []
const t = async (name, fn) => { try { await fn(); results.push(true); console.log('PASS  ' + name) } catch (error) { results.push(false); console.log('FAIL  ' + name + '\n      ' + String(error?.stack ?? error).split('\n').slice(0, 6).join('\n      ')) } }

try {
  // A throwaway copy of the project (sources, config and public files without the archive; dependencies by junction).
  await mkdir(project, { recursive: true })
  for (const name of ['src', 'index.html', 'tsconfig.json', 'vite.config.ts', 'package.json']) await cp(join(root, name), join(project, name), { recursive: true })
  await cp(join(root, 'public'), join(project, 'public'), { recursive: true, filter: path => !/demo-media[\/]content/.test(path) })
  await symlink(join(root, 'node_modules'), join(project, 'node_modules'), 'junction')
  const target = ['--manifest', join(project, 'src/demo/sampleContent.json'), '--media-dir', join(project, 'public/demo-media/content')]
  const dry = run(['--experimental-strip-types', 'tools/import-content.mjs', '--source', source, '--dry-run', ...target], 'dry run')
  assert.match(dry, /Dry run: nothing was written/)
  run(['--experimental-strip-types', 'tools/import-content.mjs', '--source', source, ...target], 'import')
  run([join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], 'build', project)
  process.env.DAYMOTE_TEST_DIST = dist
  await start()

  await t('imported sample content: dates, order, media, captions and archive indicators', async () => {
    const ctx = await context({ reducedMotion: 'no-preference' })
    const page = await open(ctx)
    await enterButton(page).click()
    await page.locator('.book[data-state="closed"]').waitFor()
    await page.waitForTimeout(900)
    await openBook(page)
    const meta = await readMeta(page)
    const rows = await readStore(page, 'memories')
    assert.equal(rows.length, 11)
    assert.ok(rows.every(r => !r.visitor))
    const days = {}
    for (const r of rows) (days[istanbul.format(new Date(r.record.captured_at))] ??= []).push(r.record)
    for (const list of Object.values(days)) list.sort((a, b) => a.captured_at.localeCompare(b.captured_at))
    const anchor = meta.anchorDay
    assert.deepEqual(Object.keys(days).sort().reverse().slice(0, 4), [anchor, day(1, anchor), day(3, anchor), day(7, anchor)])
    assert.equal(Object.keys(days).length, 5)
    assert.equal(days[anchor].length, 3); assert.equal(days[day(1, anchor)].length, 3)
    assert.deepEqual(days[day(1, anchor)].map(r => r.capture_method), ['media_import', 'audio_recording', 'text'])
    // the folder name is the order: the file numbers decide the sequence on a day
    assert.deepEqual(days[anchor].map(r => r.original_text?.slice(0, 11) ?? r.assets[0].kind), ['Placeholder', 'image', 'Placeholder'])
    await goHash(page, '#today')
    await waitText(page, 'a short handwritten-style line')
    await waitText(page, 'Placeholder caption for a portrait photo.')
    await page.waitForTimeout(1200)
    await shot(page, '30-imported-today-desktop')
    // archive indicators reflect the imported dates
    const slipFor = n => page.locator('.archive .slip').filter({ has: page.locator('.dn', { hasText: new RegExp('^' + n + '$') }) }).first()
    await waitFor(async () => (await slipFor(Number(anchor.slice(8))).count()) > 0, "today's slip")
    assert.match(await slipFor(Number(anchor.slice(8))).getAttribute('aria-label'), /, 3 memories$/)
    // images decode, both orientations
    const sizes = []
    for (const d of [anchor, day(1, anchor), day(7, anchor)]) {
      await goDay(page, d); await page.waitForTimeout(700)
      for (const img of await page.locator('.book .journal-asset img').all()) { if (await img.isVisible()) { await img.evaluate(i => i.decode()); sizes.push(await img.evaluate(i => [i.naturalWidth, i.naturalHeight])) } }
    }
    assert.ok(sizes.length >= 3 && sizes.every(([w, h]) => w > 0 && h > 0) && sizes.some(([w, h]) => h > w) && sizes.some(([w, h]) => w > h), JSON.stringify(sizes))
    await goDay(page, day(1, anchor)); await page.waitForTimeout(900)
    await shot(page, '31-imported-yesterday-landscape-audio')
    // the number-ordered audio plays for real, from the bundled content folder
    await page.getByRole('button', { name: 'Open audio player' }).click()
    const audio = page.locator('audio').first()
    await waitFor(() => audio.evaluate(a => a.readyState >= 1), 'audio metadata')
    await audio.evaluate(a => a.play())
    await waitFor(() => audio.evaluate(a => a.currentTime > 0.4), 'audio to advance')
    const src = await audio.evaluate(a => a.currentSrc)
    assert.ok(src.startsWith(origin + '/demo-media/content/yesterday--002-tune'), src)
    await audio.evaluate(a => a.pause())
    // video
    await goDay(page, day(3, anchor)); await waitText(page, 'Placeholder caption for a clip.')
    await page.getByRole('button', { name: 'Open video player' }).click()
    const video = page.locator('video').first()
    await waitFor(() => video.evaluate(v => v.readyState >= 1), 'video metadata')
    await video.evaluate(v => v.play())
    await waitFor(() => video.evaluate(v => v.currentTime > 0.4), 'video to advance')
    assert.ok((await video.evaluate(v => v.currentSrc)).startsWith(origin + '/demo-media/content/3-days-ago--001-clip'))
    await page.waitForTimeout(400)
    await shot(page, '32-imported-video')
    await video.evaluate(v => v.pause())
    // refined view and the simulated proposal
    await goDay(page, day(1, anchor), 'refined'); await waitText(page, 'Placeholder refined wording.')
    await shot(page, '33-imported-refined')
    const long1 = days[anchor].find(r => r.original_text?.startsWith('Placeholder sentence')).id
    await goHash(page, `#entry/${long1}?view=refined`)
    const sheet = page.locator('.loose-sheet[data-kind="entry"]')
    await sheet.getByRole('button', { name: /Suggest edits with AI/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Send text for a proposal' }).waitFor()
    // The disclosure reads "Checking…" until the simulated AI status resolves, so wait for the final text before asserting it.
    await waitFor(async () => /written in advance for one of the sample entries/.test(await dialog.innerText()), 'the simulated-AI disclosure')
    assert.match(await dialog.innerText(), /written in advance for one of the sample entries/)
    await dialog.getByRole('button', { name: 'Send text for a proposal' }).click()
    await dialog.getByText('A proposal is ready to review.').waitFor()
    assert.match(await dialog.locator('.compare').innerText(), /TIDIED PLACEHOLDER/)
    await page.waitForTimeout(800)
    await shot(page, '34-imported-simulated-proposal')
    await dialog.getByRole('button', { name: 'Keep current text' }).click()
    await page.keyboard.press('Escape')
    // a sample entry that has no curated proposal says so honestly
    const other = rows.find(r => r.record.original_text === 'Placeholder: later that day.').id
    await goHash(page, `#entry/${other}?view=refined`)
    await sheet.getByRole('button', { name: /Suggest edits with AI/ }).click()
    assert.match(await page.getByRole('dialog').innerText(), /no curated suggestion for this text/)
    await ctx.close()
  })

  await t('imported content: immutable original, reset keeps the lifetime, visitor changes never touch it', async () => {
    const ctx = await context()
    const page = await open(ctx)
    await enter(page); await openBook(page)
    const before = await readMeta(page)
    const original = JSON.stringify((await readStore(page, 'memories')).map(r => r.record).sort((a, b) => a.id.localeCompare(b.id)))
    await goHash(page, '#capture/write')
    await page.locator('textarea#thought').fill('VISITOR-ADDITION')
    await page.getByRole('button', { name: /^Send/ }).click()
    await page.waitForFunction(() => location.hash.startsWith('#today'))
    const sample = (await readStore(page, 'memories')).find(r => !r.visitor && r.record.original_text === 'Placeholder: a short handwritten-style line.')
    await goHash(page, `#entry/${sample.id}`)
    await page.getByRole('button', { name: 'Delete entry' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete permanently' }).click()
    await waitFor(async () => !(await readStore(page, 'memories')).some(r => r.id === sample.id), 'delete of a sample entry')
    await goHash(page, '#settings')
    await page.getByRole('button', { name: 'Restore original diary' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reset diary' }).click()
    await waitFor(async () => (await readMeta(page)).epoch === before.epoch + 1, 'reset')
    await waitFor(async () => (await readStore(page, 'memories')).length === 11, 'sample to return')
    const after = JSON.stringify((await readStore(page, 'memories')).map(r => r.record).sort((a, b) => a.id.localeCompare(b.id)))
    assert.equal(after, original, 'reset restores exactly the original records, ids included')
    assert.equal((await readMeta(page)).expiresAt, before.expiresAt, 'reset does not extend the lifetime')
    await ctx.close()
  })

  await t('imported content on a phone: single-page notebook, media and captions without overflow', async () => {
    const ctx = await context({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'no-preference' })
    const page = await open(ctx)
    await enterButton(page).tap()
    await page.locator('.book[data-state="closed"]').waitFor(); await page.waitForTimeout(900)
    await page.locator('.cover-hit').tap(); await page.locator('.book[data-state="open"]').waitFor(); await page.waitForTimeout(1300)
    const anchor = (await readMeta(page)).anchorDay
    for (const [i, d] of [anchor, day(1, anchor), day(3, anchor)].entries()) {
      await goDay(page, d); await page.waitForTimeout(900)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
      await shot(page, '35-imported-mobile-' + (i + 1))
    }
    await ctx.close()
  })

  await t('imported content: no backend request and nothing external', async () => {
    assert.equal(traffic.requests.filter(r => /\/api\//i.test(new URL(r.url).pathname)).length, 0)
    assert.equal(traffic.requests.filter(r => r.method !== 'GET').length, 0)
    assert.deepEqual(traffic.external, [])
  })
} finally {
  await stop().catch(() => undefined)
  await rm(work, { recursive: true, force: true })
}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed (the project itself was never modified)`)
process.exit(results.every(Boolean) ? 0 : 1)
