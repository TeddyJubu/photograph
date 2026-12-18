# Photograph Engine Reference

Ground truth for the Photograph develop engine (WebGL2 pipeline, Recipe v2,
Looks, masks, geometry, frame, export, sidecars). Every constant below is taken
from `src/engine/` and `src/storage/sidecar.ts` / `src-tauri/src/library.rs`.

---

## 1. GPU execution pipeline (exact order)

Coordinates: every offscreen pass renders with `v = 0` at the **top** image row
(`UNPACK_FLIP_Y_WEBGL = false`), so readback row 0 is the top row. Only the
on-screen view pass flips Y. Masks are rasterized over **uncropped source UV**.

```
Source upload
  bitmap: sRGB8_ALPHA8 texture (+mipmaps, anisotropy 4)
  RAW:    only in gl16 mode -> FS_RAWDEV (RGB16F raw + 256-entry curve LUT,
          EXIF orientation, optional 4-tap box downsample) -> float source
  gl8 mode ignores RAW and uses the decoded bitmap.

Stage 0  FS_GEOM (uSrc -> L0, float)
  - geometry matrix uH (crop, aspect, rotate, perspective, flip, 90° rot)
  - lateral chromatic aberration uCA = ca/100 * 0.014 (R/B shifted oppositely)
  - heal/clone spots (up to 48, source space, before NR)
  - lens distortion (lensDist), defringe (defringeP/G), lens vignette (lensVig)
  - pixels outside source UV get alpha 0 (transparent -> black later)

Stage 0b FS_NR (L0 -> L1, float)   [only if nr > 0 or nrColor > 0]
  - 7x7 bilateral on sqrt(luma): sig = 0.012 + nr/100 * 0.10
  - luma from tight bilateral, chroma from loose bilateral (sig^2 * 0.12)
  - nr blends luma toward denoised; nrColor blends chroma toward loose result

Blur pyramid (FS_DOWN, up to 7 levels, stops at min side <= 6 px)
  - built from L1 (or L0 if NR skipped)

Stage 1  FS_DEV (base = L1 or L0 -> dev, float)
  - tent-filtered blur planes: bf (fine, level for sharpRadius*1.5*scale),
    bm (mid, level for long*0.007), bc (coarse, level for long*0.035)
  - optional true-Gaussian sharpen helper S1/S2 when sharpSig >= 0.3 && sharpOn
    (sharpSig = max(0.5, sharpRadius * scale * (w/origW) * srcScale))
  - local masks -> per-pixel l1..l4 parameters (see section 5)
  - local noise reduction, local blur
  - detail (log-luma 3-band): texture, clarity, sharpen (+local), sharpMask
  - dehaze (dark-channel transmission; CPU guided-filtered uTrans when any
    dehaze is active; airlight uAir from haziest 0.5%)
  - scene-referred linear: invFilm(clamp(c,0,uHi)) * wbGain * exp2(exposure)
    (uHi = 64 for active RAW, 1 for bitmap)
  - edge-aware base luminance Lb (blends bm/bc only where close to pixel)
  - shadows / highlights / contrast around PIV = 0.21716 (LWH = 4.52)
  - look 3x3 matrix in linear: mix(sc, max(uLookM*sc,0), lookAmt)
  - filmic shoulder film(s) = s*(1+s/25)/(1+s) -> toSRGB
  - ToneLut row 0 (user): whites/blacks -> param curve -> rgb curve -> r/g/b
  - ToneLut row 1 (look): cm curve + cr/cg/cb curves, mixed by lookAmt
  - local whites/blacks in display space
  - mono look: mix(d, vec3(dot(d, mono.rgb)), mono.w * smoothstep(0,0.06,lookAmt))
  - OKLab colour: 8-band HSL, hue shift, skin-protected vibrance, saturation,
    soft chroma rolloff, luminance-band shift, three-way grade, look tone
    tints, skin-hue protection, soft gamut fit -> output alpha = selected weight

Stage 1b bloom chain (only if (halation > 0 || bloom > 0) && min(w,h) >= 48)
  - FS_BRIGHT -> FS_DOWN pyramid (up to 6 levels) -> FS_UP tent upsample (mix 0.62)

Stage 2  FS_FIN (dev -> fin, RGBA8)
  - optional blur pyramid of dev (5 levels) when diffuse, glow, tilt or motion
    is active and min(w,h) >= 32
  - outSharp unsharp (export sharpness 0..3 -> 0 / 0.4 / 0.8 / 1.3)
  - tilt-shift band blur, motion blur
  - diffusion filter, glow
  - halation (red-orange from bright-pass pyramid), bloom (wide neutral)
  - post-crop vignette (shape, midpoint, feather; darken or brighten)
  - light leaks (leak, leakType 0..5, leakRot, leakMode 0..2)
  - dust / hairs / scratches (frame-fixed, sized against full output)
  - film grain (luma-weighted, fine/coarse/clump octaves) + dither

Stage 3  Delivery (CPU 2D canvas)
  - frame.ts composeFrame: frame styles, date stamp, text layers
  - export.ts: pair/split comparison, post/story cover crop, corner mark,
    JPEG encode, fresh APP1 EXIF (GPS never copied), tiling (1536 px tiles)
```

Tiled export: `EXPORT_TILE = 1536`, overlap margin `min(512, max(48, round(0.06 * long)))`,
long edge capped at 16384 px (4096 px CPU path).

---

## 2. Recipe v2 schema and sidecar wrapper

`newRecipe()` defaults (also the identity recipe):

```json
{
  "exposure": 0, "contrast": 0, "highlights": 0, "shadows": 0,
  "whites": 0, "blacks": 0, "temp": 0, "tint": 0,
  "vibrance": 0, "saturation": 0,
  "texture": 0, "clarity": 0, "dehaze": 0,
  "sharpen": 0, "sharpRadius": 1, "sharpDetail": 25, "sharpMask": 0,
  "nr": 0, "nrColor": 0,
  "lensDist": 0, "lensVig": 0, "defringeP": 0, "defringeG": 0,
  "pcHi": 0, "pcLi": 0, "pcDa": 0, "pcSh": 0, "pcS1": 25, "pcS2": 50, "pcS3": 75,
  "vignette": 0, "vigMid": 50, "vigRound": 0, "vigFeather": 50,
  "grain": 0, "grainSize": 25, "grainRough": 50,
  "ca": 0, "halation": 0, "bloom": 0,
  "dust": 0, "scratches": 0, "leak": 0, "leakType": 0, "leakRot": 0, "leakMode": 0,
  "diffuse": 0, "glow": 0,
  "tilt": 0, "tiltPos": 50, "tiltWidth": 30, "tiltAngle": 0,
  "motion": 0, "motionAngle": 0, "fxSeed": 7,
  "lookAmt": 70, "lookMood": 0,
  "look": "none",
  "curve": { "rgb": [[0,0],[1,1]], "r": [[0,0],[1,1]], "g": [[0,0],[1,1]], "b": [[0,0],[1,1]] },
  "hsl": [[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],
  "grade": { "sh": [0,0,0], "mid": [0,0,0], "hi": [0,0,0], "blend": 50, "balance": 0 },
  "geo": { "crop": [0,0,1,1], "angle": 0, "rot": 0, "flipH": false, "flipV": false,
           "perspV": 0, "perspH": 0, "aspect": "orig" },
  "masks": [],
  "spots": [],
  "frame": { "style": "none", "size": 5, "color": "#f3efe6", "aspect": "fit",
             "date": false, "dateText": "" },
  "text": []
}
```

Constants: `MAX_MASKS = 10`, `MASK_RES = 768`, `MAX_SPOTS = 48`, `LUT_N = 1024`,
`PIVOT = 0.21716`, `FILM_W = 5` (`W2 = 25`).

### Sidecar wrapper

Serialized by `serializeSidecar` (`src/storage/sidecar.ts`):

```json
{
  "app": "Photograph",
  "v": 2,
  "recipe": { "...": "sanitized Recipe; masks have raster/base as base64" },
  "rating": 0,
  "flag": 0,
  "label": "",
  "saved": "2026-01-01T00:00:00.000Z"
}
```

- Canonical filename: **`<original filename>.vignette.json`** appended to the
  full original name (e.g. `IMG_0042.CR3.vignette.json`).
- Legacy read-only fallback suffixes, in preference order after canonical:
  `.photograph.json`, `.brightloom.json`, `.lumens.json`, `.safelight.json`.
- Size cap: **24 MiB** (`24 * 1024 * 1024` bytes; JSON text length also capped
  at `24 * 1024 * 1024` chars in `sidecar.ts`).
- Accepted `app` IDs on read: `Photograph`, `Vignette`, `com.photograph.app`
  (native also accepts `brightloom`, `safelight`, `lumens` in JSON text).
  Accepted `v`: `1` or `2`.
- `rating`: integer 0–5. `flag`: `-1 | 0 | 1`. `label`:
  `"" | "red" | "amber" | "green" | "blue" | "purple"`.
- Mask rasters: exactly 768×768 = 589,824 bytes, encoded as standard base64
  (786,432 chars) in `raster` / `base`. Invalid length/base64 is dropped.
- Desktop save rules (`library.rs`): only next to a supported, regular,
  non-symlink original inside the allowed scope; canonical path resolved first;
  first write is exclusive create; replacing an existing sidecar requires it to
  be a regular ≤24 MB valid JSON Photograph-owned sidecar plus confirmation,
  then an atomic temp-file rename; originals are never modified.
- `sanitizeRecipe` clamps every slider to `rangeOf`, clamps geometry/masks/
  spots/frame/text, drops unknown masks, slices masks to 10, spots to 48, text
  layers to 4; curves must have 2–12 points sorted with x spacing ≥ 0.004;
  `look` must be a built-in id or match `^(my|cl)-[\w-]{1,60}$`.

---

## 3. Global sliders (all keys, defaults, ranges, shader behavior)

Ranges not listed in `recipe.ts` `ranges` fall back to `[-100, 100]`.

### Light and tone

| Key | Default | Range | Behavior |
| --- | --- | --- | --- |
| `exposure` | 0 | -5..5 | EV in scene-linear: `exp2(exposure)` after `invFilm` and WB, before tone mapping. |
| `contrast` | 0 | -100..100 | Power contrast around `PIV = 0.21716` in linear: `PIV * (sc/PIV)^(2^(contrast/100*0.72))`; then filmic shoulder. |
| `highlights` | 0 | -100..100 | Positive lifts highlights where `Lb` above -0.4; negative pulls down above LWH=4.52 with extra `min(highlights,0)*0.9*max(Lb-4.52,0)`. Edge-aware base prevents halos. |
| `shadows` | 0 | -100..100 | `shadows/100 * 2.4 * wS` where `wS=(1-smoothstep(-5,0.6,Lb))*smoothstep(-12,-7.5,Lb)`; lifts deep shadows while protecting pure black floor. |
| `whites` | 0 | -100..100 | Display-space LUT: `y = x + 0.25*wh*x²` (before parametric/RGB curves). |
| `blacks` | 0 | -100..100 | Display-space LUT: `y = x + 0.25*bl*(1-x)²` (before parametric/RGB curves). |
| `temp` | 0 | -100..100 | `wbGain(t=temp/100)`: `g=[2^(0.5t), 1, 2^(-0.7t)]` normalized to luma 1. Positive = warmer (more R, less B). |
| `tint` | 0 | -100..100 | `wbGain(ti=tint/100)`: `g=[1, 2^(-0.5ti), 1]` normalized. Positive = magenta (less G); negative = green. |
| `pcSh` | 0 | -100..100 | Parametric curve shadow bump; each of 4 zones adds `a*0.16*sin(pi*t)^1.5` over overlapping spans. |
| `pcDa` | 0 | -100..100 | Parametric curve dark-tone bump. |
| `pcLi` | 0 | -100..100 | Parametric curve light-tone bump. |
| `pcHi` | 0 | -100..100 | Parametric curve highlight bump. |
| `pcS1` | 25 | 5..45 | First zone split point (normalized x). |
| `pcS2` | 50 | 30..70 | Second zone split point. |
| `pcS3` | 75 | 55..95 | Third zone split point. |
| `curve.rgb` | identity | 2–12 pts, x/y 0..1 | Monotone cubic spline LUT (user row). Applied after parametric curve, before r/g/b curves. |
| `curve.r/g/b` | identity | 2–12 pts, x/y 0..1 | Per-channel monotone cubic splines, applied last in user LUT row. |

ToneLut order (row 0): `whites/blacks -> pc (pcSh/pcDa/pcLi/pcHi) -> curve.rgb -> curve.r/g/b`.
Look LUT row 1: `cm` spline minus black lift `lm0*(1-dk)*(1-x)²` (dk from
image p50, low-key frames keep some black), then `cr/cg/cb` per-channel
splines; mixed with user result by `lookAmt`.

### Color

| Key | Default | Range | Behavior |
| --- | --- | --- | --- |
| `vibrance` | 0 | -100..100 | `(1 + vib*(1-smoothstep(0,0.24,C))*skin)` on OKLab chroma; `skin = 1 - 0.55*exp(-((hue_deg-55)/26)²)` protects skin; low-chroma colors get more boost. |
| `saturation` | 0 | -100..100 | Multiplicative `max(0, 1 + sat)` on OKLab chroma. |
| `hsl[i]` | `[0,0,0]` ×8 | each -100..100 | `[hue, sat, lum]` per band, centers `[28,58,100,142,196,256,304,340]` (red, orange, yellow, green, aqua, blue, purple, magenta); smoothstep weights between adjacent centers; hue ±100 = ±36°; sat adds to chroma multiplier; lum shifts L by `ls*0.26*cl` and reduces chroma by 0.9× when darkening. |
| `grade.sh/mid/hi` | `[0,0,0]` | hue 0..360, sat 0..100, lum -100..100 | Three-way OKLab grade: `[sat/100*0.085*cos(h), sat/100*0.085*sin(h), lum/100]`; added to `ab` weighted by zone, `L += lum*0.12*weight*smoothstep(0,0.08,L)`. |
| `grade.blend` | 50 | 0..100 | Zone transition width `bw = 0.18 + 0.5*blend`. |
| `grade.balance` | 0 | -100..100 | Shifts zone boundaries by `balance*0.3`. |
| `look` | `"none"` | built-in id or custom regex | Selects Look (section 4). |
| `lookAmt` | 70 | 0..100 | Look strength (0 when `look === "none"`). Scales adj/FAM_ADJ/fx/matrix/curves/HSL/sat/tone tints. |
| `lookMood` | 0 | -100..100 | Adds `MOODS[family].d * (lookMood/100)` to slider params. |

Chroma is soft-limited above 0.14: `C = 0.14 + (C-0.14)/(1+(C-0.14)/0.10)`.
Soft gamut fit pulls out-of-range colors toward their own grey (knee at
`0.06*luma` floor and channel max 1.0) instead of hard-clipping channels.

### Detail, sharpening, noise

| Key | Default | Range | Behavior |
| --- | --- | --- | --- |
| `texture` | 0 | -100..100 | High-frequency log-luma detail: `tex*(dM*0.9 + dF*0.4)/(1+|dM|*3)`, `tex = texture/100*0.9`. |
| `clarity` | 0 | -100..100 | Mid-band local contrast: `clarity*(dC*0.95 + dM*0.55)*midw/(1+dC²*5)`, `clarity = clarity/100*0.8`, `midw` strongest in midtones. |
| `dehaze` | 0 | -100..100 | Positive removes airlight using transmission `t` (min te 0.35) with a dark-ground toe; negative adds haze `mix(c, A*0.92, -dehaze*0.55*(1-0.5t))`. Guided-filtered transmission map is computed on CPU when any dehaze is active. |
| `sharpen` | 0 | 0..150 | Log-luma unsharp `sharp*dS*sm*gate/(1+|dS|*mix(4,0.9,sharpDetail))`; `sharp = sharpen/100*1.5`. |
| `sharpRadius` | 1 | 0.5..3 | Blur level for `dS` (and true Gaussian sigma when `sharpSig >= 0.3`); radius in original photo pixels. |
| `sharpDetail` | 25 | 0..100 | 0 = edge-only sharpening with strong halo suppression; 100 = brings out fine texture too (`gate` and denominator mix). |
| `sharpMask` | 0 | 0..100 | Edge mask: `smoothstep(mask*0.35, mask*1.2, edge)`; higher protects smooth/noisy areas. |
| `nr` | 0 | 0..100 | Luma noise reduction strength (bilateral `sig = 0.012 + nr/100*0.10`). |
| `nrColor` | 0 | 0..100 | Chroma noise reduction strength (loose bilateral range `sig²*0.12`). |

### Optics

| Key | Default | Range | Behavior |
| --- | --- | --- | --- |
| `lensDist` | 0 | -100..100 | Radial distortion correction in `fs-geom`; positive = barrel correction, negative = pincushion. |
| `lensVig` | 0 | -100..100 | Lens vignette correction gain `1 + (lensVig/100)*(r2*0.9 + r2²*0.6)` on source; positive brightens corners, negative darkens. |
| `defringeP` | 0 | 0..100 | Purple/magenta fringe removal at edges: desaturates purple pixels toward luma. |
| `defringeG` | 0 | 0..100 | Green fringe removal at edges. |
| `ca` | 0 | -100..100 | Lateral chromatic aberration shift `ca/100*0.014` radially (R and B shifted opposite, G fixed). |

### Finish: vignette, grain, effects, blur

| Key | Default | Range | Behavior |
| --- | --- | --- | --- |
| `vignette` | 0 | -100..100 | Post-crop vignette in `fs-fin`: negative darkens corners `exp2(vig*2.6*v)`, positive brightens `1 + vig*1.4*v`. |
| `vigMid` | 50 | 0..100 | Radial midpoint `0.15 + vigMid/100*0.7` (higher = starts further out). |
| `vigRound` | 0 | -100..100 | Positive = more circular/oval (aspect-scaled radius); negative = more rectangular (`max(|x|,|y|)*1.2` blend). |
| `vigFeather` | 50 | 0..100 | Transition half-width `0.04 + vigFeather/100*0.5`. |
| `grain` | 0 | 0..100 | Display-space film grain amplitude `g/100*(1-0.42*g/100)*0.17`; strongest in midtones, reduced in highlights. |
| `grainSize` | 25 | 0..100 | Grain cell size `0.7 + grainSize/100*2.8` full-res px (min `0.9/scale`). |
| `grainRough` | 50 | 0..100 | Mixes fine grain with coarse + clump octaves. |
| `halation` | 0 | 0..100 | Red-orange scatter from bright-pass pyramid: `hl*(1,0.28,0.07)*halation*1.9`; added `*(1-c*0.6)`. |
| `bloom` | 0 | 0..100 | Wide neutral glow from blurred bright-pass pyramid: `bl*bloom*1.5`; added `*(1-c*0.5)`. |
| `dust` | 0 | 0..100 | Sparse light/dark dust specks + hairs fixed to the frame, sized vs full output. |
| `scratches` | 0 | 0..100 | Up to 5 faint vertical hairline scratches. |
| `leak` | 0 | 0..100 | Light leak strength (display space, orange→cream). |
| `leakType` | 0 | 0..5 | 0 edge streak, 1 corner orb, 2 rainbow band, 3 spot flare, 4 burn-in, 5 double edge. |
| `leakRot` | 0 | 0..360 | Leak rotation in degrees. |
| `leakMode` | 0 | 0..2 | 0 screen (default), 1 add, 2 blend/overlay. |
| `diffuse` | 0 | 0..100 | Diffusion filter: blends mid blur pyramid, lifts blacks slightly, softens highlights. |
| `glow` | 0 | 0..100 | Soft screen-blended glow from `bw²*1.6` of blur pyramid. |
| `tilt` | 0 | 0..100 | Tilt-shift blur strength outside the focus band (0 = off). |
| `tiltPos` | 50 | 0..100 | Focus band centre along Y (0..1). |
| `tiltWidth` | 30 | 0..100 | Focus band width `0.04 + tiltWidth/100*0.6`. |
| `tiltAngle` | 0 | -90..90 | Focus band angle in degrees. |
| `motion` | 0 | 0..100 | Directional motion blur strength (15 taps, max ~0.07 uv). |
| `motionAngle` | 0 | 0..180 | Motion blur angle in degrees. |
| `fxSeed` | 7 | 0..999 | Seed for dust, scratches, leaks, grain-independent noise. |

### Frame and text

| Key | Default | Range / values | Behavior |
| --- | --- | --- | --- |
| `frame.style` | `"none"` | `none, white, black, color, film, rounded, ticket, scrap, gallery` | Border/print style; `film` = 35 mm rebate with "VIGNETTE 400", `ticket` = stub + perforation, `scrap` = tape strips, `gallery` = wide mat. |
| `frame.size` | 5 | 0..30 | Border size as % of min(photo w,h). |
| `frame.color` | `"#f3efe6"` | `#rrggbb` | Paper color for `color` style. |
| `frame.aspect` | `"fit"` | `fit, 1:1, 4:5, 9:16, 3:2` | Outer frame aspect (pads with paper if needed). |
| `frame.date` | `false` | boolean | Orange compact-camera date imprint. |
| `frame.dateText` | `""` | ≤12 chars `[0-9 '.\/-]` | Overrides EXIF/default date. |
| `text[]` | `[]` | max 4 layers | Each: `t` (≤80 chars), `font` (`sans, serif, mono, hand, wide, mast`), `size` 2..30 (% of min outer side), `x` 0..1, `y` 0..1, `color` `#rrggbb`, `align` (`left, center, right`), `ls` 0..0.6, `up` boolean. |

---

## 4. Built-in Looks (all 29 entries: `none` + 28 Looks)

`effective(recipe)` computes: `amount = look === "none" ? 0 : lookAmt/100`.
If `amount > 0`, it applies, in order, clamping every slider to its range:
`look.adj * amount` → `FAM_ADJ[family] * amount` → `look.fx * amount`
(`grainSize`/`grainRough` in `fx` apply **only when recipe `grain === 0`**) →
`MOODS[family].d * (lookMood/100)`. The shader additionally applies the Look
matrix (`mtx`), curves (`cm/cr/cg/cb`), HSL deltas (`look.hsl * lookAmt`),
`look.sat` multiplier `(1 + sat*lookAmt)`, mono mix, and tone tints
(`ts`/`th` + `FAM_TONE`), all scaled by `lookAmt`.

`mtx` = "crosstalk" (`xt` dye-crosstalk 3×3, row-normalized) or "identity"
(`I3`). `hsl` bands are ordered red, orange, yellow, green, aqua, blue,
purple, magenta. `cm` is the master look curve; `cr/cg/cb` are per-channel look
curves (omitted = identity). `ts`/`th` are OKLab `[a,b]` shadow/highlight
tints.

| id | Name | Family | Tag | Legacy | Matrix | Slider `adj` (at 100%) | `fx` (at 100%) | Other |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `none` | None | — | — | no | — | — | — | No-op; `lookAmt` ignored. |
| `marigold` | Marigold 64 | Classic | slide | yes | crosstalk | contrast 16, vibrance 8 | grain 10, grainSize 14, grainRough 30, vignette -10 | sat 0.05; cm 0→0, .22→.17, .5→.5, .8→.86, 1→1; cr 0→0, .5→.52, 1→1; cb 0→.012, .5→.47, 1→.965; ts [.004,-.012], th [.008,.018] |
| `verde` | Verde 400 | Classic | fresh greens | no | crosstalk | contrast 4, highlights -18, shadows 10 | grain 24, grainSize 30, grainRough 45 | sat -0.06; cm 0→.025, .25→.24, .75→.78, 1→.975; cg 0→0, .4→.425, 1→1; cb 0→.02, .5→.47, 1→.95; ts [-.012,.004], th [.004,.014] |
| `pacific` | Pacific 160 | Classic | portrait | no | crosstalk | contrast -8, highlights -22, shadows 16, vibrance 6 | grain 12, grainSize 22, grainRough 35 | sat -0.10; cm 0→.04, .3→.31, .7→.74, 1→.97; cr 0→0, .6→.625, 1→1; ts [-.006,-.014], th [.010,.012] |
| `lamplight` | Lamplight 800 | Night | blue night | no | crosstalk | contrast 8, shadows 8, temp -2, exposure -0.15 | grain 34, grainSize 40, grainRough 55, halation 30, bloom 8 | sat 0.04; cm 0→.03, .2→.17, .7→.74, 1→.945; cb 0→.035, .4→.43, 1→.94; cr 0→0, .7→.735, 1→.965; ts [-.022,-.018], th [.008,.012] |
| `postcard` | Postcard 74 | Faded | faded | yes | crosstalk | contrast -16, highlights -14, vibrance -8, temp 10 | grain 30, grainSize 46, grainRough 60, vignette -16, bloom 10 | sat -0.18; cm 0→.105, .3→.33, .75→.76, 1→.925; cb 0→.03, .5→.45, 1→.88; cg 0→.012, 1→.97; ts [.010,.010], th [.006,.030] |
| `cyanite` | Cyanite | Cinematic | bleach bypass | yes | identity | contrast 34, highlights -10, clarity 14 | grain 26, grainSize 30, grainRough 50 | sat -0.52; cm 0→0, .2→.13, .8→.88, 1→1; ts [-.010,-.012], th [0,.004] |
| `rosewater` | Rosewater | Faded | pastel | yes | crosstalk | contrast -10, shadows 20, highlights -10, exposure 0.15 | grain 8, grainSize 18, grainRough 30, bloom 12 | sat -0.14; cm 0→.06, .5→.54, 1→.985; cr 0→.01, .5→.525, 1→1; cg 0→0, .5→.49, 1→.985; ts [.014,-.006], th [.012,.008] |
| `crossbath` | Cross Bath | Classic | cross process | yes | crosstalk | contrast 26, vibrance 10 | grain 18, grainSize 26, grainRough 50, vignette -14 | sat 0.12; cm 0→0, .25→.19, .75→.83, 1→1; cr 0→0, .35→.28, .7→.78, 1→1; cg 0→.02, .5→.56, 1→1; cb 0→.09, .5→.44, 1→.82; ts [-.016,.004], th [-.004,.034] |
| `peelapart` | Peel-Apart | Faded | instant | yes | crosstalk | contrast 6, highlights -26, shadows 6 | grain 14, grainSize 34, grainRough 40, vignette -22, bloom 20, halation 12 | sat -0.12; cm 0→.07, .25→.245, .7→.78, 1→.955; cb 0→.05, .5→.47, 1→.90; cr 0→0, .5→.51, 1→.985; ts [-.008,-.020], th [.012,.026] |
| `ashgrove` | Ashgrove 100 | Mono | soft mono | no | identity | contrast 10 | grain 14, grainSize 16, grainRough 30 | sat 0; mono [.30,.56,.14]; cm 0→.012, .25→.22, .75→.79, 1→.99; ts/th [0,0] |
| `cinder` | Cinder 400 | Mono | B&W punchy | yes | identity | contrast 36, clarity 12, blacks -8 | grain 52, grainSize 44, grainRough 70, vignette -12 | sat 0; mono [.48,.44,.08]; cm 0→0, .2→.12, .5→.5, .8→.89, 1→1; ts/th [0,0] |
| `selenium` | Selenium | Mono | B&W toned | yes | identity | contrast 16, shadows 6 | grain 22, grainSize 26, grainRough 45 | sat 0; mono [.25,.60,.15]; cm 0→.02, .3→.27, .75→.79, 1→.975; ts [.006,-.022], th [.006,.020] |
| `amber` | Amberline | Warm | warm print | yes | crosstalk | contrast 8, highlights -12, shadows 8, temp 14, vibrance 6 | grain 12, grainSize 22, grainRough 35, bloom 8 | sat 0.02; cm 0→.02, .3→.29, .75→.79, 1→.98; cr 0→.01, .5→.53, 1→1; cb 0→0, .5→.46, 1→.93; ts [.010,.004], th [.004,.026] |
| `saturday` | Saturday 64 | Classic | rich colour | no | crosstalk | contrast 14, highlights -12, shadows 4, vibrance 6 | grain 10, grainSize 14, grainRough 30, vignette -12 | sat 0.02; hsl [2,10,-4] [0,0,0] [-4,6,-2] [-8,10,-8] [0,6,-4] [-4,16,-8] [0,0,0] [0,6,0]; cm 0→0, .22→.19, .5→.5, .8→.84, 1→1; cb 0→.01, .5→.49, 1→.98; ts [-.004,-.010], th [.004,.010] |
| `apricot` | Apricot 200 | Warm | soft warm | no | crosstalk | contrast -4, highlights -18, shadows 12, exposure 0.08, temp 6 | grain 10, grainSize 22, grainRough 30, bloom 10 | sat -0.04; hsl [0,0,0] [0,4,4] [-10,8,4] [-6,8,0] [-10,10,0] [-8,10,-2] [0,0,0] [0,0,0]; cm 0→.03, .3→.32, .75→.78, 1→.975; cr 0→.01, .5→.52, 1→1; cb 0→.02, .5→.47, 1→.94; ts [.004,.002], th [.012,.016] |
| `nordlys` | Nordlys | Cool | crisp cool | no | identity | contrast 10, highlights -14, shadows 6, temp -8, vibrance 6 | grain 6, grainSize 14, grainRough 25 | sat 0; hsl [0,-4,0] [0,0,0] [8,-14,0] [14,4,-6] [-6,10,-4] [-8,12,-8] [0,-6,0] [0,-10,0]; cm 0→.01, .25→.22, .75→.79, 1→1; cb 0→.02, .5→.51, 1→1; ts [-.010,-.014], th [-.002,-.002] |
| `paper` | Paper Moon | Faded | pastel matte | no | crosstalk | contrast -10, highlights -16, shadows 14, exposure 0.06 | grain 12, grainSize 26, grainRough 35, bloom 8 | sat -0.10; hsl [-4,-6,2] [0,0,2] [6,-8,2] [16,-18,4] [0,-4,2] [-6,-4,6] [0,0,0] [-6,0,2]; cm 0→.08, .3→.34, .75→.78, 1→.965; cr 0→0, .5→.51, 1→1; cg 0→.012, .5→.5, 1→.985; cb 0→.04, .5→.5, 1→.97; ts [-.016,-.010], th [.010,.004] |
| `goldenhr` | Golden Hour | Warm | late sun | no | crosstalk | contrast 6, highlights -20, shadows 14, temp 5, tint 1, vibrance 8 | grain 8, grainSize 18, grainRough 30, bloom 8, halation 8 | sat 0.04; hsl [0,4,0] [0,6,2] [-6,10,2] [2,6,-6] [-6,12,-4] [-6,24,-12] [0,0,0] [0,0,0]; cm 0→.03, .25→.26, .7→.75, 1→.975; cr 0→.015, .5→.54, 1→1; cb 0→0, .5→.465, 1→.93; ts [.010,.008], th [.004,.014] |
| `sienna` | Sienna | Warm | terracotta | no | crosstalk | contrast 14, highlights -10, temp 4, vibrance 2 | grain 16, grainSize 26, grainRough 40, vignette -10 | sat -0.04; hsl [4,12,-4] [0,4,0] [-6,0,-4] [4,6,-10] [0,4,-6] [-4,10,-10] [0,0,0] [0,0,0]; cm 0→.025, .25→.22, .75→.8, 1→.97; cr 0→.02, .45→.49, 1→1; cg 0→0, .5→.49, 1→.98; cb 0→.01, .5→.44, 1→.9; ts [.018,.012], th [.006,.022] |
| `glacier` | Glacier | Cool | clean cool | yes | crosstalk | contrast 10, highlights -10, temp -16, vibrance 4, exposure 0.05 | grain 6, grainSize 14, grainRough 25 | sat -0.06; cm 0→.015, .3→.29, .75→.8, 1→1; cb 0→.025, .5→.53, 1→1; cr 0→0, .5→.48, 1→.98; ts [-.012,-.010], th [-.006,-.004] |
| `nordic` | Fjord | Cool | muted blue-green | yes | crosstalk | contrast -4, highlights -18, shadows 12, temp -8, vibrance -10 | grain 14, grainSize 24, grainRough 40 | sat -0.22; cm 0→.05, .3→.32, .75→.77, 1→.96; cg 0→.01, .5→.51, 1→.99; cb 0→.04, .5→.51, 1→.97; ts [-.016,-.004], th [-.002,.006] |
| `haze` | Overcast | Cool | soft cool | yes | crosstalk | contrast -14, highlights -16, shadows 18, temp -6, exposure 0.1 | grain 10, grainSize 20, grainRough 30, bloom 10 | sat -0.16; cm 0→.07, .4→.43, 1→.96; cb 0→.03, 1→.99; ts [-.010,-.008], th [-.002,.004] |
| `linen` | Linen | Faded | airy matte | yes | crosstalk | contrast -18, highlights -8, shadows 22, exposure 0.18, vibrance -12, temp 6 | grain 10, grainSize 22, grainRough 30, bloom 8 | sat -0.20; cm 0→.11, .35→.4, .8→.83, 1→.97; cr 0→.01, 1→1; cb 0→0, 1→.95; ts [.008,.004], th [.004,.014] |
| `tealhour` | Teal Hour | Cinematic | teal and orange | no | identity | contrast 16, highlights -14, shadows 4, vibrance 4 | grain 12, grainSize 24, grainRough 40, vignette -14, halation 8 | sat 0; hsl [8,6,0] [0,4,2] [-30,-30,-10] [40,-36,-12] [10,14,-6] [-24,6,-4] [0,-20,0] [0,-10,0]; cm 0→.015, .25→.2, .75→.8, 1→.98; cb 0→.035, .3→.32, .7→.69, 1→.96; ts [-.036,-.022], th [.010,.024] |
| `dusk` | Dusk Reel | Night | tungsten night | yes | crosstalk | contrast 12, highlights -20, shadows -4, temp -18, tint 6 | grain 30, grainSize 36, grainRough 50, halation 40, bloom 14, vignette -18 | sat -0.04; cm 0→.03, .25→.2, .7→.74, 1→.96; cb 0→.06, .4→.44, 1→.96; cr 0→0, .6→.62, 1→1; ts [-.020,-.026], th [.014,.020] |
| `neon` | Neon Rain | Night | night city | no | crosstalk | contrast 22, highlights -16, shadows -6, blacks -14, vibrance 14 | grain 18, grainSize 30, grainRough 45, halation 35, bloom 14, glow 4, vignette -16 | sat 0.06; hsl [10,10,0] [-6,0,0] [0,-40,-10] [30,-30,-10] [0,14,0] [-10,16,4] [10,18,4] [8,10,0]; cm 0→0, .18→.1, .6→.63, 1→.965; cg 0→.012, .35→.34, 1→.985; cb 0→.045, .3→.31, 1→.97; ts [-.026,-.016], th [.004,.004] |
| `sodium` | Sodium | Night | street light | no | crosstalk | contrast 14, highlights -22, blacks -10, temp 1 | grain 26, grainSize 36, grainRough 55, halation 25, bloom 10, vignette -20 | sat -0.02; hsl [0,6,0] [0,8,0] [-8,10,0] [20,-8,-14] [-10,12,-8] [-10,18,-14] [0,0,0] [0,0,0]; cm 0→0, .2→.14, .7→.74, 1→.985; cr 0→0, .5→.53, 1→1; cb 0→.03, .4→.395, 1→.94; ts [-.018,-.020], th [.006,.010] |
| `noir` | Noir | Mono | hard mono | no | identity | contrast 48, clarity 18, blacks -16, highlights -12 | grain 30, grainSize 30, grainRough 60, vignette -26 | sat 0; mono [.40,.50,.10]; cm 0→0, .2→.08, .5→.5, .8→.92, 1→1; ts/th [0,0] |

### Family and mood deltas (applied on top of each Look)

`FAM_ADJ` (scaled by `lookAmt/100`):

| Family | FAM_ADJ |
| --- | --- |
| Warm | temp +10, tint +2 |
| Cool | temp -12, tint -1, vibrance +4 |
| Faded | blacks +20, contrast -12, saturation -3 |
| Cinematic | contrast +8, clarity +4 |
| Night | exposure -0.6, blacks -8 |
| Classic | (none) |
| Mono | (none) |
| Mine (custom looks) | (none) |

`MOODS` (`lookMood/100`, positive = up direction, negative = opposite):

| Family | Up / Down | Delta `d` |
| --- | --- | --- |
| Classic | Punchier / Softer | contrast +26, clarity +10, vibrance +10, highlights -6, blacks -8 |
| Warm | Warmer / Cooler | temp +20, tint +3, vibrance +4 |
| Cool | Colder / Milder | temp -18, tint -2, contrast +6 |
| Faded | More faded / Less faded | blacks +26, contrast -16, saturation -10 |
| Cinematic | Bolder / Subtler | contrast +16, vibrance +16, clarity +6 |
| Night | Brighter / Darker | exposure +0.35, shadows +16, bloom +14 |
| Mono | Harder / Softer | contrast +32, clarity +14, blacks -12 |
| Mine | Punchier / Softer | contrast +24, vibrance +10, clarity +8 |

`FAM_TONE` (midtone OKLab tint added for non-custom Looks; applied
`ab += tm.xy*4*L*(1-L)*(1-smoothstep(.84,.97,L))*(1-.6*smoothstep(.07,.16,|ab|))*lookAmt*smoothstep(0,.1,L)`):

| Family | FAM_TONE [a, b] |
| --- | --- |
| Warm | [0.012, 0.036] |
| Cool | [-0.010, -0.036] |
| Cinematic | [-0.042, -0.020] |
| Night | [-0.004, -0.030] |
| Classic / Mono | none |

**Double-push warnings.** Because `adj + FAM_ADJ + fx` already push sliders:
- Warm Looks add temp +10/tint +2 on top of their own `temp` (e.g. amber
  `temp 14` → ~+24 at 100%); Cool Looks add temp −12 on top of their own
  `temp` (dusk `temp -18` → ~−30 at 100%).
- Faded Looks add blacks +20, contrast −12, saturation −3 (postcard/peelapart
  already have `vignette -16/-22` in `fx`).
- Cinematic adds contrast +8, clarity +4; Night adds exposure −0.6 and
  blacks −8 (lamplight's own exposure −0.15 → ~−0.75 at 100%).
- `fx` adds grain/vignette/bloom/halation; at default `lookAmt 70` all deltas
  are multiplied by 0.70. Set `lookAmt` first and judge visually before adding
  manual contrast/temp/grain/vignette.
- Mono Looks keep the image monochrome at any nonzero `lookAmt` (mono weight
  `smoothstep(0,0.06,lookAmt)`); lowering `lookAmt` only weakens tone/curve
  strength, not the mono state. To desaturate manually use `saturation`.
- Look skin protection: under any Look (`lookAmt > 0`), pixels whose pre-look
  hue is ~52° (σ 12°), chroma 0.035–0.17, L > ~0.35 are pulled back toward
  their original hue direction (0.8 weight) so skin does not turn orange/green.

---

## 5. Masks and Boolean Layer Groups

`MAX_MASKS = 10` slots total (head + boolean components all consume a slot).

### Mask object fields

| Field | Type | Default / bounds | Notes |
| --- | --- | --- | --- |
| `type` | string | required | `brush, linear, radial, sky, subject, lum, color, layer` (8 types). |
| `name` | string | ≤40 chars | UI label. |
| `on` | boolean | `true` | Disabled mask contributes 0 weight. |
| `invert` | boolean | `false` | `w = 1 - w` per mask. |
| `groupInvert` | boolean | absent/false | Head only: inverts combined group weight (`1 - gw`). |
| `opacity` | number | 0..100, default 100 | Multiplies mask weight (`opacity/100`). |
| `op` | string | `add, sub, int` | Child masks only (index > 0); marks a boolean component. |
| `adj` | MaskAdj | all 0 | Only the **head** mask's `adj` is applied to the combined group weight. |
| `touch` | boolean | optional | UI flag only. |
| `raster` | base64 / bytes | 768×768 R8 | Required for `brush`, `sky`, `subject`; missing raster = dead mask. |
| `base` | base64 / bytes | 768×768 R8 | Pre-edge-adjust base for `edgeShift`/`edgeFeather`. |
| `refined` | boolean | optional | Set on refined brush masks. |
| `edgeShift` | number | -50..50, default 0 | Positive expands mask, negative contracts (applied from `base`). |
| `edgeFeather` | number | 0..100, default 0 | Box-blur feather of mask edge. |

Type-specific geometry (sanitize bounds):

| Type | Fields | Defaults | Bounds |
| --- | --- | --- | --- |
| `linear` | `p0`, `p1` | `[0.5,0.2]`, `[0.5,0.55]` | each coord -1..2 (source UV) |
| `radial` | `c`, `r`, `rot`, `feather` | `[0.5,0.5]`, `[0.3,0.3]`, 0, 55 | `c` -1..2; `r` each 0.01..3; `rot` -180..180; `feather` 0..100 |
| `sky`, `subject` | `feather` | 15 | 0..100 |
| `lum` | `lo`, `hi`, `smooth` | 60, 100, 30 | 0..100; `hi >= lo`; `smooth` 0..100 |
| `color` | `lab`, `tol` | `[0.6,0,0]`, 30 | L 0..1, a/b -0.5..0.5; `tol` 1..100 |
| `brush`, `sky`, `subject` | `raster` (+ optional `base`) | — | 768×768 bytes, base64 encoded in sidecar |

### Mask weight formulas (shader `maskW`)

Aspect-corrected source coordinate `p = s * vec2(srcAspect, 1)`.

- **raster** (`brush`, `sky`, `subject`): `texture(uMaskTex, vec3(s, i)).r`,
  clipped to source UV `[0,1]²` (no effect outside source).
- **linear**: `t = dot(p - p0*asp, d)/max(dot(d,d),1e-7)`,
  `w = 1 - smoothstep(0,1,t)` → full at/before `p0`, fades to 0 at `p1`.
- **radial**: `q = rotate(p - c*asp, rot) / r`,
  `w = 1 - smoothstep(1-feather, 1, length(q))` → full inside
  `1-feather`, 0 at radius 1.
- **lum**: on `lg = luma(bm)^(1/2.2)` (mid-blur plane):
  `w = smoothstep(lo - smooth - 1e-4, lo, lg) * (1 - smoothstep(hi, hi + smooth + 1e-4, lg))`.
- **color**: on `labm = oklab(bm)` (OKLab of mid-blur plane):
  `d = length((labm - lab) * vec3(0.6, 1, 1))`,
  `w = 1 - smoothstep(tol_scaled*0.55, tol_scaled, d)` where
  `tol_scaled = 0.03 + tol/100*0.3`.
- **layer**: `w = 1` (full frame; used as an adjustment-layer head).
- Then `invert` (`1 - w`) and `opacity/100`.

### Boolean layer groups

Masks are parsed sequentially into groups: a **head** mask followed by any
number of child masks whose `op` is `add`, `sub`, or `int`. The first mask in
the recipe has no `op` (ignored if present). Group weight `gw` in the shader:

```
gw = head weight (0 if head is dead)
for each child in order:
  add -> gw = max(gw, child_weight)
  sub -> gw = gw * (1 - child_weight)
  int -> gw = gw * child_weight
if head.groupInvert: gw = 1 - gw
```

The head's `adj` deltas (`l1..l4`) are multiplied by final `gw` and added to
per-pixel parameters. Children's `adj` are ignored. Dead head (`on: false`, or
raster type without raster) zeroes the whole group. `selected` mask weight
(`uSel`) returns the group weight of the group containing the selected index
(used for overlay alpha).

### MaskAdj — all 16 local fields

| Field | Range | Maps to shader | Notes |
| --- | --- | --- | --- |
| `exposure` | -4..4 | `l1.x` | `exp2(l1.x)` in linear. |
| `contrast` | -100..100 | `l1.y/100` | Same PIV power contrast locally (`exp2(l1.y*0.72)`). |
| `highlights` | -100..100 | `l1.z/100` | Same highlight recovery/boost, weighted by `gw`. |
| `shadows` | -100..100 | `l1.w/100` | Same shadow lift, weighted by `gw`. |
| `whites` | -100..100 | `l4.x/100` | Display-space `+0.25*l4.x*g²`. |
| `blacks` | -100..100 | `l4.y/100` | Display-space `+0.25*l4.y*(1-g)²`. |
| `temp` | -100..100 | `l2.x/100` | Additional `wbGain(l2.x, l2.y)` in linear. |
| `tint` | -100..100 | `l2.y/100` | Additional tint gain. |
| `hue` | -100..100 | `l4.z/100` | `hue_deg += l4.z*30` (chroma-gated). |
| `saturation` | -100..100 | `l2.z/100` | Adds to chroma multiplier. |
| `texture` | -100..100 | `l3.w/100` | Adds to texture amount. |
| `clarity` | -100..100 | `l2.w/100*0.8` | Adds to clarity amount. |
| `dehaze` | -100..100 | `l3.x/100` | Adds to dehaze amount (per-pixel). |
| `sharpen` | -100..100 | `l3.y/100*1.5` | Adds to sharpen amount. |
| `noise` | 0..100 | `l4.w/100` | Edge-aware blend toward fine blur plane `bf` (`*0.8`, luminance-gated). |
| `blur` | 0..100 | `l3.z/100` | Blends toward blur pyramid: `<0.5` uses `bf→bm`, `>=0.5` uses `bm→bc`. |

**There is no local vibrance, curve, HSL, grade, or Look.** Any recipe JSON
with those keys in `adj` is ignored/dropped by sanitization.

### Auto-mask detector nuances (`src/engine/analysis/detectors.ts`, `engine.ts`)

All detectors run on an uncropped source-space proxy (analysis grid long edge
320 px; refinement guide up to 1280 px) and store results as 768×768 rasters.
Mask coordinates are **source UV**, not output UV — after cropping/rotation a
source-space mask still lands on the same scene content.

- **`sky`** (`skyMask`): grows from the top edge through smooth, similar
  pixels (thresholds follow the frame's own top-edge noise, brightness relative
  to the frame's near-white); second looser pass adds soft clouds above the
  detected horizon; enclosed non-ground holes (clouds) are filled; rejects if
  cover is 0 or >97%, if mean is too dark/neutral-warm, or if the top region
  is a warm flat wall/ceiling. `addAutoMask` requires cover ≥ 0.01. Without
  `--refine` stores type `sky` (feather 15); with `--refine` creates a refined
  `brush` mask named `Sky` (wide=0.01 band solve) that supports `edgeShift` /
  `edgeFeather`.
- **`subject`** (`subjectMask`): 3 border color clusters (outer 8%, excluding
  bottom edge) + centre prior + local sharpness saliency; excludes blown
  highlights; Otsu threshold; keeps largest component (threshold largest/3);
  guided filter + `finishMask` feather 15. `addAutoMask` requires cover ≥ 0.01;
  without refine stores type `subject`; with refine stores refined `brush`
  mask named `Subject`.
- **`skin`** (`skinMask`): OKLab hue 28–56° (triangular 28/34/50/56), chroma
  0.025–0.125, lightness 0.5–0.97; second pass learns the person's skin a/b
  distribution (2.4σ); excludes textured pixels (`tex > 0.35`); keeps smaller
  components such as hands (divisor 14, min `n*0.0008`); fills small holes
  (eyes/lips stay out only if large). Requires cover ≥ 0.003; **always** stored
  as a refined `brush` mask named `Skin`.
- **`background`**: runs the subject detector; requires cover ≥ 0.03; creates
  type `subject`, name `Background blur`, `invert: true`, `adj.blur = 55`.
- **`object`** (`selectObject(u,v)`): takes **output UV** `(u,v)` (post-crop),
  converts through `geoMatrix` to source UV, grows a region on the 420 px
  proxy; rejects cover < 0.004 or > 0.92; creates refined `brush` mask named
  `Object` (wide=0.01 band solve). Returns null at 10-mask cap.
- **Refinement** (`refineRaster`): guided RGB filter against up to 1280 px
  source planes; optional `wide` geodesic band solve re-decides pixels near a
  rough edge; edges only are re-solved, interior stays hard.
- **`setMaskEdge`** (`applyEdge(base, edgeShift, edgeFeather)`): `edgeShift`
  positive expands (threshold `0.5 - shift/100*0.9` after box blur), negative
  contracts; `edgeFeather` box-blurs twice with radius
  `(feather/100)*768/30`. Always recomputed from `base` so it can be moved back
  and forth.

---

## 6. Heal and clone spots (`spots`, `MAX_SPOTS = 48`)

Applied in `fs-geom` in **source UV** before noise reduction and develop.

```json
{ "x": 0.5, "y": 0.5, "r": 0.02, "dx": 0.05, "dy": 0, "g": 1, "c": 1 }
```

| Field | Default | Bounds | Meaning |
| --- | --- | --- | --- |
| `x`, `y` | 0.5, 0.5 | 0..1 | Spot centre in source UV. |
| `r` | 0.02 | 0.003..0.2 | Radius normalized to image height (X distance scaled by `srcAspect`). |
| `dx`, `dy` | 0.05, 0 | -0.5..0.5 | Source patch offset in source UV. |
| `g` | 1 | 0.5..2 | Tone-match gain for heal (multiplies sampled patch). |
| `c` | absent | `1` | Hard clone: copies source patch as-is with firm edge. |

Shader: `d = length((s - xy) * vec2(srcAspect,1)) / r`; if `d < 1`, sample
`q` at `s + (dx,dy)`; clone (`c`) → `mix(c, q, smoothstep(1, 0.78, d))`;
heal → `mix(c, q * g, smoothstep(1, 0.45, d))`. Spots beyond 48 are dropped.
No generative fill; choose `dx/dy` on matching texture and use `g` for
luminance mismatch.

---

## 7. Geometry (`geo`)

```json
{ "crop": [0, 0, 1, 1], "angle": 0, "rot": 0, "flipH": false, "flipV": false,
  "perspV": 0, "perspH": 0, "aspect": "orig" }
```

| Field | Default | Bounds | Behavior |
| --- | --- | --- | --- |
| `crop` | `[0,0,1,1]` | x,y 0..0.98; w 0.02..1-x; h 0.02..1-y | `[x, y, w, h]` normalized to the rotated frame (`frameSize`: odd `rot` swaps w/h). |
| `angle` | 0 | -45..45 | Straighten rotation in degrees. |
| `rot` | 0 | rounded int mod 4 (-8..8 input) | 90° quarter-turns. |
| `flipH`, `flipV` | false | boolean | Mirror horizontally / vertically. |
| `perspV` | 0 | -100..100 | Vertical keystone. |
| `perspH` | 0 | -100..100 | Horizontal keystone. |
| `aspect` | `"orig"` | `orig, free, 1:1, 4:5, 5:4, 3:2, 2:3, 16:9, 9:16` | Crop aspect constraint/metadata; actual framing is `crop`. |

Matrix order in `geoMatrix`: crop → aspect centring → rotate(angle) →
perspective → flip → quarter rotation. `outSize` = `max(8, round(fw*cropW))` ×
`max(8, round(fh*cropH))`. `fitCrop(img, geo, base)` shrinks a crop about its
centre (binary search, 22 iterations) until all four output corners map inside
the source (`cropInside`), so rotation/perspective never exposes empty edges.
`perspV/perspH` scale by `0.55` in the projective row; `angle` rotates in
source UV.

---

## 8. Frame, date, and text

- `frameLayout`: when `style !== "none"` or `aspect !== "fit"`, outer canvas
  grows by paper margins based on `size/100 * min(ow,oh)`; special styles:
  - `film`: top/bottom = `max(11% minSide, b)`, left/right = `max(3.5% minSide, b*0.4)`;
    draws 35 mm sprocket rebate, "VIGNETTE 400", frame numbers.
  - `instant`: `s = max(5% minSide, b)`, bottom = `s*3.6`.
  - `rounded`: corner radius `3.5% minSide`.
  - `ticket`: right stub `max(36% minSide, s*4)`, perforation + notches.
  - `scrap`: bottom `s*1.6`, two tape strips.
  - `gallery`: mat `max(13% minSide, b*2.2)`, caption bottom `s*1.35`.
- Paper colors: white `#f6f4ef`, black `#0b0b0b`, film `#0c0b0a`, instant
  `#f2efe7`, rounded `#f6f4ef`, ticket `#efe5cf`, scrap `#fbfaf6`, gallery
  `#f7f6f2`; `color` uses `frame.color`; `none` uses `#ffffff`.
- Date imprint: orange compact-camera date back; `frame.dateText` overrides
  EXIF `taken` date (format `'YY  M  D`); sanitized to digits/space/`'`/`.`/
  `/`/`-`, max 12 chars.
- Text: up to 4 layers drawn on the outer frame coordinates (0..1), auto-shrunk
  if wider than 92% of the outer width; fonts: `sans` Grotesk (Inter/Helvetica),
  `serif` Didone (Playfair/Didot italic), `mono` Typewriter (Courier Prime),
  `hand` Script (Caveat), `wide` Display (Archivo 800), `mast` Masthead
  (Playfair 700). `size` is % of `min(outer w,h)`.

---

## 9. Export (`src/engine/export.ts`, `tiles.ts`)

| Option | Values / default | Behavior |
| --- | --- | --- |
| `fmt` | `jpg` (default), `png`, `webp` | PNG ignores `q`; JPEG/WebP use `q/100` (engine default 90; CLI default `--q 92`). WebP requires a browser canvas encoder (WebKit returns PNG; the CLI verifies `blob.type` and fails clearly instead of writing mislabeled bytes). |
| `q` | 1..100 | Encoder quality. |
| `maxBytes` | number | JPEG/WebP bisection between 0.35 and min(0.98, q/100), then downscales if still too big. |
| `long` | pixels | Long edge cap; full size if omitted; capped 16384 (4096 CPU). Minimum 8 px. |
| `sharp` | 0..3 (default 0) | Output sharpening mapped to `outSharp = [0, 0.4, 0.8, 1.3][sharp]` in `fs-fin` (luminance-protected unsharp). |
| `target` | `post` (1080×1350), `story` (1080×1920) | Cannot combine with `layout pair/split`. Scales full output to cover target (`max(W/fw, H/fh)*1.02`), forces frame aspect `4:5`/`9:16` when framed, then `coverInto` crops (vertical focus 0.42) or uses fill. |
| `fill` | `blur` or `#rrggbb` | Backdrop when `target` is unframed (`story` defaults to `blur`; `post` defaults to crop). |
| `layout` | `single` (default), `pair`, `split` | `pair`: before | after side-by-side with `max(2, round(w*0.012))` gap, dark `#0c0c0c` background, BEFORE/AFTER labels, long edge ≤4096. `split`: before on left half, white divider `max(2, round(w/600))`, BEFORE/AFTER labels. Before image = fresh recipe keeping only `geo` + `spots`, sharpness 0. |
| `frame` | true / false (`--no-frame`) | Disables frame/text/date composition on export. |
| `mark` | boolean | Adds small "edited in Photograph" corner mark. |
| `exif` | true / false (`--no-exif`) | JPEG only: writes a fresh APP1 with make/model/orientation 1/software `Photograph`/artist/copyright/exposure/f-number/ISO/date/bias/focal/focal35/lens/pixel dims. **GPS and all other source metadata are never copied.** PNG/WebP carry no EXIF writer here. |

`renderTiled` snapshots the recipe, opens its own `EngineSession`, renders in
1536 px tiles with overlap margin, forces alpha 255, and yields between tiles.
`fullOutSize` scales output by `origW/w` when working on a reduced proxy;
export refuses sizes larger than the working source (`Reopen the full-resolution
original before exporting at this size.`). Working with a RAW in `gl16` keeps
scene-linear headroom up to `uHi = 64`; JPEG/PNG/WebP and `gl8` operate on
sRGB display-referred pixels (`uHi = 1`).
