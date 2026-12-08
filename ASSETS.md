# Assets, provenance and licensing

Status: **not yet cleared for public release.** Items marked "owner to confirm" must be settled before the repository or the hosted demo
is made public. Nothing here has been deployed.

## 1. Sample media (original to this project, safe to publish)

All six bundled sample files in `public/demo-media/` are **drawn or synthesized by [`tools/make-media.py`](tools/make-media.py)** from scratch with fixed
seeds. No photograph, recording, stock asset, font or third-party file is used or processed. They are fictional, show ordinary-life themes, and contain no
real person, place name, face, voice or text from the owner's diary.

| File | What it is | Format | Notes |
|---|---|---|---|
| `photo-window.webp` | Drawn morning window with a coffee cup (900x1125) | WebP, portrait | Today's first memory |
| `photo-sketch.webp` | Drawn awning sketch on a desk (900x1125) | WebP, portrait | The zine day (3 days ago) |
| `photo-river.webp` | Drawn riverside walk with trees (1280x853) | WebP, landscape | Yesterday's walk |
| `photo-sunset.webp` | Drawn rooftop sunset over a skyline | WebP, landscape | The oldest sample day |
| `melody.mp3` | Synthesized tone melody | MP3 | Played by the audio memory; labeled as a synthetic demonstration sound |
| `clip-dusk.mp4` | Animated dusk scene with a soft synthesized pad (6 s, 640x360) | H.264/AAC MP4 | Played by the video memory; labeled as a synthetic demonstration video |

Because the generator is part of the repository and deterministic, rights in these files rest with the repository owner; publish them under the same
terms as the code. (The repository has no licence file yet; the owner has to choose one.)

## 2. Sample dataset inventory (all text is fictional)

Eleven memories on five days, anchored to the visitor's current day when the session starts (so the archive always spans two calendar months):

| Day (relative) | Memories | Content |
|---|---|---|
| Today | 3 | Short morning note with a drawn photo; a long journal passage about a quiet morning with a note; a short dictation |
| Yesterday | 3 | Walk with a landscape photo; a playable audio memory; a short café text with a manual revision (Refined) |
| 3 days ago | 2 | A long zine-making passage with a portrait photo, a note and an **accepted sample AI revision** (Refined); a short text |
| Previous month (4 days before the 1st) | 1 | A long passage about a remembered conversation, with a note (one of the two curated simulated-AI texts) |
| Previous month (11 days before the 1st) | 2 | A landscape rooftop photo; a playable six-second video |

The initial dataset is immutable (`src/demo/seed.ts`); reset recreates it exactly. Memory ids are deterministic (`dede00NN-…`).

## 3. Fonts (local, SIL Open Font License 1.1, safe to publish)

`Caveat`, `Fraunces` and `DM Sans` are bundled as local woff2 files in `src/diary/fonts/` (no CDN). All three are released under the SIL OFL 1.1; the licence text
should be shipped next to the font files when the repository is published. **Action:** add the three OFL licence texts (copyright holders:
Caveat — The Caveat Project Authors; Fraunces — The Fraunces Project Authors; DM Sans — The DM Sans Project Authors).

## 4. Inherited notebook artwork and brand (owner to confirm)

These files come from the private Daymote client (UX.1/UX.2). They were supplied to that project as finished art, and the demo has no evidence in this
repository of who drew them or under what terms. **They must not be published until the owner confirms they hold the rights to distribute them publicly.**

| Files | Used for |
|---|---|
| `src/diary/art/cover.webp`, `endpaper.webp`, `spread-left.webp`, `spread-right.webp`, `paper.webp`, `paper-texture.webp` | The leather cover, endpapers, page spread and paper texture |
| `src/diary/art/brandmark.webp`, `emblem.webp` | The Daymote brandmark and emblem sticker |
| `public/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | Placeholder app icons (not referenced by the page, since there is no manifest) |

Options if the rights cannot be confirmed: replace the artwork with newly generated or licensed art of the same dimensions (the code only references the file
names), or remove the icons that are unused.

The name and logo "Daymote" are the owner's. If the owner wants the name to stay private or separate from the demo, rename it before publishing.

## 5. Code and dependencies

* Application code is copied from the private Daymote client plus demo-specific code written for this project; the owner chooses the licence.
* Runtime dependencies are `react` and `react-dom` (MIT). Build and test tools (`vite`, `typescript`, `@vitejs/plugin-react`, `playwright-core`, `@types/*`) are MIT or Apache-2.0
  and are not shipped in `dist/`.
* No analytics, tracking, advertising, or third-party scripts are included.

## 6. Publication blockers (summary)

1. Owner confirms the rights to the inherited artwork and brand files listed in section 4, or replaces them.
2. Owner picks a licence for the code and media and adds a `LICENSE` file; the three OFL font licence texts are added next to the font files.
3. Owner decides whether the name "Daymote" and the emblem should appear in a public demo.
4. A last look by the owner that no sample text or image is anything other than fictional.
