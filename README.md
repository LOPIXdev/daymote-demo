# Daymote public demo

A static, browser-only, interactive demo of **Daymote**, a personal diary that looks and behaves like a handwritten notebook.
Visitors press **Enter the demo**, get a **60-minute temporary session** in their own browser, and can really write, attach
photos, audio and video, edit, switch between Original and Refined, delete, and reset. Everything is stored in the visitor's
own browser (IndexedDB). There is no server, no account, no analytics and no network call to anything but the demo's own
static files.

This is **not** the private product. See [Distinction from the private product](#distinction-from-the-private-product).

## Provenance

The interface is the finished "UX.2 Living Diary" web client of the private Daymote repository, copied by an explicit allowlist
(tracked `web/src/**`, `index.html`, `package.json`, lock file, `tsconfig.json`, `vite.config.ts`, the web icons and two UX notes).

| | |
|---|---|
| Source repository | private Daymote repository (read-only for this work) |
| Source commit | `6e4d1afa3252b028d3aeab5cd640dbfbb5771101` ("UX.2.1 — Final fixes") |
| Source working tree at copy time | clean |
| Never copied | personal databases, media, workspace directories, credentials, DPAPI material, browser profiles, secrets, private logs, launchers, backend runtime data, build artifacts, `.git`, the backend, Android and Wear code, the 14 MB full-resolution artwork originals |

Design notes carried over: [`docs/source/ux1-living-diary.md`](docs/source/ux1-living-diary.md) and
[`docs/source/ux2-final-polish.md`](docs/source/ux2-final-polish.md). The visuals, typography, animations, responsive layout and
interactions were preserved; changes are limited to what a browser-only demo needs (listed below).

## Architecture

```
index.html            relative paths, local fonts, Content-Security-Policy meta (connect-src 'self', worker-src 'none')
src/
  main.tsx            mounts the app; unregisters any service worker and deletes daymote-* caches left by other builds
  App.tsx             phases: booting → welcome → active; owns the session watcher and the reset toast
  Welcome.tsx         the cover scene with "Enter the demo" (replaces the private sign-in)
  DemoPanel.tsx       session indicator ("N min left") and the "This demo" sheet: reset, end session, storage and privacy notes
  Workspace.tsx …     the diary: notebook engine, deterministic pagination (diary/compose.ts), archive drawer, capture tray
  api.ts              request() → demo/localApi.ts, which answers with standard Response objects in the original /api/v1 JSON shapes
  demo/
    db.ts             IndexedDB (database "daymote-demo": meta, memories, revisions, blobs, refinements) and atomic transactions
    session.ts        the 60-minute session: boot, enter, reset, end, verify, watch, cross-tab messages
    seed.ts           the immutable initial dataset: the personal archive (src/demo/sampleContent.json) in the shipped build, the small
                      fictional fixture in test builds (`--mode fixture`), plus the curated simulated proposals
    localApi.ts       routes for memories, revisions, refinements and AI status; limits; storage-failure handling
    media.ts          media staging (validation, limits, Blob storage), object-URL lifecycle, bundled sample URLs
    limits.ts         the demo limits in one place
public/demo-media/    the bundled sample media and, in content/, the personal archive (served statically, never copied into IndexedDB)
tools/make-media.py   generates the built-in sample media from scratch
tools/import-archive.mjs  development-time importer for the personal archive (not part of the site); tools/archive/diary.json holds its diary text
tools/import-content.mjs  older folder importer for prepared sample content (see the warning in "Sample content")
src/demo/sampleContent.json  the archive manifest written by the importer, plus the owner's later additions (198 days, 453 memories)
src/sound/            the optional soundscape: controller.ts (one controller for music, effects and the journal-media rules), effects.ts (the mapping), SoundToggle.tsx
public/sounds/        the jazz loop and the interaction effects, built by tools/make-sounds.mjs from the owner's raw files
src/diary/archiveIndex.ts  the year/month index and the "Through the years" span, derived from one cheap day-count read
public/licenses/      font and library licence notices, served with the site
tests/unit, tests/browser
```

Key properties:

* **Same data contract.** The original validators (`records.ts`, `refinements.ts`) still run on every record; the local API returns
  the same JSON shapes as the private API, so the UI code is the private UI.
* **Atomic writes.** Every write is one IndexedDB transaction; any error, including `QuotaExceededError`, aborts all of it, so a
  failed save leaves no half-saved memory or orphan Blob.
* **Media as Blobs.** Visitor media is stored as Blobs in IndexedDB and played through `URL.createObjectURL`; URLs are released when
  the player or review closes. Bundled sample media is static files and is not counted against the visitor's limits.
* **Journal zone.** Dates use a fixed `Europe/Istanbul` zone (UTC+3, no DST), as in the source.
* **No service worker, no offline cache, no manifest.** A session is short-lived by design, so the demo is not installable and
  caches nothing. Review of the original service worker: it cached authenticated API responses and app shell for the private
  product, which is exactly what a public temporary demo must not do, so it was removed.

## Capabilities

* **Welcome and entry.** "Enter the demo", "60-minute temporary session", "No account needed. Your changes are temporary." A short
  page-opening transition leads into the closed diary. The welcome states that private workspace sign-in is unavailable in this
  public build; no credential field exists, and nothing is asked, checked or stored.
* **Personal archive.** The notebook a visitor opens is the demo author's own: 198 days between 2007 and 2026, 453 memories (304 photos, 109 videos, 2 voice recordings and 38 text-only
  days), each with a short English diary note. It is bundled, immutable, never counted against the visitor's limits, and "Reset" restores it exactly. See
  [Personal archive](#personal-archive).
* **Through the years.** A year selector (the year header in the archive) opens an index of every year from the first memory to now, populated years with
  month ticks and day counts, empty years quiet but reachable, with First and Latest links, previous and next steps, and full keyboard support.
* **Fixture diary (tests only).** Five fictional days across two months (see [ASSETS.md](ASSETS.md) for the inventory): handwritten-style short
  memories, long journal passages, portrait and landscape photos, a playable audio memory, a playable video memory, notes, an
  accepted example revision (Refined), and a manual revision.
* **Real capture.** Write text; dictate (browser keyboard dictation); import or take a photo; paste a screenshot; drag and drop a
  photo, audio or video file; record audio with the microphone (the browser asks permission); preview before saving; add a note.
  Memories flow onto pages automatically (the notebook paginates as content grows, on desktop and phone).
* **Real editing.** Edit a revision by hand, switch Original and Refined (the original is never overwritten), delete with
  confirmation (the Blob is deleted with it), navigate by date, month folder and archive drawer.
* **Simulated AI, clearly labeled.** "Suggest edits with AI (simulated)" never calls an AI. It returns one of **two curated proposals**,
  and only when the entry text is exactly the curated sample text. Any other text, including everything a visitor writes, gets an
  honest "no curated suggestion for this text" message and a disabled Send button. Manual editing is always available.
* **Honest wording.** Saved items say "Saved in this demo". There is no Sync, queue, server or sign-out language.

## The archive

The left-side archive keeps its folder design. It now shows what the journal actually holds:

* **Populated days** carry coloured dots in their folder colour (one per memory, at most five, and a small "+" beyond that). The slip's tooltip and accessible name give the exact count ("3 memories").
* **Empty dates** (Today or a picked day with nothing on it) show a hollow ring and "no memories". Any date is still reachable with *Jump to a date*.
* **Today** keeps its orange marker, and the **selected** day is the filled slip.
* **Monthly folders** show how many days hold memories ("3 days"), with the memory total in the accessible name. Every month of the visible year is summarised up front, so
  populated months are discoverable without opening each folder; a month with nothing shows no count.

The numbers are read from the active IndexedDB dataset, never from the initial sample, and are re-read after a memory is added or deleted, after a reset and in a new session after expiry.

## Session and reset behavior

* Pressing **Enter the demo** creates a session in IndexedDB with a start time, an expiry exactly 60 minutes later, an id and an epoch.
  The sample diary is planted in the same transaction.
* **Refreshing the page does not restart the clock.** Reopening the site before the expiry resumes the same session and its data.
* **Expiry while the page is open** is checked by a timer (at most every 20 seconds, and exactly at the expiry), and **re-checked
  whenever the tab gets focus, becomes visible, or is restored from the back/forward cache**. The visitor returns to the welcome with a notice.
* **Expiry while the browser is closed:** nothing can run then, so data is **cleared the next time the app runs** (when the page loads
  or the next time it is visited). The demo does **not** promise that data is physically deleted at the expiry moment while the
  browser is closed. An expired session is never resumed.
* A visitor can **Reset sample diary** (with confirmation) in "Demo settings": all visitor memories, revisions, Blobs and AI proposals
  are erased and the sample returns. **Reset deliberately keeps the original expiry timestamp**, so resetting is not a way to extend the
  60 minutes; the epoch increases by one. **End session now** erases everything and returns to the welcome.
* **Multiple tabs are safe.** A reset or end in one tab is broadcast (BroadcastChannel) and adopted by the others. The authoritative
  check is inside each write transaction (session id + epoch + expiry), so a stale tab, one that never received the message, cannot
  write into a reset session and cannot resurrect an expired one; its save is refused with a message and its draft is kept.
* A small **remaining-time indicator** sits in the desk tools (changes style under 5 minutes) and links to Demo settings.
* The demo says plainly that local browser storage is **not for permanent memories** and advises against entering sensitive content.

## Limits

| Limit | Value |
|---|---|
| Session length | 60 minutes |
| Visitor memories | 50 |
| Visitor media per session | 50 MiB |
| Per file | 25 MiB (stricter by type: photos 15 MiB, audio 25 MiB, video 25 MiB) |
| Revisions | 200 |

Browser storage can still run out first (private windows, low disk space); a storage failure is reported plainly, the save is refused as a
whole, the draft or attachment stays in the form and existing data is untouched.

## Privacy and storage

* All visitor data stays in the visitor's browser (IndexedDB). It is never sent anywhere: the page has no analytics, telemetry, trackers,
  fonts from a CDN, external scripts or API calls, and a Content-Security-Policy meta tag (`connect-src 'self'`, `worker-src 'none'`,
  `manifest-src 'none'`) enforces that.
* No cookies, no `localStorage`, no `sessionStorage`. Only IndexedDB, only for the demo session. The sound choice lives in memory only: sound is off on every page load and every new session.
* Private windows or "clear site data" end the data earlier. Different browsers and devices never share data.
* Please don't enter anything sensitive.

## Run

Requires Node 22.12 or newer.

```powershell
npm ci
npm run dev        # http://127.0.0.1:18480/
```

## Build and preview

```powershell
npm run build      # typecheck + production build into dist/
npm run preview    # http://127.0.0.1:18481/
```

`dist/` is plain static files with relative paths (`base: './'`): it works from any host path or sub-folder (GitHub Pages project sites,
Netlify, S3, any static server). Nothing is deployed by this repository's tooling.

## Tests

```powershell
npm run typecheck
npm test                 # unit tests: pagination, media validation, simulated refinements, seed data
npm run build
npm run test:browser     # builds the fixture diary (dist-fixture) and runs the browser suite in headless Chrome (needs Chrome installed)
npm run test:sound       # browser tests against the production build (dist): soundscape, toggle, effect mapping, media coordination, new memories, layout, path prefix, asset sizes
npm run test:archive     # browser tests against the real production build (dist): year selector, counts, lazy media, playback, path prefix, limits
npm run test:places      # browser tests against the production build (dist): passport stamps, country notebook, place labels, counts after edits and reset, phone selector, path prefix
npm run test:mobile      # browser tests against the production build (dist): welcome-to-diary hand-over, phone header overlaps (320-430 px), phone geometry, rapid taps, archive and country selector, capture, audio, desktop regression
npm run test:content     # imports a throwaway content folder into a temporary copy of the project and tests that copy; the project itself is never modified
```

The browser suite uses a fresh empty browser profile for every test, so no real diary content is involved. It covers entering the demo,
the sample content, real text and media capture (picker, paste, drop, microphone), playback, edit and delete, persistence after refresh, expiry
without waiting 60 minutes (patched timestamps and a fast-forwarded clock), reset, multi-tab reset and expiry safety, storage-quota failure, the limits, no
backend or external traffic, the archive indicators (populated, empty, today, selected, monthly counts, updates after add, delete, reset and a new session), the licence links, desktop and phone layouts and automatic pagination. `test:content` covers the importer end to end: ordering, relative dates, captions, playback of imported audio and video, simulated proposals, reset and phone layout. Screenshots are written to `test-results/screenshots/`.

Set `DAYMOTE_TEST_BROWSER` to a Chromium executable if Chrome is not installed, and `ONLY=<regexp>` to run matching tests.

## Personal archive

The shipped notebook is the demo author's personal archive, built from a flat folder of date-named photos and videos (`DD.MM.YYYY[-n].ext`) kept **outside Git**
(`temp/` is ignored and is never modified). `tools/archive/diary.json` holds the diary text keyed by source file name.

```powershell
npm run archive:import -- --dry-run      # inventory, dates, sizes and the held files; writes nothing
npm run archive:import                   # converts new or changed files, rewrites public\demo-media\content\ and src\demo\sampleContent.json
npm run build
```

Options: `--source <folder>`, `--dry-run`; `tools/archive/date-overrides.json` (`{"dates":{"name":"YYYY-MM-DD"}}`) can pin a date. Needs **ffmpeg, ffprobe and ImageMagick** on the PATH (no
Python). A private working ledger (`.work/`, ignored) makes re-runs fast.

* **Dates come from the file names.** EXIF and creation dates are only weak evidence. A name that is not a real calendar date is held back, never "corrected".
* **Conversions.** Photos become WebP up to 1600 px on the long side (EXIF, location and colour profile kept); videos become H.264/AAC MP4 up to 1280 px (HDR tone-mapped,
  already compatible files only remuxed with fast start). Nothing is blurred, cropped or stripped. Apple timed-metadata data streams in MOV files are dropped by the remux.
* **Places.** Every archive memory may carry its own place (`place` in the seed: country code, city, and for new files the original coordinates and capture time). The day header names the places of that day's memories in order ("Copenhagen, Denmark → Zurich, Switzerland"); memories with no known place show none, never the journal's time zone. Visitor entries never get a place. Visitor days and empty dates still show the time zone. See [A world of memories](#a-world-of-memories-demo5).
* **Budget.** At most 22 MiB per asset and 640 MiB in total (currently 415 files, about 360 MiB; the 320 MiB limit of DEMO.4 was raised for the travel collection, development-time only); each file is also checked against the app's own media contract.
* **Lazy by design.** The first screen needs only the index (one read of day counts). A page requests only its own photos, a video is fetched when it is opened, and no archive
  byte is ever copied into IndexedDB.
* **Time is not invented.** Archive memories are filed under a day with no claimed clock time; a synthetic minute only keeps the order within a day.
* **Migration.** The seed carries a version. A session that started on an older seed keeps it until it ends or is reset; a new session or a reset plants the archive.
* **Public files.** Everything in `public/demo-media/content/` is published with the site, can be opened or downloaded by anyone and is not deleted when a session ends.
  Only the visitor's own additions expire. Nothing in this repository states that consent or licensing for people in the photos has been verified; that is the owner's call.

Test builds use `npm run build:fixture` (`dist-fixture`, the small fictional diary), so the browser suite never depends on the archive. `npm run test:archive` runs against the real
build (`dist`).

### Later additions and the soundscape (DEMO.4)

`npm run additions:import` appends the owner's later memories (`tools/archive/additions.json`, files in `temp/add-memories/`) to the seed **without regenerating it**: existing ids, text and order
are untouched (a unit test pins them by hash). Run it after `archive:import`, which rebuilds `public/demo-media/content/` from the flat folder. The two voice recordings and the photo are copied
byte for byte (AAC `.m4a` and an upright JPEG already play everywhere), so every tag and EXIF field stays.

`npm run sounds:make` builds `public/sounds/` from `temp/sound-effects` and `temp/background-music`. See [docs/sound.md](docs/sound.md) for how the soundscape works.

## A world of memories (DEMO.5)

The archive grew by the owner's travel pictures: 189 files (132 photos, 57 videos) from six trips, kept in the ignored `temp/` and never modified. Nothing is uploaded or sent to a map or
geocoding service; every decision is made locally from the files' own metadata and recorded in `tools/archive/travel.json` and `tools/archive/reconciliation.json`.

```powershell
npm run travel:import -- --dry-run   # checks every source file exists; converts nothing
npm run travel:import                # converts (resumable), adds the memories, moves/places the earlier ones, rewrites the seed. Run ONCE on the DEMO.4 seed
npm run stamps:make                  # the twelve country stamps -> public\stamps\*.webp (+ provenance in tools\archive\stamps.json)
npm run travel:report                # writes docs\travel-reconciliation.md from the data above
```

* **Reconciliation.** Evidence order: capture metadata (EXIF / QuickTime, with GPS and the time-zone offset), then folder date ranges, the earlier diary text and the pictures themselves.
  File modification times (never the export stamp) are the fallback. Each decision keeps its basis (`exif`, `quicktime`, `modified`, `gps`, `neighbors`, `visual`, `inferred`). The full report, with
  every duplicate, correction and unresolved value, is [docs/travel-reconciliation.md](docs/travel-reconciliation.md).
* **No silent loss.** Five new files are duplicates of earlier memories: the earlier memory keeps its id and text and takes the new original. Near-duplicates (the same moment, another frame) are
  kept as memories of their own. A unit test pins the 242 earlier memories (ids, texts, notes, media identity) by hash.
* **Per-memory places, shown by hand.** A small pin names the place beside a memory only where it changes, the day header names the day's places in order, and the entry detail adds the place and
  the local capture time ("Taken"). Coordinates and capture times stay in the seed.
* **Places I've been.** Twelve passport stamps (Türkiye, Netherlands, Germany, Italy, Albania, Austria, Czechia, France, Denmark, Switzerland, Serbia, Kosovo) sit in a collapsible block near the top
  of the archive, each with its real memory count (read in the same request as the day counts, so deletes, resets and corrected dates are reflected). A stamp is a link to `#places/IT`: the
  **country notebook** shows that country's memories in order, with a date line where the day changes and a pinned city where the city changes, the usual Original / Refined view, page-only
  navigation and "Back to the diary by date". It is a second way through the same records (nothing is duplicated); an emptied country says so honestly and its stamp fades. On phones a small
  globe tab on the left edge opens a paper sheet with the stamps and closes after a choice. No map library; hover and press feedback respects reduced motion.
* **Stamps.** Matched by what they show, not by file name (the "Ireland" file is Germany; the Kosovo stamp is lettered Prizren). They are third-party sticker artwork: see [ASSETS.md](ASSETS.md).

## Sample content (older folder importer)

> **Warning.** `content:import` and `content:clear` write the same two places as the archive importer (`src/demo/sampleContent.json`, `public/demo-media/content/`). Running them
> replaces or removes the archive. Re-run `npm run archive:import` to restore it.

The fixture diary is synthetic. To replace the diary with your own fictional content, prepare a folder **outside this repository**, by default `C:\lopix\daymote-demo-content`
(any other folder works with `--source`). The importer reads only that folder, never follows links out of it, never modifies it, and has no network access.
It is a development tool: it is not part of the built site and adds no server or admin page.

### Folder layout

```
daymote-demo-content\
  today\             memories dated the day the visitor's session starts
  yesterday\
  3-days-ago\        any N: 2-days-ago, 7-days-ago, 30-days-ago ...
  7-days-ago\
  previous-month\    the 15th of the previous calendar month
  2026-05-02\        an explicit fixed date (must be in the past)
```

Inside each folder, a number prefix decides the order (`01` before `02`), and each number must be used once per folder:

| File | Becomes |
|---|---|
| `01-morning.txt` | a text memory (UTF-8, up to 10,000 characters) |
| `02-coffee.jpg` / `.png` / `.webp` | a photo memory (up to 15 MiB) |
| `03-thoughts.mp3` / `.m4a` / `.aac` / `.ogg` / `.wav` | an audio memory (up to 25 MiB) |
| `04-evening.mp4` / `.webm` | a video memory (up to 25 MiB) |
| `02-coffee.note.txt` | the optional **note** (caption) of the memory with the same number and name. It is not a separate memory |
| `01-morning.refined.txt` | optional: a pre-accepted "Refined" version of a text memory (shown under Refined Journal, original kept) |
| `01-morning.proposal.txt` | optional: a curated **simulated** AI proposal for a text memory, offered when the visitor asks for suggestions on exactly that text |

Use `.refined.txt` or `.proposal.txt`, not both, on one memory. Other files are listed as warnings and ignored. Times of day are assigned from the numbers (today's memories sit in the
early morning, other days run from 08:00), so the order is always the numeric order. Relative folders are resolved when a new demo session starts and keep those dates for the whole session.
A fixed ISO date keeps that date in every session.

Keep the files small, since they ship with every visit: photos around 100 to 400 KiB (for example 1200 px on the long side, WebP or JPEG quality 80), audio as 96 to 128 kbit/s MP3 or M4A,
video as 640 to 960 px wide H.264/AAC MP4 of a few seconds. The importer warns above 0.8 MiB per photo, 3 MiB per audio and 6 MiB per video, and stops above 25 MiB in total (`--allow-large`
overrides that).

### Import

```powershell
npm run content:import -- --dry-run      # validate and print the inventory; writes nothing
npm run content:import                   # reads ..\daymote-demo-content, writes src\demo\sampleContent.json and public\demo-media\content\
npm run build                            # the imported content is now the sample diary
npm run content:clear                    # removes the imported content (then run archive:import again for the archive)
```

Use `-- --source <folder>` for another folder. The importer checks every file against the same media contract the app enforces (signature, format, size limits), reports all problems
together and writes nothing unless everything is valid. Ids are derived from the folder and file names, so they are stable between runs. If the content folder is missing or
not valid, the synthetic sample diary stays as it is. Re-import after any change to the folder: the tool replaces `public/demo-media/content/` completely.

When imported content is active, the old curated AI examples are not used: only your `.proposal.txt` files offer a simulated proposal, and every other entry says honestly that it has none.
The visitor's own memories, edits and deletions are written to IndexedDB only; the bundled data and files are never modified, and *Reset* restores them exactly.

## Phones (DEMO.6)

* **Entering the demo** is one continuous movement: the welcome page's cover is flown (Web Animations, transform and opacity only) onto the diary's own closed cover, which is measured from layout so a hovering pointer cannot offset it, and only then is the welcome layer faded away. The diary behind it is mounted at once (`data-entering`, inert), the flight starts when it has laid out, and a 3.5 s safety timer finishes the hand-over on a very slow device. With reduced motion there is no flight, only a short cross-fade.
* **Phone header** (`max-width: 860px`): the logo, Archive tab, session slip (a compact "60 min" with the full text as its accessible name), Close-diary icon, settings and sound toggle each have a reserved place in one row, so opening the notebook moves nothing. The Close-diary icon keeps its place and is `visibility: hidden` while the book is closed; below 360 px it folds into the logo. On wide screens the header is as before.
* **Page turns** on one page use shorter timings and a leaf that is gone edge-on before it could land beside the book; the new page is revealed as the leaf passes upright.
* **Viewport**: `svh` fallbacks and safe-area insets on the welcome page, header, pager, tray and country tab; landscape phones get their own compact layout.
* The year drawer on a wide screen keeps its scroll position when a month folder opens or closes (the clicked tab stays where the pointer is).
* Not covered: real iOS/Android browsers. The suite uses Chromium with touch emulation only.

## Regenerating the sample media

`npm run media` runs `tools/make-media.py` (needs Python, Pillow, numpy and ffmpeg). It draws and synthesizes every sample photo, the audio and the video
from scratch with fixed seeds, and rewrites `src/demo/sampleMedia.json`.

## Media attribution and licensing

See [ASSETS.md](ASSETS.md). In short: the built-in sample media is original to this project, the fonts are SIL OFL with their upstream licence files in `public/licenses/`, and **the notebook artwork, brandmark, emblem and icons inherited from the private
product need the owner's rights confirmation before this repository is made public.** No code licence has been chosen.

## Distinction from the private product

Daymote itself is a private, self-hosted diary with a server, an account, synchronisation, private media storage, and an Android companion. None of that
is in this repository or in the demo. The demo's "AI" is a simulation and its "saved" means "saved in this browser tab's storage". The notebook it opens is the demo author's personal archive, published as public files.
Private workspace access is not available here.
