# Assets, provenance and licensing

Status: **not yet cleared for public release.** Items in section 1 need the owner's explicit approval before the repository or a hosted copy is
made public. Nothing here has been deployed, and no repository-wide code licence has been chosen: that is the owner's decision.

## 1. Assets that need the owner's publication approval

None of these files carries authorship or licence evidence inside this repository (they were inherited from the private Daymote client, which is
the owner's own project). The demo does not invent that evidence. Please confirm, for each row, that you hold the rights to publish it, or replace it.
The code only refers to the file names, so a replacement of the same size drops in.

| File | Size | Pixels | Role | Where it shows |
|---|---|---|---|---|
| `src/diary/art/cover.webp` | 439 KiB | 992x1411 | Leather notebook cover | Welcome and closed diary |
| `src/diary/art/emblem.webp` | 60 KiB | 772x780 | Daymote emblem sticker | Cover, welcome, intro page |
| `src/diary/art/brandmark.webp` | 60 KiB | 1000x271 | "DayMote" wordmark | Top-left on every screen |
| `src/diary/art/endpaper.webp` | 134 KiB | 1048x1417 | Inside-cover endpaper | Open notebook |
| `src/diary/art/spread-left.webp` | 109 KiB | 738x1025 | Left page | Open notebook |
| `src/diary/art/spread-right.webp` | 102 KiB | 738x1025 | Right page | Open notebook |
| `src/diary/art/paper.webp` | 89 KiB | 1024x1536 | Paper surface | Pages, sheets |
| `src/diary/art/paper-texture.webp` | 67 KiB | 768x512 | Paper grain | Dialogs, sheets |
| `public/icon-32.png` | 3 KiB | 32x32 | Browser tab icon: the product emblem (linked in `index.html`) | Tab |
| `public/icon-192.png` | 39 KiB | 192x192 | Browser tab / large icon: the product emblem (linked in `index.html`) | Tab |
| `public/apple-touch-icon.png` | 21 KiB | 180x180 | Home-screen icon: the product emblem on the paper colour (linked in `index.html`) | iOS |
| `public/icon-512.png` | 153 KiB | 512x512 | Large icon: the product emblem (not linked by the page) | Not shown; remove if unwanted |

Branding that stays as it is: the name "Daymote" and the emblem. Decide whether the public demo should carry them; the demo keeps them as asked.

## 2. Sample media created for this project

The six files in `public/demo-media/` are **drawn or synthesized by [`tools/make-media.py`](tools/make-media.py)** with fixed seeds. No photograph,
recording, stock asset or third-party file is used. They are fictional, show ordinary-life themes, and contain no real person, face, voice or place.
Re-run `npm run media` to regenerate them (needs Python, Pillow, numpy and ffmpeg).

| File | What it is | Format |
|---|---|---|
| `photo-window.webp` | Morning window with a coffee cup, 900x1125 | WebP portrait |
| `photo-sketch.webp` | Awning sketch on a desk, 900x1125 | WebP portrait |
| `photo-river.webp` | Riverside walk, 1280x853 | WebP landscape |
| `photo-sunset.webp` | Rooftop skyline at dusk | WebP landscape |
| `melody.mp3` | Synthesized tone melody (17 s) | MP3 |
| `clip-dusk.mp4` | Animated dusk scene with a synthesized pad (6 s, 640x360) | H.264/AAC MP4 |

They are the built-in sample diary, and they also appear on the "Sample diary" cover page. Because the generator is in the repository, they can be published
under whatever licence the owner picks for the repository.

## 3. Personal archive (owner-supplied)

`public/demo-media/content/` holds the demo author's personal archive: 173 photos and 55 videos, 228 files, about 187 MiB, dated 2007 to 2026 (plus the later additions below), converted by `npm run archive:import`
(README, "Personal archive"). The files are the owner's own and are published with the site, so anyone can open or download them. Nothing was blurred, cropped or stripped;
location metadata in the photos is preserved. **This repository does not claim that consent or licensing has been verified for the people shown.** Before the repository or site is
made public, the owner confirms the rights and consent for each file. The source files stay in the ignored `temp/` folder, and a private reconciliation report stays in the
ignored `.work/` folder; neither is published. About 360 MB of media is committed to Git since DEMO.5 (415 files; about 190 MB before the travel collection), so confirm the repository size is acceptable for the host.

### Later additions (DEMO.4): two voice recordings and one photograph

Owner-supplied, appended by `npm run additions:import` (`tools/archive/additions.json`), copied **unchanged** (no transcode, so voice-memo tags and JPEG EXIF are intact). The written texts are
complementary journal entries, not transcripts. The photograph shows the owner and is published with the site like the rest of the archive: the owner confirms consent and rights for it too.

| Original (`temp/add-memories/`) | Published file | Format | Duration / size | Memory |
|---|---|---|---|---|
| `29.11.2026.m4a` | `public/demo-media/content/2026-11-29--00.m4a` | AAC, mono, 48 kHz (Apple Voice Memos, `audio/mp4`) | 84.1 s, 712,529 B | 29 Nov 2026, "A little message from the developer." |
| `09.12.2026.m4a` | `public/demo-media/content/2026-12-09--00.m4a` | AAC, mono, 48 kHz (`audio/mp4`) | 93.1 s, 789,704 B | 9 Dec 2026, "Oh, you found me!" |
| `09.12.2026.JPG` | `public/demo-media/content/2026-12-09--00.jpg` | JPEG 720x1280, orientation upright | 263,552 B | 9 Dec 2026, "One last little snapshot…" |

### Travel collection (DEMO.5): 189 photographs and videos

Owner-supplied, from six trip folders in the ignored `temp/` (`amsterdam-koln`, `belgrade-pristina_15-23july2026`, `berlin-prague-paris`, `istanbul`, `italy(naples-bari-rome)-viana-tirana`,
`kopenhagen-zurich_6-12feb2026`): 132 photos and 57 videos, imported by `npm run travel:import` (README, "A world of memories"). Photos become WebP up to 1600 px, videos H.264/AAC up to 1280 px,
with the same recipe as the rest of the archive; EXIF (including GPS) is kept in the converted photos. 184 files became new memories (about 167 MiB), 5 replaced the converted file of an
earlier memory that shows the same picture, and 27 short diary passages were added as text memories. The originals are never touched; the five replaced converted files were moved to the
ignored `.work/travel/replaced/`. Two source videos are cut short in the original and are published as far as they play (see `docs/travel-reconciliation.md`). The pictures show the owner,
friends and strangers in public places, and are published with the site like the rest of the archive: **the owner confirms consent and rights for them too.**

### Country stamps (DEMO.5)

Twelve round passport stamps in `public/stamps/*.webp` (360x360, transparent, 22-34 KiB each), made by `npm run stamps:make` from `temp/country-stamps/`. They are **third-party sticker artwork**: the
supplied file names read like listings of an online marketplace ("Seal Sticker Round Flag for Laptop Book Fridge..."), and no licence came with them. **Their licence for public redistribution is
unresolved; do not deploy publicly until the owner confirms it or replaces the images** (keep the file names `public/stamps/<country>.webp`). Provenance, and what each stamp shows, is in
`tools/archive/stamps.json`: Netherlands (a file with a numeric name), Austria, Czechia, Denmark, France, **Germany (the file is named "Ireland")**, Italy (its name ends in "Ireland"),
**Kosovo (lettered Prizren)**, Serbia, Albania, Türkiye (lettered Turkey) and Switzerland (lettered Zürich).

### Soundscape (DEMO.4): jazz loop and interaction effects

Built by `npm run sounds:make` (`tools/make-sounds.mjs`) into `public/sounds/`. The raw files stay untouched in the ignored `temp/`. All output is stripped of metadata.

| Original | Published file | Format | Duration | Size | Conversion |
|---|---|---|---|---|---|
| `background-music/bg-music.mp3` (MP3 192 kbps, 63:54, 87.8 MiB) | `sounds/jazz-loop.mp3` | MP3 112 kbps CBR, 44.1 kHz stereo | 21 min 57 s (1317.1 s) | 17.59 MiB | five consecutive whole tracks (677.8 s to 2008.5 s of the source), cut inside the silences, 0.3 s margin, each evened to -20 LUFS, joined; integrated -20.4 LUFS, peak -1.1 dBFS |
| `sound-effects/book-closed-effect.mp3` | `sounds/book-close-1.mp3` | MP3 VBR, 44.1 kHz stereo | 0.50 s | 8.6 KiB | silence trimmed, +4.9 dB |
| `sound-effects/book-closed-effect-2.mp3` | `sounds/book-close-2.mp3` | MP3 VBR, 48 kHz stereo | 0.33 s | 7.8 KiB | trimmed, -0.1 dB |
| `sound-effects/button-click.wav` | `sounds/archive-click.mp3` | MP3 VBR, 44.1 kHz stereo | 0.06 s | 2.3 KiB | 0.5 s file, click only kept, -3 dB |
| `new-button-effect.wav` (replaced `button-tap-click-effect.mp3`) | `sounds/button-tap.mp3` | MP3 VBR, 44.1 kHz stereo | 0.11 s | 3.3 KiB | WAV to MP3, silence trimmed, +3.4 dB |
| `sound-effects/paper-1.mp3` | `sounds/paper-1.mp3` | MP3 VBR, 44.1 kHz stereo | 0.39 s | 10.8 KiB | quiet source, trimmed, +19.2 dB |
| `sound-effects/paper-2.wav` | `sounds/paper-2.mp3` | MP3 VBR, 44.1 kHz stereo | 0.32 s | 8.7 KiB | WAV to MP3, trimmed |
| `sound-effects/paper-3-most2.wav` | `sounds/paper-3.mp3` | MP3 VBR, 44.1 kHz stereo | 0.47 s | 8.6 KiB | WAV to MP3, trimmed, -2.4 dB |
| `sound-effects/paper-4-most1.mp3` | `sounds/paper-4.mp3` | MP3 VBR, 48 kHz mono | 0.47 s | 7.1 KiB | trimmed, +11.7 dB |

The recorded music is shortened and looped with the owner's permission. The effects were level-matched (average -22 to -25 dBFS, peaks at most -3 to -4 dBFS) and the long silences cut; the sounds are
otherwise unchanged. **Provenance and licence of the jazz recording and of the eight effects are unknown to this repository** (no author, source or licence travels with the files): see the
publication blockers. Metadata limitation: the music and the effects were re-encoded, so any ID3 tags (artist, title) in the originals are not carried over, and the credits cannot be generated from them.

### Older folder importer

The importer (`npm run content:import`, see README) turns the owner's own prepared folder `C:\lopix\daymote-demo-content` into the sample diary.

* **Current state:** that folder did **not exist** when this was prepared and was not used. The older importer writes the same files as the archive importer, so running it replaces the archive.
* **When content is imported:** every file copied into `public/demo-media/content/` is the owner's content, bundled and published with the site. Before publishing,
  the owner confirms that each file is fictional, that they hold the rights to publish it, and that it contains no real person, private place or private text.
  The importer records only the folder's name (not its path) in `src/demo/sampleContent.json`.
* Imported files are not modified or transcoded by the tool; optimise them first (README explains how). The tool warns above 0.8 MiB per photo, 3 MiB per audio and 6 MiB per video,
  and refuses more than 25 MiB in total unless told otherwise.

## 4. Fixture dataset (tests, and sessions that started before the archive)

The fictional dataset below is no longer what visitors open. The test build (`--mode fixture`) seeds it so the suite is independent of the archive, and a session that was already
running on it keeps it until it ends or is reset.

Eleven memories on five days, anchored to the visitor's current day when the session starts (so the archive always spans two calendar months): short and long text,
two portrait and two landscape photos, a dictation, a playable audio memory, a playable video memory, notes, an accepted example revision (Refined) and a manual
revision. The dataset is immutable (`src/demo/seed.ts`), and reset recreates it exactly. Memory ids are deterministic. Two entries carry curated simulated AI proposals.

## 5. Fonts and other third-party notices (shipped in the site)

The licence texts are copied unchanged from the upstream packages into `public/licenses/`, so they are served with the site, and the demo settings link to them.

| Component | Version | Licence | Copyright holder (from the upstream licence file) | File |
|---|---|---|---|---|
| Caveat (variable, latin and latin-ext) | `@fontsource-variable/caveat` 5.3.1 | SIL OFL 1.1 | The Caveat Project Authors | `public/licenses/OFL-Caveat.txt` |
| Fraunces (variable, normal and italic, latin and latin-ext) | `@fontsource-variable/fraunces` 5.3.1 | SIL OFL 1.1 | The Fraunces Project Authors | `public/licenses/OFL-Fraunces.txt` |
| DM Sans (variable, latin and latin-ext) | `@fontsource-variable/dm-sans` 5.3.1 | SIL OFL 1.1 | The DM Sans Project Authors | `public/licenses/OFL-DM-Sans.txt` |
| React and React DOM | 19.3.1 | MIT | Meta Platforms, Inc. and affiliates | `public/licenses/MIT-React.txt` |

Provenance check: all eight font files in `src/diary/fonts/` are **byte-for-byte identical** to the corresponding files in those Fontsource packages (compared by `cmp`
on the packages downloaded from the npm registry), so the fonts are unmodified. Build and test tools (`vite`, `typescript`, `@vitejs/plugin-react`, `playwright-core`, `@types/*`) are
not shipped in `dist/`.

## 6. Code licence

No `LICENSE` file has been added: choosing one is the owner's decision. The application code is copied from the private Daymote client plus demo-specific code and tools written for this
project.

## 7. Publication blockers

1. The owner confirms, or replaces, every asset in section 1 (artwork, brandmark, emblem, icons).
2. The owner picks a licence for the code and the generated media and adds a `LICENSE` file.
3. Owner-supplied sample content, once imported, is reviewed and approved as in section 3 (nothing is imported yet).
4. The owner decides whether the name "Daymote" and the emblem appear in a public demo.
5. **Redistribution rights for the jazz recording (`bg-music.mp3`) and the eight sound effects are unconfirmed.** Until the owner confirms (or replaces) them, do not deploy publicly. `public/sounds/` can be swapped for
   other files of the same names.
6. The owner confirms rights and consent for the 29 Nov and 9 Dec voice recordings and the 9 Dec photograph (the same duty as the rest of section 3).
7. **Redistribution rights for the twelve country stamps (`public/stamps/`) are unconfirmed** (third-party sticker artwork). Confirm, or replace the files of the same names, before any public deployment.
8. The owner confirms rights and consent for the 189 travel photographs and videos of DEMO.5 (people and public places; GPS is kept in the files).
