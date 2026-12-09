/**
 * The owner's sound mapping, as plain data so it can be tested without a browser.
 * Files live in public/sounds (built by tools/make-sounds.mjs from the owner's raw effects).
 */
export type EffectName = 'archive' | 'button' | 'close' | 'paper'

export type Weighted<T> = readonly (readonly [T, number])[]

/** Notebook cover closing: a roughly even choice between the two recordings. */
export const closeEffects: Weighted<string> = [['book-close-1.mp3', 50], ['book-close-2.mp3', 50]]
/** Page turns and the notebook opening. paper-3 and paper-4 are the preferred pair (75%). */
export const paperEffects: Weighted<string> = [['paper-1.mp3', 10], ['paper-2.mp3', 15], ['paper-3.mp3', 35], ['paper-4.mp3', 40]]

export const effectFiles: Record<EffectName, Weighted<string>> = {
  /** Left-side archive: years, months, days, opening and closing the drawer. */
  archive: [['archive-click.mp3', 1]],
  /** Ordinary intentional controls. */
  button: [['button-tap.mp3', 1]],
  close: closeEffects,
  paper: paperEffects,
}

/**
 * Playback level of each effect (0..1). The files are level-matched, so these only set how they sit against the music,
 * which plays at MUSIC_VOLUME: effects are meant to be clearly felt over it.
 */
export const effectVolume: Record<EffectName, number> = { archive: 0.9, button: 0.85, close: 0.95, paper: 0.9 }
export const MUSIC_VOLUME = 0.25

export const allEffectFiles = [...new Set(Object.values(effectFiles).flatMap(list => list.map(([file]) => file)))]

/** Weighted random choice. `random` returns [0, 1). */
export function weightedPick<T>(items: Weighted<T>, random: () => number = Math.random): T {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0)
  let at = random() * total
  for (const [value, weight] of items) {
    at -= weight
    if (at < 0) return value
  }
  return items[items.length - 1][0]
}

/**
 * Weighted choice that avoids hearing the same variant twice in a row: a repeat is drawn again once, with the same
 * weights. It never excludes a file, so the long-run mix stays close to the weights.
 */
export function pickVariant<T>(items: Weighted<T>, last: T | undefined, random: () => number = Math.random): T {
  const first = weightedPick(items, random)
  return first === last && items.length > 1 ? weightedPick(items, random) : first
}
