import { useSyncExternalStore } from 'react'
import { SoundController, type AudioLike, type SoundEnv } from './controller.ts'

export { MUSIC_VOLUME } from './effects.ts'
export type { MusicState, SoundSnapshot } from './controller.ts'

const base = () => import.meta.env.BASE_URL.replace(/\/?$/, '/')

function browserAudio(kind: 'music' | 'effect', url: string): AudioLike {
  const el = new Audio()
  el.preload = kind === 'music' ? 'none' : 'auto'
  el.src = url
  if (kind === 'music') {
    // A real element in the page (hidden), so there is exactly one and it can be inspected.
    el.hidden = true
    el.setAttribute('data-bg-music', '')
    el.setAttribute('aria-hidden', 'true')
    document.body.append(el)
  }
  return Object.assign(el, {
    dispose() {
      el.pause()
      el.remove()
      el.removeAttribute('src')
      el.load()
    },
  })
}

const env: SoundEnv = {
  createAudio: browserAudio,
  musicUrl: `${base()}sounds/jazz-loop.mp3`,
  effectUrl: file => `${base()}sounds/${file}`,
  random: Math.random,
  now: () => performance.now(),
  setTimeout: (run, ms) => window.setTimeout(run, ms),
  clearTimeout: handle => window.clearTimeout(handle as number),
}

/** The page's single sound controller. See controller.ts. */
export const sound = new SoundController(env)

export const useSound = () => useSyncExternalStore(sound.subscribe, sound.getSnapshot)

/**
 * Controls that opt in with data-sound="archive" (the left archive) or data-sound="tap" (an ordinary intentional control)
 * make their one sound when clicked. Everything else is silent: typing, selecting, scrolling, hovering, native media
 * controls and decoration. The listener only reads that attribute, and the closest opted-in ancestor wins, so one
 * interaction is never both sounds.
 */
let attached = false
export function attachControlSounds() {
  if (attached) return () => undefined
  attached = true
  const click = (event: MouseEvent) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const control = target.closest<HTMLElement>('[data-sound]')
    if (!control || control.matches(':disabled, [aria-disabled="true"], [inert], [inert] *')) return
    sound.effect(control.dataset.sound === 'archive' ? 'archive' : 'button')
  }
  document.addEventListener('click', click)
  return () => { document.removeEventListener('click', click); attached = false }
}
