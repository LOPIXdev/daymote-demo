import { allEffectFiles, effectFiles, effectVolume, MUSIC_VOLUME, pickVariant, type EffectName } from './effects.ts'

/** The part of HTMLAudioElement the controller uses, so tests can drive it with a fake. */
export type AudioLike = {
  src: string, volume: number, loop: boolean, preload: string, paused: boolean, currentTime: number
  play(): Promise<void>, pause(): void
  addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void
  removeEventListener(type: string, listener: () => void): void
  /** Releases the element (removes it from the page, drops its source). */
  dispose(): void
}
export type SoundEnv = {
  createAudio(kind: 'music' | 'effect', url: string): AudioLike
  musicUrl: string
  effectUrl(file: string): string
  random(): number
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export type MusicState = 'off' | 'loading' | 'playing' | 'paused' | 'blocked' | 'error'
export type SoundSnapshot = {
  /** The visitor's choice. Off until they press the toggle. */
  enabled: boolean
  music: MusicState
  /** True while journal media is playing or the visitor is recording: the soundscape stays out of the way. */
  suppressed: boolean
}

/** Two controls fired within this window count as one gesture (for example a control nested in an archive slip). */
const CLICK_WINDOW_MS = 120
const FADE_OUT_MS = 220
const FADE_IN_MS = 600
const FADE_STEP_MS = 30
const MAX_EFFECTS = 3
const POOL_PER_FILE = 2

/**
 * The one place that owns every sound in the demo: the optional jazz bed, the short interaction effects, and the
 * rule that real journal recordings always win. Components talk to it, never to Audio directly.
 *
 * - Off by default. Nothing is requested or created before the visitor enables sound.
 * - One music element for the page lifetime (lazy, streamed, looped). Pausing keeps its position.
 * - `hold(key)` / `release(key)`: journal media and microphone use. Music pauses while any hold exists and resumes from
 *   the same position when the last one is released (if sound is still enabled).
 * - `effect()` is silent while sound is off or a hold exists, and limits overlap.
 */
export class SoundController {
  private enabled = false
  private music: MusicState = 'off'
  private el: AudioLike | undefined
  private fadeTimer: unknown
  private fadeToken = 0
  private starting = false
  private readonly holds = new Set<string>()
  private readonly pending = new Set<unknown>()
  private readonly idle = new Map<string, AudioLike[]>()
  private readonly active = new Set<{ el: AudioLike, name: EffectName, file: string }>()
  private readonly lastVariant = new Map<EffectName, string>()
  private lastClick = -Infinity
  private snapshot: SoundSnapshot = { enabled: false, music: 'off', suppressed: false }
  private readonly listeners = new Set<() => void>()
  /** Requests made, for diagnostics and tests. */
  readonly log = { played: [] as string[] }

  private readonly env: SoundEnv
  constructor(env: SoundEnv) { this.env = env }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getSnapshot = () => this.snapshot

  private publish() {
    const next: SoundSnapshot = { enabled: this.enabled, music: this.music, suppressed: this.holds.size > 0 }
    const old = this.snapshot
    if (old.enabled === next.enabled && old.music === next.music && old.suppressed === next.suppressed) return
    this.snapshot = next
    this.listeners.forEach(listener => listener())
  }

  // ----- the visitor's switch -----------------------------------------------------------------------------------

  /** Must be called from a user gesture when turning sound on: that is what lets the browser start playback. */
  setEnabled(on: boolean) {
    if (on === this.enabled) return
    this.enabled = on
    if (on) this.preloadEffects()
    else this.stopEffects()
    this.apply()
    this.publish()
  }
  toggle() { this.setEnabled(!this.enabled) }

  // ----- journal media and recording ------------------------------------------------------------------------------

  hold(key: string) {
    if (this.holds.has(key)) return
    this.holds.add(key)
    this.stopEffects()
    this.apply()
    this.publish()
  }
  release(key: string) {
    if (!this.holds.delete(key)) return
    this.apply()
    this.publish()
  }

  // ----- effects --------------------------------------------------------------------------------------------------

  /** Plays one effect now. Returns whether it started. */
  effect(name: EffectName): boolean {
    if (!this.enabled || this.holds.size > 0) return false
    const now = this.env.now()
    if (name === 'archive' || name === 'button') {
      if (now - this.lastClick < CLICK_WINDOW_MS) return false
      this.lastClick = now
    }
    const file = pickVariant(effectFiles[name], this.lastVariant.get(name), () => this.env.random())
    this.lastVariant.set(name, file)
    // One paper sound at a time: a new turn replaces the previous one instead of piling up.
    if (name === 'paper') for (const entry of [...this.active]) if (entry.name === 'paper') this.finish(entry)
    while (this.active.size >= MAX_EFFECTS) this.finish(this.active.values().next().value!)
    const el = this.take(file)
    el.volume = effectVolume[name]
    el.currentTime = 0
    const entry = { el, name, file }
    this.active.add(entry)
    const done = () => this.finish(entry)
    el.addEventListener('ended', done, { once: true })
    el.play().catch(() => this.finish(entry))
    this.log.played.push(file)
    return true
  }

  /** Plays an effect after a delay, for a moment inside an animation. The returned function cancels it. */
  schedule(name: EffectName, delayMs: number): () => void {
    const handle = this.env.setTimeout(() => { this.pending.delete(handle); this.effect(name) }, Math.max(0, delayMs))
    this.pending.add(handle)
    return () => { this.env.clearTimeout(handle); this.pending.delete(handle) }
  }

  cancelScheduled() {
    for (const handle of this.pending) this.env.clearTimeout(handle)
    this.pending.clear()
  }

  private take(file: string): AudioLike {
    const list = this.idle.get(file) ?? []
    this.idle.set(file, list)
    return list.pop() ?? this.env.createAudio('effect', this.env.effectUrl(file))
  }
  private finish(entry: { el: AudioLike, name: EffectName, file: string }) {
    if (!this.active.delete(entry)) return
    entry.el.pause()
    const list = this.idle.get(entry.file) ?? []
    if (list.length < POOL_PER_FILE) { list.push(entry.el); this.idle.set(entry.file, list) } else entry.el.dispose()
  }
  private stopEffects() {
    this.cancelScheduled()
    for (const entry of [...this.active]) this.finish(entry)
  }
  private preloadEffects() {
    // Small files, fetched only once the visitor has asked for sound.
    for (const file of allEffectFiles) {
      const list = this.idle.get(file) ?? []
      if (list.length) continue
      const el = this.env.createAudio('effect', this.env.effectUrl(file))
      el.preload = 'auto'
      list.push(el)
      this.idle.set(file, list)
    }
  }

  // ----- the music ------------------------------------------------------------------------------------------------

  private get wanted() { return this.enabled && this.holds.size === 0 }

  private ensureMusic(): AudioLike {
    if (!this.el) {
      const el = this.env.createAudio('music', this.env.musicUrl)
      el.loop = true
      el.preload = 'none' // streamed on demand: never downloaded or decoded up front
      el.volume = 0
      this.el = el
    }
    return this.el
  }

  private apply() {
    const el = this.el
    if (this.wanted) {
      const music = this.ensureMusic()
      if (music.paused) this.start(music)
      else { this.fade(music, MUSIC_VOLUME, FADE_IN_MS); this.setMusic('playing') }
    } else if (el && !el.paused) {
      this.fade(el, 0, FADE_OUT_MS, () => { if (!this.wanted) el.pause(); this.setMusic(this.enabled ? 'paused' : 'off') })
    } else {
      this.fade(el, 0, 0)
      this.setMusic(this.enabled && el ? 'paused' : 'off')
    }
  }

  private start(el: AudioLike) {
    if (this.starting) return
    this.starting = true
    this.setMusic('loading')
    el.volume = 0
    let attempt: Promise<void>
    try { attempt = el.play() } catch (error) { attempt = Promise.reject(error) }
    attempt.then(() => {
      this.starting = false
      if (this.el !== el) return // the session ended while the browser was starting playback
      if (this.wanted) { this.fade(el, MUSIC_VOLUME, FADE_IN_MS); this.setMusic('playing') }
      else { el.pause(); this.setMusic(this.enabled ? 'paused' : 'off') }
    }, (error: unknown) => {
      this.starting = false
      if (this.el !== el) return
      // The browser refused (no user gesture yet) or the file failed. Stay quiet; toggling again retries.
      this.setMusic((error as { name?: string } | undefined)?.name === 'NotAllowedError' ? 'blocked' : 'error')
      el.pause()
    })
  }

  private setMusic(state: MusicState) { if (this.music !== state) { this.music = state; this.publish() } }

  /** Ramps the volume of `el`. A newer fade (or a stop) cancels an older one. */
  private fade(el: AudioLike | undefined, to: number, ms: number, done?: () => void) {
    this.fadeToken++
    const token = this.fadeToken
    this.env.clearTimeout(this.fadeTimer)
    if (!el) return
    if (ms <= 0 || Math.abs(el.volume - to) < 0.002) { el.volume = to; done?.(); return }
    const from = el.volume
    const began = this.env.now()
    const step = () => {
      if (token !== this.fadeToken) return
      const t = Math.min(1, (this.env.now() - began) / ms)
      el.volume = from + (to - from) * t
      if (t < 1) this.fadeTimer = this.env.setTimeout(step, FADE_STEP_MS)
      else done?.()
    }
    this.fadeTimer = this.env.setTimeout(step, FADE_STEP_MS)
  }

  // ----- the end of a session ---------------------------------------------------------------------------------------

  /**
   * Session expired, ended or the app unmounted: stop everything, release every element and go back to the muted
   * default. The controller can be used again afterwards (a new session starts muted).
   */
  reset() {
    this.fadeToken++
    this.env.clearTimeout(this.fadeTimer)
    this.stopEffects()
    this.holds.clear()
    this.enabled = false
    this.starting = false
    const el = this.el
    this.el = undefined
    if (el) { el.pause(); el.dispose() }
    for (const list of this.idle.values()) list.forEach(item => item.dispose())
    this.idle.clear()
    this.music = 'off'
    this.lastClick = -Infinity
    this.publish()
  }
}
