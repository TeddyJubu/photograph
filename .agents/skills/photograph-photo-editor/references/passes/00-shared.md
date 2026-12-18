# Photograph Pass Playbook — Shared Guide

> Part of the [Pass Playbook](../pass-playbook.md). Per-pass files: [pass-0.md](./pass-0.md) … [pass-9.md](./pass-9.md).

Operational playbook for editing any photograph with the Photograph engine and CLI. Every pass follows the same closed loop: **inspect → hypothesize one bounded delta → edit recipe JSON → render → look at the rendered preview (.jpg) + telemetry → gate**. Never advance on telemetry alone; never stack multiple editing domains into one blind mega-edit.

## How to use this playbook

- Load the pass you are in. Do not skip **Pass 0**, **Pass 8**, or **Pass 9**.
- The engine is **non-destructive**: the original file is never modified; every edit is a Recipe v2 JSON object (portable sidecar `<photo>.vignette.json`).
- For each pass, check the **Pre-Edit Inspection Checklist**, apply **one bounded change** from the control table, render, inspect, then run the **Exit Gate**.
- Checkpoints: before every attempt, copy the recipe (e.g. `cp recipe.json recipe.pass2.a1.json`). If an attempt regresses, restore the checkpoint — never build on a regression.
- Max **2–3 attempts** per control/approach. If it still fails, roll back and change approach (mask instead of global, curve instead of contrast, different mask type) or accept and document the limitation.
- Shared CLI commands (all accept `--photograph-dir <dir>` when needed):

```bash
# Telemetry + image facts (dimensions, percentiles, clipping, neutral, scene guess)
node scripts/photograph_cli.mjs inspect <photo> [--recipe <file>] [--out-dir <dir>] [--long 1280] [--masks]

# Render a preview (prefer .jpg for speed/size; PNG for lossless detail crops/overlays)
node scripts/photograph_cli.mjs render <photo> --recipe <file> --out <preview.jpg> \
  [--long 1280] [--clip] [--mask-overlay <idx:ruby|bw|outline>] [--pair] [--split] \
  [--crop-100 <u,v[,size]>]

# Add an automatic or clicked mask to a recipe
node scripts/photograph_cli.mjs auto-mask <photo> --recipe <file> \
  --kind <sky|subject|skin|background|object> [--point <u,v>] [--refine] \
  [--edge-shift <-50..50>] [--edge-feather <0..100>] [--op <add|sub|int>] \
  [--group <headIdx>] [--name <label>] --out-recipe <file> [--overlay-out <mask.png>]

# Series vibe transfer (tone curve, grade, saturation, HSL bends, grain, vignette)
node scripts/photograph_cli.mjs match-vibe <ref-photo> <target-photo> [--recipe <file>] --out-recipe <file>

# Persistent session (automatic; keeps browser + up to 3 decoded photos warm)
node scripts/photograph_cli.mjs session status|start|stop   # add --no-session to disable

# Validate recipe, save portable sidecar, export final files
node scripts/photograph_cli.mjs validate <recipe.json>
node scripts/photograph_cli.mjs save-sidecar <photo> --recipe <file> [--force]
node scripts/photograph_cli.mjs export <photo> --recipe <file> --out <file> \
  [--fmt jpg|png|webp] [--q 92] [--long <px>] [--sharp 0|1|2|3] \
  [--target post|story] [--layout pair|split] [--no-exif] [--no-frame]

# Notes: inspect reports sky/subject/skin coverages only with --masks. Prefer .jpg (q92) previews:
# ~5x faster to encode and ~6x smaller than PNG. WebP requires a browser that can encode it
# (WebKit cannot; export/render fail clearly rather than mislabeling PNG bytes as .webp).

# Knowledge Base queries
python3 scripts/query_kb.py entry <E-xxx>
python3 scripts/query_kb.py search "<query>"
python3 scripts/query_kb.py pass <0..9>
python3 scripts/query_kb.py mistakes --pass <0..9>
python3 scripts/query_kb.py gaps
```

### Telemetry glossary (`inspect`)

| Field | Meaning | How to read it |
| --- | --- | --- |
| `p01`, `p10`, `p50`, `p90`, `p99` | sRGB luminance percentiles, 0–1 | `p50` = midtone placement; `p01`/`p99` = endpoint health; `p90 − p10` = tonal spread (flat if < ~0.42) |
| `fracClip` | Fraction of pixels with luma ≥ 250 | > 0.02 needs justification (speculars/lamps only) |
| `fracLo` / `fracHi` | Fraction below 40/255 and above 215/255 | High `fracLo` suggests crushed/large dark areas; high `fracHi` warns of bright pressure |
| `mean` | Mean linear RGB | Channel imbalance hints at cast |
| `chroma` | Mean OKLab chroma | Low (< ~0.075) is muted → vibrance candidate; high risks clipping under saturation pushes |
| `neutral` | Estimated linear RGB of near-grey midtones (null if `neutralFrac` < 0.035) | WB clue only; ignore temp hint when `neutralSky` > 0.5 |
| `neutralFrac` / `neutralSky` | Share of near-grey pixels / share of those in upper blue-ish sky | Low confidence when tiny; sky-dominated neutrals mislead WB |
| `air` / `darkLow` | Airlight (hazy 0.5%) and median dark-channel value | `darkLow > 0.24` with narrow spread = veiled/hazy frame |
| Scene guess | `backlit`, `night`, `hazy` flags computed from the statistics | `backlit`: p99 > 0.85 & p50 < 0.3 & p10 < 0.1, or fracClip > 0.06 & p50 < 0.45 & p10 < 0.3; `night`: p50 < 0.13 & p90 < 0.5; `hazy`: p99 − p01 < 0.6 |

### Photograph pipeline order (why the pass order works)

Photograph's shader chain is fixed; the pass order is a **decision order** (E-027), not a claim that moving sliders changes the render order:

1. **`fs-geom`** — spots (heal/clone), geometry matrix (`geo.crop`, `angle`, `rot`, flips, `perspV`/`perspH`), lens distortion/vignette, chromatic aberration, purple/green defringe. All coordinates for spots are in **source space**.
2. **`fs-nr`** — luminance (`nr`) and colour (`nrColor`) noise reduction, before develop.
3. **Blur pyramid** — powers `texture`/`clarity`/`sharpen`/`dehaze` transmission and masked `noise`/`blur`.
4. **`fs-dev`** — masks add per-pixel deltas to global parameters (`l1..l4`), then local NR/blur, detail (`texture`, `clarity`, `sharpen`), `dehaze`, scene-referred white balance (`temp`, `tint`), `exposure`, `contrast`/`highlights`/`shadows`, Look matrix, filmic shoulder, user RGB curves + Look curves, local whites/blacks, Look mono mix, then OKLab colour (`hsl`, `vibrance`/`saturation`, `grade`, Look tone tints, skin-hue protection), soft gamut fit.
5. **`fs-fin`** — output sharpening, tilt/motion blur, diffuse/glow, halation/bloom (from a bright-pass pyramid of the developed frame), **post-crop vignette**, light leak, dust/scratches, grain, dither.

Consequences you must respect:

- **Masks are evaluated inside `fs-dev`** and combine additively with global values. A mask `exposure` adds to global `exposure`; a mask `sharpen` adds to global `sharpen`; a mask `dehaze` adds to global `dehaze`; a mask `temp`/`tint` adds to global WB. `MaskAdj` has only 16 fields and no local vibrance/curve/HSL/grade/look.
- **Max 10 mask slots** (`MAX_MASKS = 10`) counts every mask *and* every boolean component (`add`/`sub`/`int`). The 11th is dropped.
- **Max 48 spots** (`MAX_SPOTS = 48`), applied in source space before geometry and NR.
- **Looks are additive**: `lookAmt` scales the Look's `adj`, family `FAM_ADJ`, `fx` (grain, vignette, halation, bloom, glow), matrix, curves, saturation, HSL bends, and tone tints. `lookMood` adds family mood deltas. Check the Look table before double-pushing contrast, temp, grain, or vignette.
- **Vignette is post-crop** (`fs-fin`), so re-cropping later changes the vignette's placement.
- **RAW vs JPEG**: RAW develops through `fs-rawdev` only in `gl16`; `gl8` fallback and JPEG/PNG/WebP use the decoded bitmap. RAW highlight recovery is limited to what the file holds.

### Recipe v2 quick key map

- **Tone:** `exposure` [-5,5], `contrast`/`highlights`/`shadows`/`whites`/`blacks` [-100,100]
- **Presence:** `texture`/`clarity`/`dehaze` [-100,100]
- **WB/colour:** `temp`/`tint` [-100,100], `vibrance`/`saturation` [-100,100]
- **Curves:** `curve.rgb`, `curve.r`, `curve.g`, `curve.b` — arrays of 2–12 `[x,y]` points in 0..1; parametric `pcSh`/`pcDa`/`pcLi`/`pcHi` [-100,100] with splits `pcS1` [5,45], `pcS2` [30,70], `pcS3` [55,95]
- **HSL:** `hsl` = 8 bands `[hue, sat, lum]`, each [-100,100], centred at 28°, 58°, 100°, 142°, 196°, 256°, 304°, 340° (red, orange, yellow, green, aqua, blue, purple, magenta); hue ±100 = ±36°
- **Grade:** `grade.sh` / `grade.mid` / `grade.hi` = `[hue 0..360, sat 0..100, lum -100..100]`, `grade.blend` [0,100] default 50, `grade.balance` [-100,100] default 0
- **Look:** `look` (28 IDs + `none`), `lookAmt` [0,100] default 70, `lookMood` [-100,100] default 0
- **Detail:** `sharpen` [0,150], `sharpRadius` [0.5,3] default 1, `sharpDetail` [0,100] default 25, `sharpMask` [0,100], `nr` [0,100], `nrColor` [0,100]
- **Optics/geometry:** `lensDist`/`lensVig`/`ca` [-100,100], `defringeP`/`defringeG` [0,100], `geo.crop` [x,y,w,h] 0..1, `geo.angle` [-45,45], `geo.rot` 0..3, `geo.flipH`/`geo.flipV`, `geo.perspV`/`geo.perspH` [-100,100], `geo.aspect` (`orig|free|1:1|4:5|5:4|3:2|2:3|16:9|9:16`)
- **Masks:** `masks[]` (types `brush|linear|radial|sky|subject|lum|color|layer`; `on`, `invert`, `groupInvert`, `opacity` [0,100], `op` `add|sub|int`, `adj` 16 fields; `refined`, `edgeShift` [-50,50], `edgeFeather` [0,100]; `raster`/`base` base64 768×768; `p0`/`p1`; `c`/`r`/`rot`/`feather`; `lo`/`hi`/`smooth`; `lab`/`tol`)
- **MaskAdj:** `exposure` [-4,4]; `contrast`, `highlights`, `shadows`, `whites`, `blacks`, `temp`, `tint`, `hue`, `saturation`, `texture`, `clarity`, `dehaze`, `sharpen` [-100,100]; `noise`, `blur` [0,100]
- **Spots:** `spots[]` `{x, y, r, dx, dy, g, c?}` — x/y 0..1, r [0.003,0.2], dx/dy [-0.5,0.5], g [0.5,2], `c: 1` hard clone
- **Finishing:** `vignette` [-100,100], `vigMid` [0,100] def 50, `vigRound` [-100,100] def 0, `vigFeather` [0,100] def 50; `grain`/`grainSize`/`grainRough` [0,100]; `halation`/`bloom` [0,100]; `diffuse`/`glow` [0,100]; `leak` [0,100], `leakType` [0,5], `leakRot` [0,360], `leakMode` [0,2]; `dust`/`scratches` [0,100], `fxSeed` [0,999]; `tilt`/`tiltPos`/`tiltWidth` [0,100], `tiltAngle` [-90,90]; `motion` [0,100], `motionAngle` [0,180]

---
