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
| `public/icon-192.png` | 10 KiB | 192x192 | Browser tab icon (linked in `index.html`) | Tab |
| `public/apple-touch-icon.png` | 9 KiB | 180x180 | Home-screen icon (linked in `index.html`) | iOS |
| `public/icon-512.png` | 39 KiB | 512x512 | Large icon (not linked by the page) | Not shown; remove if unwanted |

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

`public/demo-media/content/` holds the demo author's personal archive: 173 photos and 55 videos, 228 files, about 187 MiB, dated 2007 to 2026, converted by `npm run archive:import`
(README, "Personal archive"). The files are the owner's own and are published with the site, so anyone can open or download them. Nothing was blurred, cropped or stripped;
location metadata in the photos is preserved. **This repository does not claim that consent or licensing has been verified for the people shown.** Before the repository or site is
made public, the owner confirms the rights and consent for each file. The source files stay in the ignored `temp/` folder, and a private reconciliation report stays in the
ignored `.work/` folder; neither is published. About 190 MB of media is committed to Git, so confirm the repository size is acceptable for the host.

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
