---
name: photograph-photo-editor
description: >-
  Edit, color grade, retouch, crop, mask, enhance, cull, batch-match, and export
  photographs through a disciplined, visually inspected iterative loop. Use
  whenever the user asks to edit or improve a photo, grade color, retouch skin
  or blemishes, mask a subject or sky, fix lighting, sharpen or denoise, crop or
  straighten, apply a film look, sync a series, or deliver exports — especially
  with Photograph, `.vignette.json` sidecars, or the bundled Photograph CLI and
  Knowledge Base.
---

# Photograph Photo Editor

An installable agent skill for editing photographs with the Photograph engine
and CLI: every edit is a **non-destructive recipe** (JSON) applied to an
untouched original, and every pass is **rendered and looked at** first.

## Progressive disclosure map

Load only what the current task needs:

| File | Use it for |
| --- | --- |
| [references/photograph-engine.md](./references/photograph-engine.md) | Exact pipeline order, Recipe v2 schema, all global sliders, all 28 Looks + family/mood deltas, masks/groups, spots, geometry, frames, export |
| [references/pass-playbook.md](./references/pass-playbook.md) | Pass index + shared guide; load only [references/passes/pass-<N>.md](./references/passes/) for the current pass |
| [references/genre-workflows.md](./references/genre-workflows.md) | Genre index; load only the relevant file under [references/genres/](./references/genres/) |
| [references/aesthetics-and-ethics.md](./references/aesthetics-and-ethics.md) | What makes a photograph beautiful (T-008), consent/disclosure/ethics, capability boundary matrix, research gaps |
| [references/in-app-assistant.md](./references/in-app-assistant.md) | Compact pass guide bundled into the Photograph app's built-in assistant system prompt (keep it short; it ships with every request) |
| [references/database-index.md](./references/database-index.md) | Map of the 217-entry Knowledge Base: topics, categories, IDs |
| [scripts/photograph_cli.mjs](./scripts/photograph_cli.mjs) | Inspect, render, auto-mask, match-vibe, validate, export, save-sidecar |
| [scripts/query_kb.py](./scripts/query_kb.py) | Query the SQLite Knowledge Base by entry, pass, mistake, topic, gap |
| [scripts/install.sh](./scripts/install.sh) | Install this skill into Antigravity, workspace, Claude, Codex, or any directory |

## Core operating principle

**One major editing domain per iteration. Never stack geometry, tone, masks,
and a look into one blind mega-edit.**

Every pass runs the same mandatory closed loop:

```
Inspect (visual + telemetry)
  -> Hypothesize one bounded delta
  -> Apply to recipe JSON
  -> Render via photograph_cli.mjs
  -> Visually inspect rendered preview (.jpg) + telemetry
  -> Pass Gate
       PASS  -> advance to next pass
       FAIL  -> adjust and retry (max 2-3 attempts), or roll back to last good recipe
```

Rules that make the loop work:

1. **Inspect first, always.** Open the rendered preview; check focal point,
   clipping, color, edges, and distractions at fit view and at 100% crops.
2. **Bound every delta.** One domain and one knob's worth of intent per attempt
   (e.g. "lift shadows +25", not "fix exposure and grade"). Two changes = two
   iterations.
3. **Keep a last-good checkpoint.** Copy the recipe JSON before each attempt;
   if an attempt degrades the image (halo, plastic skin, color break, crushed
   shadows, broken mask edge), roll back immediately — never build on a
   regression.
4. **Never fabricate feedback.** No render + look = pass not done. Telemetry
   (`inspect`) supports judgment; it does not replace it.
5. **The original is sacred.** Never overwrite or re-encode the original.
   Edits live only in recipe JSON and `.vignette.json` sidecars.

### Pass Gate (apply before advancing)

A pass passes only when: the intended change is visible at fit view; **no new
defect** appeared (halo, banding, blown highlights, clipped blacks, color cast,
plastic texture, jagged mask edge, keystone error); the change serves the
Pass-0 intent (not just "more contrast"); telemetry agrees (clipping is
intentional, white balance plausible, histogram matches the intended key); and
the rendered preview was actually inspected.

If two attempts fail, stop pushing that slider, roll back to the checkpoint,
and change approach (mask instead of global, curve instead of contrast,
different mask type) — or accept the current state and note the limitation.

## The 10-pass iterative workflow

Run passes in order. Small edits can skip passes that do not apply, but never
skip Pass 0, Pass 8, or Pass 9. Full per-pass recipes and failure tables live in
[references/pass-playbook.md](./references/pass-playbook.md) (index; open only
[references/passes/pass-<N>.md](./references/passes/) for the current pass and
[00-shared.md](./references/passes/00-shared.md) for the shared CLI, telemetry
glossary, pipeline order and key map).

### Pass 0 — Triage, Intent, Ethics

- **Goal:** Decide what the photo is for, what it should say, and what must
  not change.
- **Do:**
  - Read the image (and `inspect` telemetry: dimensions, clipping, percentiles,
    neutral balance, scene guess; add `--masks` only when you need sky/subject/skin
    coverage numbers).
  - Write a one-sentence intent: subject, mood, destination (print, post,
    story, portfolio, client proof), and the single most important fix.
  - Classify use: creative / commercial / documentary / editorial. Check
    consent and disclosure obligations before retouching people
    ([aesthetics-and-ethics.md](./references/aesthetics-and-ethics.md)).
  - Check capability limits: if the request needs HDR merge, focus stacking,
    panorama stitch, Liquify, frequency separation, Generative Fill, or CMYK
    soft-proof, say so and agree on a workaround or external step.
- **Exit:** Intent sentence, target look, protected elements (identity,
  documentary content, brand colors), and pass plan are written down.

### Pass 1 — Geometry, Framing, Optics

- **Goal:** Correct framing and optical errors before any tone/color work.
- **Do:** Straighten with `geo.angle` (±45°) or auto-level suggestion; crop with
  `geo.crop` `[x,y,w,h]` using `fitCrop` logic so corners stay inside the source;
  set `geo.aspect` (`1:1`, `4:5`, `5:4`, `3:2`, `2:3`, `16:9`, `9:16`, `free`,
  `orig`); fix vertical/horizontal keystone with `perspV`/`perspH` (±100);
  rotate 90° with `geo.rot` (0–3) or flip (`flipH`/`flipV`); correct lens
  distortion (`lensDist`), lens vignetting (`lensVig`), chromatic aberration
  (`ca`), and purple/green fringing (`defringeP`, `defringeG`).
- **Inspect:** Horizon level, crop margins, subject placement, corners for
  dead space or clipped limbs, no blank/transparent edges after rotation.
- **Exit:** No geometric or optical defect remains; crop serves the focal point.

### Pass 2 — Foundation Lighting and Tone

- **Goal:** Correct global exposure and tonal structure; no color work yet.
- **Do:** Set `exposure` (±5 EV) for the key subject; recover `highlights`
  (negative) and lift `shadows` (positive); set black/white points with
  `blacks`/`whites`; shape midtone contrast with `contrast`; use parametric
  curve (`pcSh`, `pcDa`, `pcLi`, `pcHi`, `pcS1..S3`) or `curve.rgb` only if
  sliders are not enough. Keep the intended key — do not force every histogram
  to both ends.
- **Inspect:** Histogram, clipping preview (`--clip`), shadow detail, highlight
  rolloff, midtone placement, face/subject brightness.
- **Exit:** Tonal range matches intent; no unintended clipping; no flat haze.

### Pass 3 — White Balance and Color Correction

- **Goal:** Make neutrals believable and skin plausible before creative color.
- **Do:** Set `temp` (blue–yellow) and `tint` (green–magenta) from known
  neutrals or memory color; use `inspect` neutral balance as a clue, not an
  oracle. Fix mixed-light casts locally later with masks if needed. Do not
  neutralize a cast that carries the scene's mood (twilight, tungsten, golden
  hour).
- **Inspect:** Neutral greys/whites, skin hue, sky color, foliage color, any
  residual green/magenta cast.
- **Exit:** Color casts are either corrected or deliberately preserved.

### Pass 4 — Masking, Local Lighting, Focus Separation

- **Goal:** Direct the eye with local light and depth; keep global edits clean.
- **Do:** Add masks (max **10 slots total** including boolean components):
  `sky`, `subject`, `background`, `skin`, `object` (via `--point u,v`),
  `brush`, `linear`, `radial`, `lum`, `color`, or `layer` adjustment layers.
  Combine with `add`/`sub`/`int` and `groupInvert`. Use `--refine` and
  `edgeShift` (±50) / `edgeFeather` (0–100) on raster masks. Apply local
  `MaskAdj` fields only (16 fields; **no vibrance, curve, HSL, or grade**).
  Typical moves: subject exposure +0.15–0.5, sky exposure −0.15–−0.4 +
  dehaze 10–20, background blur 30–60, radial dodge/burn ±0.1–0.3 EV. Use
  `inspect --masks` if you want sky/subject/skin coverage telemetry first.
- **Inspect:** `--mask-overlay <idx:ruby|bw|outline>` and `--overlay-out` PNG;
  check edges at 100%, no halos, no spill onto the wrong region, boolean
  combinations behave as expected.
- **Exit:** Subject/ground separation and local light read naturally; mask
  edges are clean and every mask earns its slot.

### Pass 5 — Cleanup and Subject Retouching

- **Goal:** Remove transient distractions and refine the subject without
  changing identity or documentary content.
- **Do:** Use `spots` (max **48**) for dust, sensor spots, small blemishes, or
  simple distractions: `g` tone-matched heal (default) or `c: 1` hard clone;
  place source offset `dx`,`dy` on matching texture. Use soft masks with
  `texture`, `clarity`, `noise`, `blur`, `sharpen` for skin/background
  refinement. No Liquify, body reshaping, or generative fill — Photograph does
  not have them.
- **Inspect:** 100% crop of each spot (repeating texture, blur mismatch,
  tone mismatch), skin texture preserved (not plastic), eyes/hair detail
  intact, no halos around healed areas.
- **Exit:** Distractions gone; subject looks natural and still like themselves.

### Pass 6 — Color Grading, HSL, and Looks

- **Goal:** Give the image its deliberate palette and mood.
- **Do:** Shape color with `hsl` 8 bands (centers 28/58/100/142/196/256/304/
  340: red, orange, yellow, green, aqua, blue, purple, magenta; hue ±100 =
  ±36°, sat, lum); `grade` three-way wheels (shadows/mid/highlights hue, sat
  0–100, lum ±100, `blend`, `balance`); `curve.r/g/b`; `saturation`/`vibrance`;
  or a built-in Look (`look` + `lookAmt` 0–100, default 70; `lookMood` ±100).
  **Check the Look's built-in `adj` + family `FAM_ADJ` + `fx` first** — Looks
  already add contrast, temp, grain, and vignette (see engine reference table)
  so do not double-push those sliders. Look curves/matrix/HSL are applied
  automatically and scale with `lookAmt`.
- **Inspect:** Palette coherence vs accent, skin hue under the Look (engine
  protects skin hue, but check), saturation rolloff, shadow/highlight color
  cast, consistency with Pass 0 intent.
- **Exit:** Color supports the subject and mood; no channel clipping or
  unnatural skin; no look stacked on look.

### Pass 7 — Detail, Noise, Sharpness, Finishing

- **Goal:** Final texture, sharpness, and analog/optical finish at output size.
- **Do:** Noise: `nr` (luma) and `nrColor` (chroma); sharpen: `sharpen`
  (0–150), `sharpRadius` (0.5–3), `sharpDetail` (0–100), `sharpMask` (0–100);
  finish: post-crop `vignette`/`vigMid`/`vigRound`/`vigFeather`, `grain`/
  `grainSize`/`grainRough`, `halation`, `bloom`, `diffuse`, `glow`, `leak`/
  `leakType`/`leakRot`/`leakMode`, `dust`/`scratches`/`fxSeed`, `tilt`/
  `tiltPos`/`tiltWidth`/`tiltAngle`, `motion`/`motionAngle`.
- **Inspect:** 100% crop for noise/sharpening halos; grain at delivery size;
  vignette not crushing corners; effects do not hide geometry or edge errors.
- **Exit:** Detail reads crisp without halos; grain/effects are subtle and
  intentional; 100% and fit view both hold up.

### Pass 8 — Holistic Aesthetic QA, Before/After, Series Sync

- **Goal:** Judge the whole picture, not the slider stack.
- **Do:** Step back and run the T-008 checklist: focal point, hierarchy,
  figure-ground, lighting direction, tonal range, color harmony vs accent,
  story/emotion, processing fluency, and the intended audience's reading.
  Render a before/after with `--pair` or `--split` (and compare `--clip`).
  For a series, match all photos to the anchor frame (see batch workflow).
- **Inspect:** Thumbnail test (what do you notice first?), 100% detail,
  before/after honesty, consistency across the series, no accidental drift.
- **Exit:** The edit survives fresh eyes; any remaining weakness is either
  fixed in a bounded mini-loop or accepted and documented.

### Pass 9 — Sidecar Save and Output Delivery

- **Goal:** Persist the recipe and deliver files that match destination specs.
- **Do:** `validate` the recipe; save portable sidecar with `save-sidecar`
  (`<photo>.vignette.json`, app `Photograph`, v2, ≤24 MB) when the user wants
  non-destructive edits preserved. Export with `export`: `--fmt jpg|png|webp`,
  `--q` (default 92), `--long <px>`, `--sharp 0..3` (output sharpening),
  `--target post|story` (1080×1350 / 1080×1920), `--layout pair|split`,
  `--no-exif` (strips EXIF), `--no-frame`. Default exports strip GPS because
  EXIF is rebuilt from camera fields only. WebP export requires a browser engine
  that can encode WebP; WebKit cannot, so the CLI fails clearly instead of
  writing mislabeled PNG bytes — use `--fmt jpg` or `--fmt png`.
- **Inspect:** Open the exported file, check dimensions, size, color, sharpening,
  frame/text, and that the original is untouched. Report what changed.
- **Exit:** Export inspected and delivered; recipe/sidecar saved or handed back;
  final summary states what was done and any limitations.

## Multi-photo batch workflow

1. **Group by lighting.** Sort the set into lighting groups (same location,
   light direction, and white balance). Each group gets its own **anchor
   frame** — the cleanest, most representative photo.
2. **Edit the anchor first** through Passes 0–8. Save its recipe as the group
   reference. Never batch-edit an unedited group.
3. **Match each other frame to the anchor:**
   - Use `match-vibe <anchor> <target> --recipe <target-recipe> --out-recipe
     <out>` to transfer tone curve, three-way grade, saturation, HSL bends,
     grain, and vignette (it merges develop keys only; geometry, masks, spots,
     frame, and text are kept).
   - Then apply the anchor's recipe selectively where the scene structure
     matches: crop/aspect, lens corrections, mask layout only if the subject
     sits in the same region, and Look choice. Re-check exposure/WB per frame —
     `match-vibe` is a starting point, not a substitute for looking.
4. **Verify every frame individually.** Render each output; check faces, sky,
   white balance, crop edges, and mask fit. Fix outliers with a bounded pass
   rather than dragging the whole group.
5. **Context hygiene when inspecting many images:** keep a compact per-frame
   ledger (file, group, anchor?, recipe path, status, issue) instead of carrying
   every image description in context. Inspect one frame at a time, summarize
   findings into the ledger, and reopen PNGs only when a check is needed. Never
   assume a sibling frame looks like the anchor.
6. **Deliver consistently:** same export spec per destination, consistent
   naming, one before/after sheet per group if requested.

## Hard Photograph engine guardrails

- **Non-destructive only.** Originals are never modified. All edits are recipe
  JSON; portable sidecars are `<photo>.vignette.json` (`app: "Photograph"`,
  `v: 2`, ≤24 MB, masks stored as base64 768×768 rasters).
- **10-mask slot budget.** `MAX_MASKS = 10` counts every mask **and** every
  boolean component (`add`/`sub`/`int`). The 11th is dropped. Plan slots
  before adding masks; reuse or combine.
- **`MaskAdj` has 16 fields only:** `exposure` (`[-4, 4]`, narrower than global `[-5, 5]`), `contrast`, `highlights`,
  `shadows`, `whites`, `blacks`, `temp`, `tint`, `hue`, `saturation`,
  `texture`, `clarity`, `dehaze`, `sharpen`, `noise` (`[0, 100]`), `blur` (`[0, 100]`) — **no local
  vibrance, curve, HSL, grade, or look**. Use `saturation`/`hue` locally, or a
  `type: "layer"` adjustment layer for local tone with boolean components.
- **In-app assistant contract:** Sends an EXIF-free preview (up to `1280 px`),
  privacy-safe telemetry (percentiles, clipping, WB clues, scene flags, detector
  coverages, active built-in look, geometry, mask counts/types only — never EXIF,
  paths, mask names, or text content), and bounded multi-turn history to the
  classify and propose calls. Cards carry global slider deltas plus at most one
  `tool`: a `mask` (`sky`, `subject`, `background`, `skin`), a built-in `look`,
  or a relative `crop`. Edits are reviewed against a before/after preview before
  they are shown.
- **48-spot cap.** `MAX_SPOTS = 48` heal/clone spots, applied in source space
  before noise reduction. No generative removal.
- **Looks are additive, not presets.** `lookAmt` scales the Look's `adj`,
  family `FAM_ADJ`, `fx`, tone tints, curves/matrix/HSL/sat; `lookMood` adds
  `MOODS` deltas. Check the Look table before manually adding contrast/temp/
  grain/vignette. Mono Looks stay monochrome at any nonzero `lookAmt`.
- **Vignette is post-crop.** Applied in `fs-fin` after develop, so it follows the cropped frame, not the original.
- **RAW vs JPEG.** RAW develops through `fs-rawdev` only in `gl16` (RGBA16F)
  mode; in `gl8` fallback or for JPEG/PNG/WebP the decoded bitmap is used.
  Do not promise RAW highlight recovery beyond what the file actually holds;
  check clipping visually. RAW `uHi = 64` keeps highlights above display white
  until filmic shoulder; bitmap `uHi = 1`.
- **No fabricated features.** No Liquify, body reshaping, Generative
  Fill/expand, sky replacement, HDR bracket merge, focus stacking, panorama
  stitching, frequency separation, AI upscaling, C2PA signing, or CMYK/ICC
  soft-proof. Say so and use the workarounds in
  [references/aesthetics-and-ethics.md](./references/aesthetics-and-ethics.md)
  or an external tool.
- **Sidecar ownership.** Save only next to a supported regular non-symlink
  photo; never overwrite an unrecognized sidecar; legacy suffixes
  (`.photograph.json`, `.brightloom.json`, `.lumens.json`, `.safelight.json`)
  are read-only fallbacks.
- **Evidence honesty.** The KB records its gaps; do not present slider values,
  beauty rules, or color-emotion claims as universal facts.

## CLI quick reference

All commands accept `--photograph-dir <dir>` when the Photograph repo is not
discoverable from the skill location. Browser commands auto-start and reuse a
persistent, token-authenticated, idle-exiting session daemon that keeps one
browser/page and up to 3 decoded photos warm (the first call pays startup; later
calls skip browser launch and re-decode). Use `--no-session` to disable it and
`session status|start|stop` to inspect or stop it.

```bash
# Inspect telemetry and image facts (--masks adds sky/subject/skin coverages)
node scripts/photograph_cli.mjs inspect <photo> [--recipe <file>] [--out-dir <dir>] [--long 1280] [--masks] [--photograph-dir <dir>]
# Render a preview (prefer .jpg: ~5x faster / ~6x smaller than PNG; PNG for lossless crops/overlays)
node scripts/photograph_cli.mjs render <photo> --recipe <file> --out <preview.jpg> \
  [--long 1280] [--clip] [--mask-overlay <idx:ruby|bw|outline>] [--pair] [--split] \
  [--crop-100 <u,v[,size]>] [--photograph-dir <dir>]
# Add an automatic or clicked mask to a recipe
node scripts/photograph_cli.mjs auto-mask <photo> --recipe <file> \
  --kind <sky|subject|skin|background|object> [--point <u,v>] [--refine] \
  [--edge-shift <-50..50>] [--edge-feather <0..100>] [--op <add|sub|int>] \
  [--group <headIdx>] [--name <label>] --out-recipe <file> [--overlay-out <mask.png>] [--photograph-dir <dir>]
# Transfer tone/color/grain/vignette from a reference photo
node scripts/photograph_cli.mjs match-vibe <ref-photo> <target-photo> [--recipe <file>] --out-recipe <file> [--photograph-dir <dir>]
# Validate and save a recipe
node scripts/photograph_cli.mjs validate <recipe.json> [--photograph-dir <dir>]
node scripts/photograph_cli.mjs save-sidecar <photo> --recipe <file> [--force]
# Export final files
node scripts/photograph_cli.mjs export <photo> --recipe <file> --out <file> \
  [--fmt jpg|png|webp] [--q 92] [--long <px>] [--sharp 0|1|2|3] \
  [--target post|story] [--layout pair|split] [--no-exif] [--no-frame] [--photograph-dir <dir>]
# (webp only when the browser can encode it; WebKit fails clearly — use jpg/png)
# Manage the persistent browser session
node scripts/photograph_cli.mjs session status|start|stop [--photograph-dir <dir>]
# Query the Knowledge Base
python3 scripts/query_kb.py entry <E-xxx> ... | search "<query>" | pass <0..9> | mistakes [--pass <0..9>] | topics | gaps | stats [--json]
# Install this skill
./scripts/install.sh [--target antigravity|workspace|claude|codex|agents|all|<dir>] [--symlink|--copy] [--photograph-dir <path>] [--dry-run] [--force] [--uninstall]
```

## Stop rules and handback

- Stop editing a pass after **3 failed attempts** (2 retries) and roll back.
- Stop the whole edit if intent is unclear, the request crosses an
  ethics/disclosure boundary, or it needs an external-only capability.
- Always finish with: what changed, final recipe/sidecar paths, exported files,
  what you visually verified, and any remaining limitation or research gap.
