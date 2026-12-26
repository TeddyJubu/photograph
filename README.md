# Photograph

A non-destructive macOS photo editor. Open, adjust, mask, retouch, and export
on-device without modifying originals. The optional assistant sends downscaled
previews, adjustment values, guide excerpts, and your prompt to a configured
provider only when you request a model response.

Built with [Tauri 2](https://v2.tauri.app/), React 19, TypeScript, Tailwind CSS
v4 and a WebGL2/Canvas engine ported from the original single-file editor. The
[build plan](docs/plan.md) tracks the engine port; the original editor remains
at the repository root (`index.html`) as the reference implementation for the
parity suite.

## Legacy screenshots

These screenshots show the previous interface, not the current Studio layout.

| Home (light) | Home (dark) |
| --- | --- |
| ![Home screen, light theme](docs/screenshots/home-light.jpg) | ![Home screen, dark theme](docs/screenshots/home-dark.jpg) |

| Simple editing | Pro panel |
| --- | --- |
| ![Simple inspector with Looks tab](docs/screenshots/editor-simple.jpg) | ![Pro panel with masks, histogram and tools](docs/screenshots/editor-pro.jpg) |

| Assistant | Export |
| --- | --- |
| ![Photo assistant panel with provider settings](docs/screenshots/editor-assistant.jpg) | ![Export sheet with presets and advanced options](docs/screenshots/export-dialog.jpg) |

| Pro (dark) | Mobile |
| --- | --- |
| ![Pro color mixer in dark theme](docs/screenshots/editor-pro-dark.jpg) | ![Home and editor on a 390 px phone viewport](docs/screenshots/mobile-editor.jpg) |

## Contents

- [Features](#features)
- [Requirements & run](#requirements--run)
- [Keyboard & gestures](#keyboard--gestures)
- [Editing](#editing)
- [Design system](#design-system)
- [Project structure](#project-structure)
- [Privacy, storage & updates](#privacy-storage--updates)
- [Testing & verification](#testing--verification)
- [Engine notes](#engine-notes)
- [Build & release](#build--release)
- [Credits](#credits)

## Features

- **Non-destructive editing** — every adjustment is a step in a local history
  with undo/redo, snapshots and portable `.vignette.json` sidecars.
- **Simple workspace** — opens on Assistant with local Suggested looks and
  quick edits. The Adjust tab includes Enhance, Looks (including Three
  versions), Light, Color, Crop, and Finish.
- **Pro develop panel** — histogram with clipping warnings, local masks
  (brush, linear, radial, sky, subject, skin, luminance, color, object, blur
  background), retouching (heal/clone), eyedropper white balance, HSL color
  mixer, three-way color grading wheels, tone curve editor, parametric curve,
  snapshots and history.
- **Photo assistant** — offline suggestions, or optional model requests on
  desktop through OpenAI, Anthropic, Google Gemini, Claude Code CLI, or Codex
  CLI. API keys are stored in the macOS Keychain. Preview a suggestion, then
  Apply it as one undoable step.
- **Culling** — filmstrip with pick/reject flags, 1–5 star ratings, Compare and
  Survey modes with focus-based ranking.
- **Export** — Quick Save, Post, Story, Carousel ZIP, High-Res Print,
  Before/After Pair and Edit Replay video; JPEG/PNG/WebP, quality, sharpness,
  max megapixels, EXIF (never GPS) and optional watermark.
- **Camera RAW** — FlashRaw worker + SIMD decoder with scene-linear 16F
  development on capable GPUs and a Canvas fallback elsewhere.
- **Local-first** — import, manual editing, local looks, and export work
  offline without a Photograph account.

## Requirements & run

Use macOS 13.3+, Xcode Command Line Tools, Rust stable, Node.js 24 and pnpm
(version pinned in `package.json`).

### macOS app

```sh
pnpm install --frozen-lockfile
pnpm tauri dev        # run in development
pnpm bundle:mac       # build Photograph.app + DMG (CI=true for DMG)
```

`pnpm tauri build` creates a local app at
`src-tauri/target/release/bundle/macos/Photograph.app`. `CI=true pnpm bundle:mac`
also creates a DMG in `src-tauri/target/release/bundle/dmg/`. Without Developer
ID signing and notarization this is a local test build, not a distributable
release.

### Browser version

```sh
pnpm dev              # Vite dev server, without native picker/Finder integration
pnpm build            # type-check and production bundle in dist/
pnpm preview          # serve the production build
```

The production build can also be served with the QA static server:

```sh
node scripts/qa/serve.mjs   # http://127.0.0.1:4173
```

## Keyboard & gestures

| Action | Shortcut / gesture |
| --- | --- |
| Open photos | `⌘O` (or `Ctrl+O` in the browser) |
| Previous / next photo | `←` / `→` |
| Toggle darkroom mat | `D` |
| Return home | `Esc` |
| Toggle split comparison | Click Compare or press `C` |
| Temporarily show the original | Hold `Space` or `\`, or Shift+hold Compare |
| Rate 1–5 stars | `1`–`5` (0 clears) |
| Pick / reject | `P` / `X` |
| Undo / redo | `⌘Z` / `⇧⌘Z` |
| Export | `⌘E` |
| Fit / 100% | `⌘0` / `⌘1` |
| Copy edited PNG | `⇧⌘C` |
| Reveal original in Finder | `⇧⌘R` |
| Look strength / mood | Drag sideways / up-down on a photo with a look applied |
| Slider reset | Double-click, or `Delete` / `Backspace` while focused |
| Curve editor keyboard | `←`/`→` select point, `↑`/`↓` move (Shift coarse), `Enter` add, `Delete` remove |
| Grading wheel keyboard | `←`/`→` hue, `↑`/`↓` saturation (Shift coarse), `Delete` reset |

## Editing

- **Open** a sample, drop photos into the window, paste, or use `⌘O`. Files are
  read on demand; originals are never modified.
- **Simple mode** opens on Assistant. Pick a local **Suggested look** to preview
  it on the photo, then **Apply** to save one undoable edit or **Cancel** to
  restore the previous view without changing history. Switch to **Adjust** for
  Looks, Light, Color, Crop, and Finish. The tool rail gives quick access to
  Enhance, Layers, and other tools. Below the photo, the status bar shows photo
  info, zoom, ratings, and flags; the collapsible filmstrip lets you browse and
  cull a batch.
- **Pro mode** handles masks, retouching, color mixing/grading, curves, history
  and snapshots. Auto masks (sky, subject, skin, background blur) run locally
  with no model download. All mask shapes can be combined (own, add, subtract,
  intersect) and adjusted with per-mask sliders.
- **Assistant** can suggest adjustments offline, or send downscaled previews,
  numeric adjustment values and statistics, skill guide excerpts and the prompt
  to a configured vision provider. A request inspects the photo, consults the
  built-in photo-editing guide and may compare a rendered suggestion before
  offering it — up to four calls per edit, six for alternatives, billed by your
  provider. Cards can be previewed and edited before applying. The model cannot
  write files or apply edits directly.
  Try **Enhance** or **Assistant → Auto-balance offline** without an API key.
  A small reading lamp beside the photo leans in and nods while the
  preview or applied adjustments settle. Preview does not add a history step.
  Use **Assistant settings → Playful edits** to replay the animation or turn
  it off. The preference stays on this device (`photograph.playful`). Reduce
  Motion skips the 3D lamp and keeps the assistant's status caption.
- **Culling**: flag picks/rejects, rate stars, compare two photos, or survey a
  batch and rank by measured focus sharpness.
- **Export** renders from the original file (not the preview) and saves a new
  copy; existing files and symlinks are never overwritten.

## Design system

The UI uses one token scale and one set of shared primitives.

- **Tokens** (`src/styles/studio.css`): `:root` defines the default dark
  graphite palette with a citron accent, and `:root[data-theme="light"]`
  overrides it for light mode. `src/styles/app.css` maps the semantic colors
  to Tailwind utilities and defines fonts, radii, easing, and durations.
- **Primitives** (`src/ui/`): `Button`, `IconButton`, `Chip`, `IconToggle`,
  `Swatch`, `Slider`, `Section`, `SectionTitle`, `Note`, with shared styles in
  `src/ui/ui.css` for hover/active/pressed/disabled/focus-visible states.
- **Theme pre-paint** (`public/theme.js`): applies the saved Light or Dark
  choice before React mounts. If no choice is saved, Studio starts in Dark.

## Project structure

```text
.
├── src/                     # React frontend
│   ├── App.tsx              # home ↔ editor shell, drag/drop, paste, commands
│   ├── features/
│   │   ├── home/            # Welcome screen, recent edits, linked folders
│   │   ├── editor/          # Viewer, Inspector, ProPanel, Filmstrip, ExportSheet
│   │   └── assistant/       # Assistant, provider settings, suggestion cards
│   ├── engine/              # Rendering/editing engine (framework-free)
│   │   ├── gl/              # WebGL2 pipeline, shaders, EngineSession
│   │   ├── raw/             # FlashRaw decoder, preview, curves
│   │   ├── analysis/        # Enhance, masks, detectors, refinement, assist
│   │   ├── math/            # Color/geometry math
│   │   ├── model/           # Recipe, looks, defaults
│   │   ├── frame.ts         # Frames, date stamps, text layout
│   │   ├── export.ts        # Tiled export, EXIF, replay video
│   │   └── tiles.ts         # Export sizing/tiling
│   ├── storage/             # Local library, edits, sidecars, native bridge
│   ├── ui/                  # Shared primitives + appearance toggle
│   └── styles/              # Studio palette, layout, and global styles
├── src-tauri/               # Tauri 2 Rust shell (menus, Finder open-with, fs)
├── tests/                   # Playwright WebKit + parity/unit tests + fixtures
├── scripts/qa/              # Browserbase QA harness (cloud browser audits)
├── docs/
│   ├── plan.md              # Build plan
│   └── screenshots/         # Legacy interface screenshots
├── public/                  # Static samples, icons, theme.js
├── lib/flashraw/            # Bundled FlashRaw worker/SIMD assets
├── index.html               # Legacy reference editor (parity tests only)
├── package.json             # Frontend scripts and dependencies
└── vite.config.ts           # Vite root = src/, stages FlashRaw assets
```

## Privacy, storage & updates

- Edits, ratings and thumbnails are stored locally. The desktop library keeps
  paths, not copies of imported files. Reopen an original with the system picker
  if the OS requires permission after a restart.
- **Save sidecar** writes a portable `.vignette.json` beside an authorized
  original only on request. Opening a photo uses the library first, then an
  adjacent sidecar. **File → Load Sidecar** imports an external recipe as an
  undoable edit without changing the local rating or flag. Replacing an existing
  sidecar requires confirmation.
- Browser imports and pathless desktop pastes may store the original in
  IndexedDB. Same-origin `safelight` and `lumens` libraries are read
  non-destructively, retaining the original databases for photo bytes. Do not
  clear site data if the browser holds your only copy.
- The optional assistant sends your prompt, JPEG previews up to 768 px (including
  before/after comparisons), numeric edit context, preview statistics and selected
  guide excerpts only when you explicitly request a model response. No
  request is made on startup and no chat history is stored. Cloud API keys live
  in the macOS Keychain, never in app state or storage.
- Check for Updates is manual only. Local builds without a compile-time
  `PHOTOGRAPH_UPDATE_PUBLIC_KEY` do not contact an update server. Release builds
  configure the public key, enable Tauri `bundle.createUpdaterArtifacts`, and
  sign artifacts with the matching private key outside the repo; the updater
  expects a signed-version artifact referenced by `latest.json` on this
  repository's latest GitHub release. A DMG alone is not an update feed.

## Testing & verification

```sh
pnpm test                 # Vitest unit tests (197 tests)
pnpm exec playwright install webkit
pnpm test:parity          # engine parity vs. legacy index.html
pnpm test:webkit          # viewer + parity tests in WebKit
pnpm test:stress          # 6000×4000 synthetic DNG stress pass
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

The WebKit tests run against the production frontend. `tests/fixtures/ramp.dng`
is a synthetic 192×128 uncompressed RGGB brightness ramp, not a camera photo.
`test:stress` generates a 6000×4000 synthetic DNG in memory, checks decoded
dimensions, non-flat pixels and Enhance, then returns to the library.

For native timing, launch a new instance of the packaged executable with
`PHOTOGRAPH_LAUNCH_PROBE=home` (or `photo` when opening a file). The test
instance prints the elapsed time from Rust main to a frontend animation frame
after mounting the home screen or rendering the image, and exits. This is not a
measure of OS launch overhead or a guarantee of a cold filesystem cache. For the
native checks, launch the packaged app offline, switch both themes, and open
full-size camera RAWs with Finder drop and `⌘O`. Check cold launch time and
memory across repeated opens before marking Phase 1 complete.

### Browserbase QA

`scripts/qa/` contains a cloud-browser QA harness using Browserbase sessions
over CDP instead of local Playwright binaries. See
[`scripts/qa/README.md`](scripts/qa/README.md). It requires
`BROWSERBASE_API_KEY` in `~/.config/browserbase/env` and a reachable preview URL
(`QA_URL`), for example a localtunnel to `scripts/qa/serve.mjs`.

```sh
node scripts/qa/serve.mjs
npx localtunnel --port 4173 --subdomain photograph-preview-7f3a
QA_URL=https://photograph-preview-7f3a.loca.lt node scripts/qa/audit.mjs
```

`audit.mjs` sweeps home, editor, Pro, assistant and export scenarios across
viewports and light/dark themes, reporting overflow, clipped text, small
targets, missing names, image dimensions and console errors. QA output
(`qa-artifacts/`) is gitignored.

## Engine notes

### Parity

`pnpm test:parity` runs just the engine comparisons; `pnpm test:webkit` includes
them alongside the viewer tests. Both build the frontend first. After installing
dependencies and WebKit, the tests need no internet connection.

`tests/parity/` exposes the original render functions in a memory-only copy of
the root `index.html` instead of booting its UI. WebKit runs that code and a
separate Vite bundle of the TypeScript port on the same source pixels. The
fixtures use a tracked WebP thumbnail, generated ramps and the synthetic DNG,
not local JPEGs. Pixel comparisons require every RGBA byte to match.

`EngineSession` borrows a bitmap and optional scene-linear RAW buffer and owns
its recipe, tone LUT and GPU resources. `render2D` runs the reduced Canvas
fallback; its tests seed grain and compare both before and after frames.
`renderGL` runs a full offscreen WebGL2 pass and returns top-row-first RGBA8
bytes, like `readFinal`. Offscreen `v = 0` is the top; only the screen vertex
shader flips Y. Alpha contains mask selection weight, not display opacity. Call
`dispose()` when finished. After context loss the session can render again once
WebGL signals restoration, without reopening the original.

The GPU suite requires WebGL2 with renderable RGBA16F targets. It checks both
linear-light `gl16` and forced encoded `gl8` against the corresponding legacy
mode, never a CPU substitute. Cases include looks, curves, HSL and grading,
perspective, lens corrections, noise reduction, sharpening, masks, heal/clone,
finishing effects, resize and interleaved sessions. Exact matches in the same
WebKit runtime do not guarantee identical rounding across GPU drivers.

### RAW development

`developRaw(bytes, signal, { maxTex, long, eightBit })` uses a single local
FlashRaw worker. It transfers the input buffer, so pass a copy if you need the
bytes again. `long` requests a working size; omit it for full resolution within
the texture limit. Set `eightBit: true` for a display-only decode. Otherwise the
decoder fits a base curve to the camera rendering and checks it against held-out
samples. Failed fits fall back to the display bitmap.

Pass `sourceOfDecoded(decoded, limit)` to `EngineSession`. In `gl16`, an accepted
fit preserves highlight detail above white. Check `session.rawActive` after
rendering: `gl8` and failed sensor uploads use the bitmap instead. Keep both
inputs alive for context restoration and close `decoded.bitmap` after disposing
the last session.

WebKit compares the DNG sensor samples, fit and edited output with the legacy
decoder. Synthetic sensor frames cover EXIF orientations 1–8, downsampling and
highlight recovery. These tests do not measure full-size camera RAW memory use or
cold launch time.

### Automatic masks

`session.detectMask('sky' | 'subject' | 'skin')` returns coverage and a fresh
768 × 768 raster without changing the recipe. It reads the uncropped WebGL
source, including the developed sensor texture when RAW is active. Detection and
edge refinement run locally without a model download or network request.

`session.addAutoMask(kind)` appends a mask or returns `null` if the selection is
too small or the recipe already has ten masks. `background` uses the inverted
subject with blur set to 55. Skin always becomes a refined brush; pass
`{ refine: true }` for the same editable result with sky or subject.
`setMaskEdge(mask, shift, feather)` recalculates from the original mask base.

`session.selectObject(u, v)` takes normalized **output** coordinates and accounts
for crop and rotation. For multiple seeds or boxes, `growRegion` takes
normalized **source** coordinates. Both use a top-left origin.

WebKit compares the generated masks, region grids and edited RGBA output against
the legacy editor in both GPU modes. Fixtures include a synthetic scene, a flat
rejection case and the tracked portrait WebP. The RAW test also checks subject
detection after context restoration.

### Export and replay

`renderExport(source, recipe, options)` expects the decoded original, not a
preview. It snapshots edits, renders overlapping 1536 px tiles in a separate
session and returns the encoded blob, format and dimensions. It supports frames,
date stamps, text, comparison layouts, Post and Story. WebKit may encode PNG
instead of WebP; use the returned format for the filename. JPEG metadata is
rebuilt from selected camera fields, never GPS. Set `exif: false` to omit it.
`exportReplay` prefers MP4 and falls back to WebM when supported. Both operations
accept an abort signal.

`saveCopy` uses a native save sheet and exclusive file creation on desktop.
Choose a new name: existing files and symlinks are never replaced. Browser builds
use the browser download manager.

## Build & release

- `pnpm build` runs `tsc --noEmit` and Vite. Vite uses `src/index.html` as the
  app entry and stages the bundled FlashRaw worker and SIMD binary from
  `lib/flashraw` into `public/lib/flashraw` automatically.
- `CI=true pnpm bundle:mac` builds `Photograph.app` and a DMG. Local builds are
  ad-hoc signed; a distributable release requires Developer ID signing and
  notarization.
- The Tauri shell registers Photograph as an alternate image viewer (not the
  default owner), delivers Open With file URLs through a queue drained at launch,
  and wires native menus (Undo/Redo routing respects text-field focus).

## Credits

Sample photos in the welcome screen: Natalia Blauth, Getty Images, Luigi Comba
and Unsplash. Bundled fonts: Archivo, Inter, Playfair Display, Courier Prime and
Caveat via Fontsource. UI icons: Lucide. Built with Tauri, React, Vite, Tailwind
CSS and UI SDK for React.
