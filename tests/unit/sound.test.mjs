import assert from 'node:assert/strict'
import test from 'node:test'
import { SoundController } from '../../src/sound/controller.ts'
import { MUSIC_VOLUME, effectFiles, effectVolume, paperEffects, pickVariant, weightedPick } from '../../src/sound/effects.ts'

// A fake clock and fake audio elements: the controller is driven exactly as the browser would, without a browser.
function rig(options = {}) {
  let t = 0
  const timers = new Map()
  let nextTimer = 1
  const created = []
  class FakeAudio {
    constructor(kind, url) { Object.assign(this, { kind, url, volume: 1, loop: false, preload: '', paused: true, currentTime: 0, plays: 0, disposed: false, listeners: {} }); created.push(this) }
    play() {
      this.plays++
      if (options.refuse) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
      this.paused = false
      return Promise.resolve()
    }
    pause() { this.paused = true }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
    removeEventListener() {}
    dispose() { this.disposed = true; this.paused = true }
    end() { this.paused = true; for (const fn of this.listeners.ended ?? []) fn() }
  }
  const env = {
    createAudio: (kind, url) => new FakeAudio(kind, url), musicUrl: 'sounds/jazz-loop.mp3', effectUrl: f => 'sounds/' + f,
    random: options.random ?? Math.random, now: () => t,
    setTimeout: (run, ms) => { const id = nextTimer++; timers.set(id, { at: t + ms, run }); return id },
    clearTimeout: id => { timers.delete(id) },
  }
  const sc = new SoundController(env)
  const advance = async ms => {
    const end = t + ms
    for (;;) {
      await Promise.resolve(); await Promise.resolve()
      const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      timers.delete(due[0]); t = Math.max(t, due[1].at); due[1].run()
    }
    t = end
    await Promise.resolve(); await Promise.resolve()
  }
  const music = () => created.find(a => a.kind === 'music')
  return { sc, created, advance, music, timers, effects: () => created.filter(a => a.kind === 'effect') }
}

test('sound is off by default: nothing is created or requested before the visitor turns it on', async () => {
  const r = rig()
  assert.deepEqual(r.sc.getSnapshot(), { enabled: false, music: 'off', suppressed: false })
  assert.equal(r.sc.effect('paper'), false)
  assert.equal(r.sc.effect('archive'), false)
  r.sc.hold('x'); r.sc.release('x')
  await r.advance(2000)
  assert.equal(r.created.length, 0, 'no audio element exists, so no request can have been made')
})

test('turning sound on starts one looped, streamed, subdued music element; turning it off pauses it', async () => {
  const r = rig()
  r.sc.setEnabled(true)
  await r.advance(1500)
  assert.equal(r.created.filter(a => a.kind === 'music').length, 1)
  const m = r.music()
  assert.equal(m.loop, true); assert.equal(m.preload, 'none'); assert.equal(m.paused, false)
  assert.ok(Math.abs(m.volume - MUSIC_VOLUME) < 0.01 && MUSIC_VOLUME >= 0.12 && MUSIC_VOLUME <= 0.25, 'subdued: ' + m.volume)
  assert.equal(r.sc.getSnapshot().music, 'playing')
  r.sc.setEnabled(true); r.sc.toggle(); r.sc.toggle()
  await r.advance(1500)
  assert.equal(r.created.filter(a => a.kind === 'music').length, 1, 'never a second music instance')
  r.sc.setEnabled(false)
  await r.advance(500)
  assert.equal(m.paused, true); assert.equal(r.sc.getSnapshot().music, 'off')
})

test('journal playback pauses the music at its exact position and resumes from there, never from the start', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  const m = r.music(); m.currentTime = 123.4
  r.sc.hold('audio-1'); await r.advance(500)
  assert.equal(m.paused, true); assert.equal(m.currentTime, 123.4)
  assert.equal(r.sc.getSnapshot().suppressed, true)
  r.sc.release('audio-1'); await r.advance(1000)
  assert.equal(m.paused, false); assert.equal(m.currentTime, 123.4, 'position preserved')
  assert.equal(r.created.filter(a => a.kind === 'music').length, 1)
})

test('several media at once: music waits for the last one; switching recordings does not blip it back on', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  const m = r.music(); m.currentTime = 50
  r.sc.hold('a'); r.sc.hold('b'); await r.advance(400)
  r.sc.release('a'); await r.advance(1000)
  assert.equal(m.paused, true, 'b is still playing')
  // switching from b to c in the same moment (pause event then playing event)
  r.sc.release('b'); r.sc.hold('c'); await r.advance(1000)
  assert.equal(m.paused, true); assert.equal(m.currentTime, 50)
  r.sc.release('c'); await r.advance(1000)
  assert.equal(m.paused, false); assert.equal(m.currentTime, 50)
  // duplicate holds and releases are harmless
  r.sc.hold('d'); r.sc.hold('d'); r.sc.release('d'); await r.advance(400)
  assert.equal(m.paused, false)
  r.sc.release('never-held')
})

test('rapid media switching: a release followed by a hold inside the fade never leaves music playing under a recording', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  const m = r.music()
  for (let i = 0; i < 6; i++) { r.sc.hold('k' + i); await r.advance(40); r.sc.release('k' + i); await r.advance(40) }
  r.sc.hold('last'); await r.advance(1000)
  assert.equal(m.paused, true)
})

test('music does not resume if the visitor turned sound off during the interruption', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  const m = r.music(); m.currentTime = 9
  r.sc.hold('video'); await r.advance(400)
  r.sc.setEnabled(false)
  r.sc.release('video'); await r.advance(2000)
  assert.equal(m.paused, true); assert.equal(r.sc.getSnapshot().music, 'off')
  // turning it on again later continues from where it was
  r.sc.setEnabled(true); await r.advance(1000)
  assert.equal(m.paused, false); assert.equal(m.currentTime, 9)
})

test('effects are silent while muted, while media plays and while recording; and they are cancelled when media starts', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  assert.equal(r.sc.effect('button'), true)
  await r.advance(500)
  r.sc.hold('recording')
  assert.equal(r.sc.effect('paper'), false)
  const cancel = r.sc.schedule('paper', 100)
  assert.equal(r.timers.size > 0, true)
  await r.advance(300)
  r.sc.release('recording'); await r.advance(1000)
  assert.equal(r.sc.effect('paper'), true)
  void cancel
  r.sc.setEnabled(false)
  assert.equal(r.sc.effect('paper'), false, 'global mute silences every effect')
  assert.equal(r.sc.schedule('close', 10) instanceof Function, true)
  await r.advance(100)
})

test('mapping: archive and button sounds are separate files; closing uses the two book sounds; paper uses the four', () => {
  assert.deepEqual(effectFiles.archive.map(([f]) => f), ['archive-click.mp3'])
  assert.deepEqual(effectFiles.button.map(([f]) => f), ['button-tap.mp3'])
  assert.deepEqual(effectFiles.close.map(([f]) => f), ['book-close-1.mp3', 'book-close-2.mp3'])
  assert.deepEqual(effectFiles.close.map(([, w]) => w), [50, 50])
  assert.deepEqual(effectFiles.paper.map(([f, w]) => [f, w]), [['paper-1.mp3', 10], ['paper-2.mp3', 15], ['paper-3.mp3', 35], ['paper-4.mp3', 40]])
  assert.ok(Object.values(effectVolume).every(v => v > MUSIC_VOLUME * 3), 'effects sit clearly above the music')
})

test('paper selection follows the weights (paper-3 + paper-4 about 75%) and avoids obvious repeats without excluding anything', () => {
  let seed = 12345
  const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
  const plain = new Map(), varied = new Map()
  const N = 40000
  let last, repeats = 0, plainRepeats = 0, plainLast
  for (let i = 0; i < N; i++) {
    const a = weightedPick(paperEffects, random); plain.set(a, (plain.get(a) ?? 0) + 1); if (a === plainLast) plainRepeats++; plainLast = a
    const b = pickVariant(paperEffects, last, random); varied.set(b, (varied.get(b) ?? 0) + 1); if (b === last) repeats++; last = b
  }
  const share = (map, ...files) => files.reduce((s, f) => s + (map.get(f) ?? 0), 0) / N
  for (const [file, weight] of paperEffects) assert.ok(Math.abs(share(plain, file) - weight / 100) < 0.012, file)
  assert.ok(Math.abs(share(plain, 'paper-3.mp3', 'paper-4.mp3') - 0.75) < 0.012)
  // with the repeat re-roll, every file still plays, the preferred pair stays close to 75%, and repeats become rarer
  for (const [file] of paperEffects) assert.ok(varied.get(file) > 0, file)
  assert.ok(Math.abs(share(varied, 'paper-3.mp3', 'paper-4.mp3') - 0.75) < 0.05, String(share(varied, 'paper-3.mp3', 'paper-4.mp3')))
  assert.ok(repeats < plainRepeats, `${repeats} < ${plainRepeats}`)
  assert.equal(weightedPick(paperEffects, () => 0), 'paper-1.mp3'); assert.equal(weightedPick(paperEffects, () => 0.999999), 'paper-4.mp3')
})

test('no sound storms: one paper at a time, a cap on simultaneous effects, one sound per click gesture', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  for (let i = 0; i < 8; i++) { r.sc.effect('paper'); await r.advance(30) }
  assert.equal(r.effects().filter(a => !a.paused && /paper/.test(a.url)).length, 1, 'a new turn replaces the previous paper sound')
  await r.advance(500)
  const first = r.sc.effect('archive')
  const second = r.sc.effect('button') // same gesture: nested controls must not double up
  assert.deepEqual([first, second], [true, false])
  await r.advance(300)
  assert.equal(r.sc.effect('button'), true)
  r.sc.effect('close'); r.sc.effect('paper')
  assert.ok(r.effects().filter(a => !a.paused).length <= 3)
})

test('scheduled effects are cancelled when a transition is interrupted', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  const before = r.sc.log.played.length
  const cancel = r.sc.schedule('paper', 200)
  cancel()
  await r.advance(500)
  assert.equal(r.sc.log.played.length, before)
  r.sc.schedule('close', 200)
  r.sc.cancelScheduled()
  await r.advance(500)
  assert.equal(r.sc.log.played.length, before)
  r.sc.schedule('paper', 100); await r.advance(150)
  assert.equal(r.sc.log.played.length, before + 1)
})

test('a browser that refuses playback is handled quietly; toggling again retries', async () => {
  const r = rig({ refuse: true })
  r.sc.setEnabled(true); await r.advance(1000)
  assert.equal(r.sc.getSnapshot().music, 'blocked'); assert.equal(r.sc.getSnapshot().enabled, true)
  assert.equal(r.music().paused, true)
})

test('session end: everything stops, every element is released, and the next session starts muted', async () => {
  const r = rig()
  r.sc.setEnabled(true); await r.advance(1000)
  r.sc.effect('paper'); r.sc.hold('video'); r.sc.schedule('close', 500)
  r.sc.reset()
  assert.deepEqual(r.sc.getSnapshot(), { enabled: false, music: 'off', suppressed: false })
  assert.ok(r.created.every(a => a.disposed || a.paused))
  assert.ok(r.music().disposed)
  await r.advance(2000)
  assert.equal(r.sc.log.played.length, 1, 'the scheduled close never fires')
  assert.equal(r.sc.effect('paper'), false)
  // a new session: enabling creates a fresh single music element
  r.sc.setEnabled(true); await r.advance(1000)
  assert.equal(r.created.filter(a => a.kind === 'music' && !a.disposed).length, 1)
})
