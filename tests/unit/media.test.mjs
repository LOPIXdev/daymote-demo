import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import test from 'node:test'
import { inspectMedia, mediaLimits, pickerFormats, safeFilename } from '../../src/mediaFormats.ts'
import { demoLimits } from '../../src/demo/limits.ts'

const bundled = name => new URL('../../public/demo-media/' + name, import.meta.url)
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)])

test('bounded signature inspection accepts the bundled sample files and a minimal PNG', async () => {
  for (const [kind, name, mime] of [['image', 'photo-river.webp', 'image/webp'], ['audio', 'melody.mp3', 'audio/mpeg'], ['video', 'clip-dusk.mp4', 'video/mp4']]) {
    const bytes = await readFile(bundled(name))
    assert.equal((await inspectMedia(kind, new Blob([bytes], { type: '' }))).mime, mime, name)
    assert.ok(pickerFormats(kind).includes(mime))
  }
  assert.equal((await inspectMedia('image', new Blob([png], { type: 'image/png' }))).mime, 'image/png')
  assert.equal(safeFilename('river walk.webp'), true)
  for (const name of ['../photo.png', 'C:\\photo.png', '.', '']) assert.equal(safeFilename(name), false)
})

test('empty, mislabeled and unsupported files fail before anything is stored', async () => {
  for (const [kind, declared, content] of [
    ['image', 'image/png', '<html>not a photo</html>'], ['image', 'image/svg+xml', '<svg></svg>'],
    ['video', 'video/mp4', '\u0000\u0000\u0000\u0018ftypqt  more contents'], ['image', 'image/heic', '....ftypheic'],
  ]) await assert.rejects(inspectMedia(kind, new Blob([content], { type: declared })), /Unsupported format/)
  await assert.rejects(inspectMedia('audio', new Blob()), /empty/)
})

test('type-specific limits are stricter than or equal to the 25 MiB per-asset demo limit', async () => {
  const MiB = 1024 * 1024
  assert.equal(demoLimits.assetBytes, 25 * MiB)
  assert.equal(demoLimits.mediaBytes, 50 * MiB)
  assert.equal(demoLimits.memories, 50)
  for (const kind of ['image', 'audio', 'video']) assert.ok(mediaLimits.bytes[kind] <= demoLimits.assetBytes, kind)
  await assert.rejects(inspectMedia('video', { size: mediaLimits.bytes.video + 1, slice: () => assert.fail('read oversized input') }), /25 MiB/)
  await assert.rejects(inspectMedia('image', { size: mediaLimits.bytes.image + 1, slice: () => assert.fail('read oversized input') }), /15 MiB/)
})

test('the bundled sample media stays small and every seeded size matches the file on disk', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../src/demo/sampleMedia.json', import.meta.url), 'utf8'))
  let total = 0
  for (const [key, entry] of Object.entries(manifest)) {
    const size = (await stat(bundled(entry.file))).size
    assert.equal(size, entry.size, key)
    total += size
  }
  assert.ok(total < 2 * 1024 * 1024, 'bundled media is ' + total + ' bytes')
})
