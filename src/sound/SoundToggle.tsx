import { sound, useSound } from './index.ts'

/**
 * The global sound switch: a small, slightly wobbly ink drawing of a speaker. Off shows a crossed-out speaker, on shows
 * hand-drawn sound waves. The button is 44 px square for touch even though the drawing is small.
 */
export function SoundToggle({ className = '' }: { className?: string }) {
  const { enabled, music, suppressed } = useSound()
  const trouble = enabled && (music === 'blocked' || music === 'error')
  const label = !enabled ? 'Sound off' : trouble ? 'Sound on, but the music could not start' : suppressed ? 'Sound on, paused while a memory plays' : 'Sound on'
  return <button type="button" className={'sound-toggle ' + className} aria-pressed={enabled} aria-label={label}
    title={enabled ? 'Turn sound off' : 'Turn sound on'} data-enabled={enabled || undefined} data-music={music} data-suppressed={suppressed || undefined}
    onClick={() => sound.toggle()}>
    <svg viewBox="0 0 40 32" width="34" height="27" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path className="spk" d="M5.6 12.9c2.1-.5 4.1-.1 6.2-.4l6.9-6.2c1-.9 2.3-.3 2.2 1.1l.2 17.5c0 1.3-1.5 1.9-2.4 1l-6.6-5.7c-2.1.2-4.1.2-6.1-.1-1-.2-1.4-.8-1.4-1.8l-.1-3.2c0-.9.5-1.9 1.1-2.2z" fill="currentColor" fillOpacity=".14"/>
      <g className="waves">
        <path className="wave w1" d="M26.7 11.3c2 1.5 3 3.3 2.8 5.1-.1 1.9-1.1 3.5-3.1 5"/>
        <path className="wave w2" d="M30.9 7.4c3.2 2.5 4.9 5.6 4.8 9.2-.1 3.5-1.8 6.4-5.1 9"/>
      </g>
      <g className="cross"><path d="M27 11.8c2.6 2.6 5.2 5.4 7.7 8.7"/><path d="M34.7 11.5c-2.9 2.8-5.6 5.6-8.1 9.1"/></g>
    </svg>
  </button>
}
