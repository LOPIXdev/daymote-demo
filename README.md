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
    seed.ts           the immutable initial dataset (11 fictional memories on 5 days) and the two curated simulated proposals
    localApi.ts       routes for memories, revisions, refinements and AI status; limits; storage-failure handling
    media.ts          media staging (validation, limits, Blob storage), object-URL lifecycle, bundled sample URLs
    limits.ts         the demo limits in one place
public/demo-media/    the bundled sample photos, audio and video (served statically, never copied into IndexedDB)
tools/make-media.py   generates every bundled sample asset from scratch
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
* **Sample diary.** Five fictional days across two months (see [ASSETS.md](ASSETS.md) for the inventory): handwritten-style short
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
* No cookies, no `localStorage`, no `sessionStorage`. Only IndexedDB, only for the demo session.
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
npm run test:browser     # browser tests against the production build in headless Chrome (needs Chrome installed)
```

The browser suite uses a fresh empty browser profile for every test, so no real diary content is involved. It covers entering the demo,
the sample content, real text and media capture (picker, paste, drop, microphone), playback, edit and delete, persistence after refresh, expiry
without waiting 60 minutes (patched timestamps and a fast-forwarded clock), reset, multi-tab reset and expiry safety, storage-quota failure, the limits, no
backend or external traffic, desktop and phone layouts and automatic pagination. Screenshots are written to `test-results/screenshots/`.

Set `DAYMOTE_TEST_BROWSER` to a Chromium executable if Chrome is not installed, and `ONLY=<regexp>` to run matching tests.

## Regenerating the sample media

`npm run media` runs `tools/make-media.py` (needs Python, Pillow, numpy and ffmpeg). It draws and synthesizes every sample photo, the audio and the video
from scratch with fixed seeds, and rewrites `src/demo/sampleMedia.json`.

## Media attribution and licensing

See [ASSETS.md](ASSETS.md). In short: sample media is original to this project, fonts are SIL OFL, and **the notebook artwork and the brandmark inherited from the private
product need the owner's rights confirmation before this repository is made public.**

## Distinction from the private product

Daymote itself is a private, self-hosted diary with a server, an account, synchronisation, private media storage, and an Android companion. None of that
is in this repository or in the demo. The demo's "AI" is a simulation, its "saved" means "saved in this browser tab's storage", and its sample diary is fictional.
Private workspace access is not available here.
