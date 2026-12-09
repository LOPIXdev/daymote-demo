# Soundscape and the two newest memories (DEMO.4)

## Sound controller (`src/sound/`)

One `SoundController` (`controller.ts`, no DOM, unit-tested with a fake clock and fake audio) owns every sound. `index.ts` creates the page's single instance with real
`Audio` elements; components never create audio themselves.

* **Off by default, in memory only.** Nothing is created or requested before the visitor presses the speaker (`SoundToggle.tsx`, top right; also on the welcome page). A reload or a new
  session is muted again. `App` calls `sound.reset()` when the session ends or expires, and when the app unmounts.
* **Music:** one hidden `<audio data-bg-music loop preload="none">` at 25 % volume (0.15 in DEMO.4, 0.20 after the button-effect follow-up, 0.25 in DEMO.5: +25 %, `MUSIC_VOLUME` in `src/sound/effects.ts`), created on the first enable, streamed with range requests (the 17.6 MiB file is never
  fetched up front). Pausing keeps `currentTime`; fades are 0.2 s out and 0.6 s in. A browser refusal shows as "could not start" and toggling retries.
* **Journal media and recording:** `hold(key)` / `release(key)`. `OriginalPlayer` holds on the media element's `playing` event and releases on `pause`, `ended`, `emptied`, `abort`, `error` and
  unmount; `useAudioRecorder` holds from "requesting" until the recorder is idle again. Music pauses while any hold exists, effects are silent and cancelled, and music resumes from the same
  position when the last hold goes, only if sound is still enabled. The recordings themselves are never muted or altered. Video recording uses the phone's own camera app (a file picker) and
  cannot be observed, so it is not covered.
* **Effects:** `effects.ts` is the mapping. Interaction sounds are opt-in per control with `data-sound="archive"` (left archive) or `data-sound="tap"` (ordinary controls); one delegated
  click listener reads that attribute, the closest opted-in element wins, and two clicks within 120 ms count as one gesture. Typing, hovering, scrolling and native media controls are silent.
  Notebook sounds come from `Notebook.tsx` at the animation boundary (`soundFor`): paper 110 ms into a turn, 70 ms into a flurry, 140 ms into opening; a book-close sound at 80 % of the
  closing animation. A newer animation cancels the older one's scheduled sound. No animation (reduced motion, layout change) means no paper or closing sound.
* **Anti-storm:** one paper sound at a time (a new one replaces it), at most 3 effects at once, same variant is re-rolled once so you rarely hear it twice in a row (the 10/15/35/40 mix stays
  within a few points of the weights; tested).
* **Levels:** the effect files are level-matched by `tools/make-sounds.mjs` (average -22 to -25 dBFS, peaks capped at -3 to -4 dBFS, silence trimmed) and played at 85-95 % so they sit
  clearly above the music (the music is about -18 LUFS at 25 % volume).

## Music file

`tools/make-sounds.mjs` cuts five consecutive whole tracks (677.8-2008.5 s of the source) at the silences between them, keeps 0.3 s of silence on each side, evens each track to -20 LUFS and
joins them: 21.95 minutes, MP3 112 kbps CBR 44.1 kHz stereo, 17.59 MiB. The loop point is a short silence, with no abrupt cut. The original stays in `temp/`.

## New memories

`tools/archive/additions.json` + `npm run additions:import`: 29 Nov 2026 (text, voice recording "A little message from the developer.") and 9 Dec 2026 (text, voice recording "Oh, you found me!",
photograph). The recordings play only when the visitor opens the cassette; nothing autoplays. The written texts are complementary entries, not transcripts.

## Notes for the dedicated mobile pass

* At 320 px the session slip's padding still overlaps the Archive tab by about 10 px (it was about 12 px before the toggle; only the invisible padding overlaps). At 350 px and below the duplicate "Close diary"
  icon is hidden to make room for the sound toggle (the logo still closes the diary), and the toggle is 38 px wide with a 44 px touch area.
* The phone notebook shows a day's media on page 2 or 3 (the day header and note fill page 1); a pager sits just under the toggle.
* Audio effects and music were verified for state and requests in headless Chrome only: nobody has listened on a real phone. iOS Safari needs the first sound to start from the toggle tap (it does).
