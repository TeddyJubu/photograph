# Photograph — Build Plan

> Rebuilding **Vignette** as a native-feeling macOS desktop app named **Photograph**:
> Tauri v2 shell + React 19 + TypeScript engine port + beginner-first UI + local-only
> OpenUI generative co-editor. Based on the Vignette 2.0 plan and the code-level audit
> in `comment.md` (antigravity review), all of whose corrections are adopted below.

---

## 0. Hard Constraints (non-negotiable)

1. **App name is `Photograph`** — display name, window title, bundle id `com.photograph.app`.
2. **OpenUI is local-only. Never OpenUI Cloud.** No OpenUI Gateway, no `THESYS_API_KEY`,
   no `api.thesys.dev`, no `@openuidev/observability-cloud`, nothing routed through Thesys.
   The `@openuidev/*` packages are used purely as a local rendering library
   (Direct Provider mode: prompt built locally, rendering local, model called directly).
3. **No secrets in the app bundle, ever.** Model API keys are entered by the user,
   stored in macOS Keychain via Rust, and proxied by the Rust backend. Keys never enter
   JS, never enter logs, never enter the repo.
4. **Originals are never modified.** Edits are non-destructive recipes (`.vignette.json`
   sidecars + app library). "Nothing is uploaded" remains true unless the user explicitly
   invokes a cloud AI action — and that is labeled with a privacy badge.
5. **100% offline-capable.** No CDN fonts, no remote scripts, no network calls at startup.
6. **Engine is ported, not rewritten.** Legacy `index.html` behavior is preserved and
   gated by automated pixel-parity tests before any new UI replaces it.
7. **Image-generation API is future work (Phase 6)** — architecture must leave a clean
   extension slot, but nothing is built for it now.

---

## 1. Codebase Reality (verified against actual files)

| Fact | Detail |
|---|---|
| `index.html` | 9,005 lines / 4.31 MB, single file, zero type safety |
| **80.88% of size** | 5 embedded base64 JPEG sample photos (`SAMPLE_JPG`, L2227–2233, ~3.65 MB) — extract to static assets immediately |
| Real engine | **~1,800 lines (~141 KB)** of **WebGL2 / GLSL ES 3.00** shaders with 16-bit `RGBA16F` linear-light pipeline + OKLab math + Canvas 2D fallback |
| RAW pipeline | `lib/flashraw/` WASM (scalar 3.84 MB + SIMD 3.94 MB), lazy-loaded at L3986 via `new URL('lib/flashraw/', document.baseURI)` |
| Storage today | IndexedDB `lumens-library` v3 (stores: `photos`, `blobs`, `looks`, `folders`), localStorage `lumens.*`, File System Access API, `.vignette.json` sidecars; legacy `safelight` migration exists |
| AI today | `window.claude.use('sample')` (L8975) with 8 editor tools + 2-pass visual `[check]` (L7319–7455) — artifact-host provided, no API code in file |
| Local deterministic engines | `fixRecipe` (Auto-Enhance), `ruleVersions` (3 Versions), `lookTransfer` (Match a Vibe), `focusSharp` (sharpness cull), `growRegion` (Point-and-Say geodesic mask), `findHorizon` (auto-level), `embeddedJpegs` (RAW fast preview) |
| Other features to preserve | 10 Frame/Border/Date-stamp styles (`composeFrame` L5050), Live Folders + Sidecars (L6888), Replay Video timelapse (`exportReplay` L7946), Snapshots & Virtual Copies, Edit-as-a-Set carousel balancing, Match-a-Vibe, Point-and-Say, 25 looks (+11 legacy looks for migration), 10-mask `TEXTURE_2D_ARRAY`, Heal/Clone, HSL, 3-way grading |
| `thumb.png` | 1200×630 opaque RGB Open Graph banner — **unusable as an app icon**; needs a real 1024×1024 RGBA icon |
| Existing Simple mode | Already craft-heavy: on-photo 2D look steering, drag-on-photo light/color, tactile detent dials, Paint Light, one-tap Background Blur, Auto-level — **upgrade, don't replace** |

---

## 2. Stack

| Layer | Technology | Notes |
|---|---|---|
| Desktop shell | **Tauri v2** (macOS only for v1) | Dynamic Light/Dark Overlay titlebar, file associations, Dock drops |
| Package manager | **pnpm** | Clean peer-dep resolution |
| UI framework | **React 19 + TypeScript + Vite** | shadcn/ui natively targets React 19 |
| Styling | **Tailwind CSS 4** via `@tailwindcss/vite` | |
| Components | **shadcn/ui** | Decide Base UI (`@base-ui/react`, new default) vs Radix (`init -t vite --base radix`) at scaffold time; Base UI preferred (lighter, actively maintained) |
| Fonts | **`@fontsource-variable/*`** (Inter, Playfair Display, Caveat, Courier Prime, Archivo) | Bundled by Vite, zero network, zero FOUT |
| Editor engine | **Ported** from `index.html` → typed TS modules | WebGL2 + shaders extracted verbatim |
| RAW | `lib/flashraw/` unchanged in `public/lib/flashraw/` | SIMD-only, single worker |
| AI panel | **`@openuidev/lang-core` + `@openuidev/react-lang` + `@openuidev/react-headless`** | NO `@openuidev/react-ui`, NO `AgentInterface`, NO OpenUI CSS |
| Model access | Direct Provider via Rust proxy | Keychain BYOK + local Ollama/MLX |
| Tests | **Vitest + Playwright** headless parity harness | Golden-pixel RMSE/hash vs legacy `index.html` |

---

## 3. Architecture

```
Photograph/                          (repo root)
├─ index.html  lib/  thumb.png      legacy reference (kept read-only until parity gate passes)
├─ comment.md                       audit review (delete after plan is locked)
├─ src/                             React 19 + TS app
│  ├─ ui/                           shadcn/ui primitives + Photograph design system
│  ├─ features/
│  │   ├─ home/                     Welcome / Recent Edits / Linked Folders
│  │   ├─ editor/                   canvas host, Simple tabs, Pro sidebar, filmstrip
│  │   ├─ export/                   outcome-first export flow
│  │   ├─ ai/                       OpenUI drawer, photo component library, ChatLLM adapter
│  │   └─ settings/                 theme, Darkroom mat, AI providers, privacy
│  ├─ engine/
│  │   ├─ model/        recipe.ts (DEF, RANGE, sanitizeRecipe, base62 codec, history)
│  │   │                looks.ts  (25 looks + 11 legacy migration looks)
│  │   ├─ gl/           shaders/*.glsl (11 GLSL ES 3.00 files via Vite ?raw)
│  │   │                engine.ts (WebGL2 RGBA16F pipeline, EngineSession)
│  │   │                fallback2d.ts (CPU fallback)
│  │   ├─ math/         color.ts (OKLab, WB, LUT builder, splines, curves)
│  │   │                geometry.ts (homography, crop fit, auto-level)
│  │   ├─ analysis/     stats.ts (histogram, autoParams, sceneGuess, fixRecipe)
│  │   │                masks.ts (guided filter, sky/subject/skin masks, growRegion)
│  │   │                cull.ts  (Laplacian sharpness, survey/compare state machine)
│  │   │                transfer.ts (lookTransfer, set balancing)
│  │   ├─ raw/          decoder.ts (FlashRaw pool wrapper + embedded JPEG fast path)
│  │   │                flashraw.d.ts (hand-written types)
│  │   ├─ export/       tiler.ts, frames.ts, exif.ts, zip.ts, replay.ts
│  │   ├─ storage/      adapter.ts (TauriFS paths+sidecars | Web IDB fallback)
│  │   └─ ai/           tools.ts (8 editor tools), prompt.ts, local-fallbacks.ts
│  └─ styles/           tailwind entry, theme tokens
├─ src-tauri/                       Rust shell
│  ├─ src/              menu, RunEvent::Opened buffering, drag-drop, Keychain proxy,
│  │                    direct-provider HTTP proxy, file-assoc handling
│  └─ tauri.conf.json   window, bundle, fileAssociations, capabilities
├─ public/
│  ├─ lib/flashraw/                 SIMD wasm only (drop scalar: −3.84 MB)
│  └─ samples/*.webp                extracted SAMPLE_JPG assets (lazy-loaded)
└─ tests/parity/                    Vitest + Playwright golden-pixel suite
```

### Critical engine invariants
- **Break global singletons first.** Legacy `buildLut`, `renderTiled`, `runThumbJob`,
  `withPhoto()` mutate shared globals (`S.cur`, `P`, `lutKey`, `lutBuf`, `lastPipeKey`,
  `uploaded`, `__last`). Encapsulate in an `EngineSession` / per-render context before any
  React code runs — otherwise StrictMode double-effects and concurrent thumb/preview/export
  renders cause flicker, wrong LUTs, races.
- **Offscreen coordinate contract:** all offscreen FBO passes have `v = 0` at top
  (`UNPACK_FLIP_Y_WEBGL = false`); only the final screen pass `VS_VIEW` flips Y
  (legacy L1205–1210). Document + unit-test so masks/crops/brush/tiled export never invert.
- **WebGL context-loss recovery** preserved.

### Storage on desktop (Tauri)
- Store **filesystem paths** + lightweight metadata + cached thumbnails + `.vignette.json`
  sidecars — do NOT copy 50–100 MB RAW originals into IndexedDB (2× disk, WebKit quota risk).
- File bytes stream via `convertFileSrc` (`asset://localhost`) or Rust `ipc::Response` raw
  buffers (zero base64 IPC overhead).
- Keep IndexedDB adapter as browser fallback.
- **Slug migration chain:** `safelight` → `lumens` → `photograph` for localStorage keys,
  IndexedDB db name, and sidecar conventions, so existing libraries survive the rename.

### FlashRAW on macOS WKWebView
- Host in `public/lib/flashraw/`, load via runtime URL with `/* @vite-ignore */`
  (avoids Vite/Rollup crash on `browser.js`'s missing optional imports: `_threads.js`,
  `_gpu.js`, `_jxl.js`, `thread-worker.browser.js`).
- Always init `{ size: 1 }` + `{ threads: false }`: default pool spawns up to 4 workers and
  WASM linear memory never shrinks (`core.js:25–26`) → >1 GB retained → WKWebView Jetsam.
  Call `raw.close()` explicitly; transfer `ArrayBuffer`s with `{ transfer: true }`.
- Drop scalar `flashraw.wasm` (macOS 13.3+ WebKit always supports SIMD128).
- Do NOT fight COOP/COEP/`SharedArrayBuffer` — no `flashraw_simd_threads.wasm` ships, so
  threading buys nothing and breaks `asset://` CORP.
- **Fast-preview UX:** show `embeddedJpegs()` preview in <50 ms while `decodeRaw()` runs
  the dual-pass (`rgba8` + linear `f16`) demosaic in background, then swap seamlessly.
- Guard `loadJpegXl` (core.js:314–355) so unsupported JXL-compressed DNGs show a friendly
  message instead of Vite's SPA fallback HTML.

---

## 4. The 9 Verified Landmines (fix before Phase 1 code)

1. **Titlebar/theme contradiction** → `"titleBarStyle": "Overlay"`, `"hiddenTitle": true`
   (never `title: ""`), sync `getCurrentWindow().setTheme('light'|'dark')` with app theme,
   reserve 72–80 px left padding (`trafficLightPosition`), `data-tauri-drag-region`,
   capability `core:window:allow-start-dragging`.
2. **Tauri `dragDropEnabled`** (default true) silently blocks HTML5 `dragover`/`drop`.
   Keep it true and wire `getCurrentWebviewWindow().onDragDropEvent` (`over`/`drop`/`leave`)
   → real disk paths. Internal UI reordering uses pointer events, not HTML5 drag.
3. **macOS origin** is `tauri://localhost` in production (not `http://tauri.localhost`).
   Dock drops / "Open With" → `bundle.fileAssociations` + `RunEvent::Opened { urls }`
   in Rust: buffer URLs in managed state for cold launch until React mounts, emit for warm.
4. **Icon:** dedicated 1024×1024 RGBA PNG with macOS squircle margins for `tauri icon`
   (optionally Icon Composer `.icon` bundle for macOS 26 Tahoe; test with local Xcode).
5. **Replay codec:** legacy hardcodes `video/webm;codecs=vp9`; WKWebView `MediaRecorder`
   needs `video/mp4` (H.264). Feature-detect `video/mp4;codecs=avc1` → `video/mp4` →
   webm, set file extension accordingly.
6. **Color-neutral chrome:** never pure-white around the photo (simultaneous contrast skews
   perceived brightness/temperature). Canvas mat = strictly achromatic neutral grey,
   OKLCH chroma 0, lightness ~90–92% (Light) / ~14–16% (Dark), plus one-key **Darkroom Mat**
   toggle. Muted accents kept away from photo edge.
7. **Tailwind 4 layer order:** if any OpenUI CSS is ever imported, declare
   `@layer theme, base, openui, components, utilities;` before `@import "tailwindcss";`
   and use `@openuidev/react-ui/layered/styles/index.css` once. (Preferred: import none.)
8. **Dev CSP:** `@openuidev/react-lang` auto-loads devtools from `cdn.jsdelivr.net` in dev
   (allow in dev CSP only; stripped in prod). Guard FlashRAW JXL fallback (see above).
9. **Motion/a11y:** respect `prefers-reduced-motion` everywhere (UI transitions, hero look
   cycling, liquid-wipe) — another reason not to use `AgentInterface` (which ignores it).
   Keep `webglcontextlost` recovery.

---

## 5. Phases & Done Gates

### Phase 1 — Desktop & Build Foundation
React 19 + Vite + pnpm + Tailwind 4 (`@tailwindcss/vite`) + shadcn/ui; Tauri v2 dynamic
Light/Dark Overlay titlebar, proper icon, `@fontsource-variable/*`, `public/lib/flashraw/`
(SIMD-only, single worker), native `onDragDropEvent`, app renamed **Photograph**.
- [ ] App launches offline in <1 s
- [ ] Finder-drop a RAW + `⌘O` opens it; single-worker decode without OOM
- [ ] Light/Dark native chrome switches cleanly

### Phase 2 — Engine Extraction + Parity Harness
Split by the module map in §3; extract 3.65 MB base64 samples to lazy static assets;
eliminate shared mutable globals (`EngineSession`); Tauri file-path + sidecar storage
adapter; fix WKWebView `video/mp4` replay; slug migration `lumens`→`photograph`.
- [ ] Automated headless pixel-parity suite passes vs legacy `index.html` across looks,
      curves, masks, heal, crop, frames, RAW, export

### Phase 3 — Beginner-First UI + Progressive Pro
(see §6 for the full UX spec)
- [ ] New user can launch, drop a RAW/JPEG, enhance, crop, frame, compare before/after,
      and export in <30 s with zero jargon and zero internet

### Phase 4 — OpenUI Co-Editor (local-only)
(see §7)
- [ ] Streaming photo UI cards mutate WebGL2 live with zero round-trip
- [ ] Works with BYOK cloud models (Keychain) AND fully offline local models
- [ ] Zero secrets in JS bundle; zero Thesys/Gateway references anywhere in code or deps

### Phase 5 — macOS Distribution & Delight
`bundle.fileAssociations` + `RunEvent::Opened` (cold + warm), native menu bar
(⌘O Open, ⌘E Export, ⌘Z/⇧⌘Z, `\` before/after, ⌘0 fit, ⌘1 100%, P/X/1–5 culling,
⌘⇧C copy image), Reveal in Finder, Developer ID signing + notarized DMG + updater.
- [ ] Signed, notarized `.dmg` installs clean on a fresh Mac
- [ ] Dock drops work on cold start
- [ ] Full offline + RAW stress test passes

### Phase 6 — FUTURE ONLY (not built now): image generation
Clean extension slot: a second OpenUI tool/library + provider config entry in the AI
settings, routed through the same local Rust proxy. No scaffolding beyond the seam.

---

## 6. UX Spec — Beginner-First, Outcome-First

A beginner's three fears: *"Will I break my photo?"*, *"Which of 40 sliders first?"*,
*"Why does this feel like homework?"* — the UI answers all three.

### 6.1 First 30 seconds
- Sub-second launch (base64 samples extracted → instant welcome screen)
- Keep + refine `#invite` hero: one big **Open Photos** action (click / drag from Finder /
  paste ⌘V / link a folder) + calm live-preview hero + clickable samples
- Trust line: *"Non-destructive & private — your originals are never modified and never
  leave your Mac unless you ask AI."*
- **Never ask for an API key in onboarding.** Editor works fully without any AI setup;
  AI setup is prompted only on first AI-button click.
- Returning users: **Recent Edits** + **Linked Folders** cards alongside Import drop zone

### 6.2 Simple mode (default) — visual choices first, sliders second
- Top action bar: prominent **✨ Enhance** (local `fixRecipe`, <100 ms, animated wipe) with
  an **Intensity 0–100%** slider beneath it; **Three Versions** pill (*Natural · Warm · Moody*)
- **Looks** first: live-rendered film thumbnails of *their* photo, grouped by plain mood
  (*Everyday · Warm · Film · Crisp · B&W*); keep **2D on-photo Look Steering** (drag sideways
  = strength, up/down = mood) with gentle one-time tooltip; *"Match a vibe"* reference drop
- **Slider rules:**
  - Bipolar (Brightness, Warmth, Contrast…) → **center-zero −100…+100**, detent notch at 0,
    fill radiating from center, double-click resets, contextual gradient tracks
    (cool blue → warm amber for Warmth, dark → bright for Brightness)
  - Unipolar only → **0–100**: Enhance strength, Look intensity, Vignette, Grain, BG Blur
  - Numbers hidden until hover/drag
- **5 plain-English tabs:**
  1. **Looks** — thumbnails, steering, Match a vibe
  2. **Light** — Brighten, Contrast, Recover Highlights, Lift Shadows + drag-on-photo +
     *Paint Light* under "More"
  3. **Color** — Warmth, Vibrance, Richness + drag-on-color + WB eyedropper under "More"
  4. **Crop** — one-tap Auto-Level, Straighten dial with 0° detent, plain aspect chips
     (*Original · Square · Portrait 4:5 · Story 9:16 · Wide 16:9*), Rotate/Flip
  5. **Finish** — Sharpen, Vignette, Background Blur (one-tap local subject mask),
     Film Grain, Frames & Date Stamp (all 10 styles kept)
- **Before/After:** hold Compare or `Space`/`\` for original; toggleable split curtain
- **Safety net:** "Edited" pill + one-click undoable "Reset to Original"; clear ⌘Z/⇧⌘Z feedback

### 6.3 Progressive disclosure
- Inline **"More"** inside each tab reveals advanced controls *in place* (Whites, Blacks,
  Clarity, Dehaze, Tone Curve…) — no mode-switch shock
- **Pro mode is an expansion, never a separate app:** same recipe, same canvas, same
  language; reveals develop sidebar, Histogram, Masks (Sky/Subject/Brush/Linear/Radial/
  Luma/Color), HSL Mixer, 3-Way Grading, Heal/Clone, Cull/Compare/Survey, Snapshots
- **Indicator dots** on tabs / collapsed "More" with non-default edits; "Pro edits active"
  badge when in Simple mode

### 6.4 Export — outcome-first presets
*Quick Save (Best Quality)* · *Share/Social (4:5 Post, 9:16 Story, Seamless Carousel)* ·
*High-Res Print* · *Before/After Pair* · *Edit Replay Video (MP4)*.
JPEG/WebP quality, max megapixels, EXIF stripping, watermark → under "Advanced export options".

### 6.5 Native macOS ergonomics
⌘O Open · ⌘E Export · ⌘Z/⇧⌘Z Undo/Redo · `\` Before/After · ⌘0 Fit · ⌘1 100% ·
P/X/1–5 Cull · Reveal Original in Finder · native save sheet · Drag-out + Copy Image (⌘⇧C).

---

## 7. AI — Local-Only OpenUI Co-Editor (Phase 4)

### 7.1 Packages & rendering
- Use **`@openuidev/lang-core`** (`generateSystemPrompt({ library, promptOptions })` —
  **without** `cloud: true`), **`@openuidev/react-lang`** (`defineComponent`, `createLibrary`,
  `<Renderer response library isStreaming onAction />`, `defineAction`, `useTriggerAction`),
  optionally **`@openuidev/react-headless`** for thread state.
- **Do NOT use** `@openuidev/react-ui`, `AgentInterface`, or any OpenUI stylesheet:
  it is a full-page chat shell with text-only composer, hardcoded English, ignores
  reduced-motion, mobile-breaks <768px, ~25 heavy deps (d3/katex/remark/highlighter).
- Build the compact right-side drawer, inline critique cards, and cull badges with our own
  shadcn/ui primitives + `<Renderer />`. Custom photo-aware composer (attaches image + context).

### 7.2 Two-tier AI
- **Tier 0 — Instant, offline, $0 (never routed through an LLM):** Auto-Enhance (`fixRecipe`),
  3 Versions (`ruleVersions`), Match-a-Vibe (`lookTransfer`), Sharpness Culling (`focusSharp`),
  Point-and-Say (`growRegion`), Auto-Level (`findHorizon`).
- **Tier 1 — Vision/language AI (OpenUI-rendered):** natural-language retouching
  ("warm the shadows, make the red jacket pop"), Critique Cards, semantic culling
  ("eyes closed?", "best expression"), preset naming, alt-text/captions, reference-look
  refinement.

### 7.3 Providers — Direct Provider mode only (local-only constraint)
1. **User's own API key** (Anthropic / OpenAI / Google): entered in app settings, stored in
   **macOS Keychain** via Rust `keyring`, requests proxied by Rust (reqwest). Zero middleman.
2. **100% offline local vision models** via Ollama / Apple MLX / LM Studio on `localhost`.
   Zero data leaves the Mac.
- **No OpenUI Gateway path, no `THESYS_API_KEY`, no `api.thesys.dev`** — not even as an
  optional toggle. If a user asks for Gateway later, that is a separate decision.
- Bonus of Direct mode: reactive `$variables` (`useStateField`) + `Query()`/`Mutation()`
  bindings work (Gateway cloud prompt omits them).

### 7.4 Multimodal adapter & interactivity
- Lightweight custom `ChatLLM` adapter (not `fetchLLM`): attaches fresh **768 px JPEG canvas
  snapshot + recipe-diff JSON** per request without persisting base64 in thread history.
  If using `openAIMessageFormat`, image parts use `type: "binary"` (converted to `image_url`).
- Wire `defineAction` + `useTriggerAction()` + `<Renderer onAction>` AND wrap live editor
  sliders/toggles in `defineComponent`: hovering a critique card previews on the WebGL2
  canvas; dragging an AI-suggested slider updates at **60 fps locally, zero round-trip**;
  clicking Apply commits as a single Undo entry ("AI: Warm sunset lift") with inline Undo.
- **Custom photo component library** (`vignettePhotoLibrary` → `photographLibrary`):
  `PhotoCard`, `CritiqueCard`, `AdjustmentSuggestion`, `PresetCard`, `CullBadge` etc.

### 7.5 AI UX
- Quick-action chips above input: *"Why does this look flat?"*, *"Make the subject pop"*,
  *"Fix harsh sky"*, *"Pick my sharpest shots"*, *"Give me 3 vibes"*
- **Point and Say:** click anything in the photo → `growRegion()` highlights mask <50 ms →
  AI applies targeted mask adjustments
- **Privacy indicator:** tiny badge whenever a downscaled preview goes to an external
  provider vs. *"Local model — stays on your Mac"*
- Inline critique cards + cull/compare opinion badges rendered outside the drawer via the
  same `<Renderer />`

---

## 8. Distribution (Phase 5)
- Apple Developer Program membership required for Developer ID + notarization
- Tauri macOS bundle config: `signingIdentity`, notarytool credentials
- Signed, notarized `.dmg` (drag-to-Applications layout) via `tauri build`
- Tauri updater plugin with signed static update feed (e.g. GitHub Pages)
- Two user-supplied inputs at this phase: Apple Developer credentials, updater feed location

---

## 9. Immediate Housekeeping
- [ ] Delete `comment.md` once this plan is in effect (its content is fully absorbed above)
- [ ] Rename references Vignette → Photograph in new code; keep legacy `lumens`/`safelight`
      strings only in migration code and sidecar-compat readers
