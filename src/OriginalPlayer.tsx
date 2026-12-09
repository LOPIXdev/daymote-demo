import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { sound } from './sound/index.ts'

export function OriginalPlayer({ kind, src, label, className, onReady, onError, onPlayingChange }: {
  kind: 'audio' | 'video', src: string, label: string, className?: string, onReady?: () => void, onError: () => void,
  onPlayingChange?: (playing: boolean) => void,
}) {
  const ref = useRef<HTMLMediaElement>(null)
  // While this player is really playing, the optional soundscape stays out of the way (see src/sound/controller.ts).
  const hold = useId()
  const holding = (on: boolean) => { if (on) sound.hold(hold); else sound.release(hold) }
  useEffect(() => () => sound.release(hold), [hold])
  useLayoutEffect(() => {
    const player = ref.current
    return () => {
      if (!player) return
      player.pause()
      player.removeAttribute('src')
      player.load()
    }
  }, [])
  const common = { src, className, controls: true, preload: 'metadata', 'aria-label': label,
    onLoadedMetadata: onReady, onError: () => { holding(false); onError() },
    // 'playing' (not 'play') is when sound is actually coming out; emptied/abort cover a source that is torn down mid-play.
    onPlaying: () => holding(true),
    onPlay: () => onPlayingChange?.(true),
    onPause: () => { holding(false); onPlayingChange?.(false) },
    onEnded: () => { holding(false); onPlayingChange?.(false) },
    onEmptied: () => holding(false), onAbort: () => holding(false) }
  return kind === 'video' ? <video {...common} ref={node => { ref.current = node }} playsInline/>
    : <audio {...common} ref={node => { ref.current = node }}/>
}
