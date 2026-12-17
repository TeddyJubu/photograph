# Photograph

Photograph is a local, non-destructive macOS photo editor following the
[build plan](plan.md). The original editor is still available at the repository
root. Vite uses `src/index.html` instead, so the legacy editor and its decoder
remain the reference for the engine port.

## Run

Use macOS 13.3+, Xcode Command Line Tools, Rust stable, Node.js 24 and pnpm
(version pinned in `package.json`).

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

`pnpm dev` runs the browser version without the native picker and Finder
integration. `pnpm tauri build` creates a local app at
`src-tauri/target/release/bundle/macos/Photograph.app`. `CI=true pnpm bundle:mac`
also creates a DMG in the sibling `dmg` directory. Without Developer ID signing
and notarization this is a local test build, not a distributable release.

Open a sample, drop photos into the window, paste, or use Command-O.
Left/right arrows step through a selection, D toggles the darkroom mat,
and Escape returns home. Files are read on demand. Use Enhance or Three
Versions to start, then refine Looks, Light, Color, Crop and Finish. Drag on
a photo with a look applied to change strength horizontally or mood vertically.
Hold Compare, Space or `\` to see the original grade through the current
crop. Use Pro for local masks, retouching and color controls. Command-Z and
Shift-Command-Z move through history. Command-E opens Export.
Command-Shift-C copies the current edit as a PNG (up to a 2560 px working
edge before framing). Command-Shift-R reveals a disk original in Finder.
Photograph registers as an alternate viewer, not the default owner of photos.
Open With delivers file URLs through a queue that the editor drains on launch.

Check for Updates is manual only. Local builds without a compile-time
`PHOTOGRAPH_UPDATE_PUBLIC_KEY` do not contact an update server. For release
builds configure the public key, enable Tauri `bundle.createUpdaterArtifacts`,
and sign the artifacts with the matching private key outside the repo. The
updater expects a signed-version artifact referenced by `latest.json` on
this repository's latest GitHub release. A DMG alone is not an update feed.

Edits, ratings and thumbnails are stored locally. The desktop library keeps
paths, not copies of imported files. Reopen an original with the system picker
if the OS requires permission after a restart. Save sidecar writes a portable
`.vignette.json` beside an authorized original only on request. Opening a photo
uses the library first, then an adjacent sidecar. File > Load Sidecar imports
an external recipe as an undoable edit without changing the local rating or
flag. Replacing an existing sidecar requires confirmation. Browser imports
and pathless desktop pastes may store the original in IndexedDB.
Same-origin `safelight` and `lumens` libraries are
read non-destructively, retaining the original databases for photo bytes.
Do not clear site data if the browser holds your only copy.

The UI uses [UI SDK for React](https://ui-sdk.dev/docs/react/components).
The native [dialog](https://v2.tauri.app/plugin/dialog/) and
[file system](https://v2.tauri.app/plugin/file-system/) plugins handle local reads.
Vite stages the bundled FlashRaw worker and SIMD binary from `lib/flashraw`
into `public/lib/flashraw` automatically. Preview and export use separate
engine sessions. Accepted RAW fits use scene-linear data on capable GPUs.

## Optional assistant

Choose **Suggest adjustments offline** for a rule-based suggestion that needs
no model. Preview and edit the card before applying it as one undoable step.
Point and Say limits the suggestion to a selected object.

The desktop Send button explicitly requests a model response. For offline
use, run an OpenAI-compatible vision model locally with Ollama (11434),
LM Studio (1234) or MLX (8080). Photograph uses loopback addresses; configure
the server itself to run inference locally. Alternatively choose OpenAI,
Anthropic or Google and save your own key to the macOS Keychain. Sending
shares the prompt, a JPEG preview up to 768 px, and numeric edit context
with that provider. No request is made on startup. The model cannot write
files or apply edits. Only validated cards are shown; small models may
return unsupported output. No chat history is stored.

## Verify

```sh
pnpm test
pnpm exec playwright install webkit
pnpm test:parity
pnpm test:webkit
pnpm test:stress
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

The WebKit tests run against the production frontend. `tests/fixtures/ramp.dng`
is a synthetic 192 x 128 uncompressed RGGB brightness ramp, not a camera photo.
`test:stress` generates a 6000 x 4000 synthetic DNG in memory, checks decoded
dimensions, non-flat pixels and Enhance, then returns to the library.
For native timing, launch a new instance of the packaged executable with
`PHOTOGRAPH_LAUNCH_PROBE=home` (or `photo` when opening a file). The test
instance prints the elapsed time from Rust main to a frontend animation frame
after mounting the home screen or rendering the image, and exits. This is
not a measure of OS launch overhead or a guarantee of a cold filesystem cache.
For the native checks, launch the packaged app offline, switch both themes,
and open full-size camera RAWs with Finder drop and Command-O. Check cold launch
time and memory across repeated opens before marking Phase 1 complete.

## Phase 2: Engine parity

`pnpm test:parity` runs just the engine comparisons; `pnpm test:webkit` includes
them alongside the viewer tests. Both build the frontend first. After installing
dependencies and WebKit, the tests need no internet connection.

`tests/parity/` exposes the original render functions in a memory-only copy
of the root `index.html` instead of booting its UI. WebKit runs that code
and a separate Vite bundle of the TypeScript port on the same source pixels.
The fixtures use a tracked WebP thumbnail, generated ramps and the synthetic
DNG, not local JPEGs. Pixel comparisons require every RGBA byte to match.

`EngineSession` borrows a bitmap and optional scene-linear RAW buffer and owns
its recipe, tone LUT and GPU resources. `render2D` runs the reduced Canvas fallback; its tests
seed grain and compare both before and after frames. `renderGL` runs a full
offscreen WebGL2 pass and returns top-row-first RGBA8 bytes, like `readFinal`.
Offscreen `v = 0` is the top; only the screen vertex shader flips Y. Alpha
contains mask selection weight, not display opacity. Call `dispose()` when
finished. After context loss the session can render again once WebGL signals
restoration, without reopening the original.

The GPU suite requires WebGL2 with renderable RGBA16F targets. It checks both
linear-light `gl16` and forced encoded `gl8` against the corresponding legacy
mode, never a CPU substitute. Cases include looks, curves, HSL and grading,
perspective, lens corrections, noise reduction, sharpening, masks, heal/clone,
finishing effects, resize and interleaved sessions. Exact matches in the same
WebKit runtime do not guarantee identical rounding across GPU drivers.

### RAW development

`developRaw(bytes, signal, { maxTex, long, eightBit })` uses a single local
FlashRaw worker. It transfers the input buffer, so pass a copy if you need
the bytes again. `long` requests a working size; omit it for full resolution
within the texture limit. Set `eightBit: true` for a display-only decode.
Otherwise the decoder fits a base curve to the camera rendering and checks
it against held-out samples. Failed fits fall back to the display bitmap.

Pass `sourceOfDecoded(decoded, limit)` to `EngineSession`. In `gl16`, an
accepted fit preserves highlight detail above white. Check `session.rawActive`
after rendering: `gl8` and failed sensor uploads use the bitmap instead.
Keep both inputs alive for context restoration and close `decoded.bitmap`
after disposing the last session.

WebKit compares the DNG sensor samples, fit and edited output with the legacy
decoder. Synthetic sensor frames cover EXIF orientations 1-8, downsampling
and highlight recovery. These tests do not measure full-size camera RAW
memory use or cold launch time.

### Automatic masks

`session.detectMask('sky' | 'subject' | 'skin')` returns coverage and a fresh
768 x 768 raster without changing the recipe. It reads the uncropped WebGL
source, including the developed sensor texture when RAW is active. Detection
and edge refinement run locally without a model download or network request.

`session.addAutoMask(kind)` appends a mask or returns `null` if the selection
is too small or the recipe already has ten masks. `background` uses the
inverted subject with blur set to 55. Skin always becomes a refined brush;
pass `{ refine: true }` for the same editable result with sky or subject.
`setMaskEdge(mask, shift, feather)` recalculates from the original mask base.

`session.selectObject(u, v)` takes normalized **output** coordinates and
accounts for crop and rotation. For multiple seeds or boxes, `growRegion`
takes normalized **source** coordinates. Both use a top-left origin.

WebKit compares the generated masks, region grids and edited RGBA output
against the legacy editor in both GPU modes. Fixtures include a synthetic
scene, a flat rejection case and the tracked portrait WebP. The RAW test
also checks subject detection after context restoration.

### Export and replay

`renderExport(source, recipe, options)` expects the decoded original, not a
preview. It snapshots edits, renders overlapping 1536px tiles in a separate
session and returns the encoded blob, format and dimensions. It supports
frames, date stamps, text, comparison layouts, Post and Story. WebKit may
encode PNG instead of WebP; use the returned format for the filename.
JPEG metadata is rebuilt from selected camera fields, never GPS. Set
`exif: false` to omit it. `exportReplay` prefers MP4 and falls back to WebM
when supported. Both operations accept an abort signal.

`saveCopy` uses a native save sheet and exclusive file creation on desktop.
Choose a new name: existing files and symlinks are never replaced. Browser
builds use the browser download manager.
