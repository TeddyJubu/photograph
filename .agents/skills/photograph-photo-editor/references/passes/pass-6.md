# Pass 6 — Color Grading, HSL & Creative Looks

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Give the image its **deliberate palette and mood** after correction (Pass 3), local light (Pass 4), and cleanup (Pass 5). In `fs-dev`, grading happens in OKLab after white balance, filmic shoulder, and user/Look curves: Look matrix is applied scene-referred before curves; Look tone tints/mono and `grade` act in OKLab; `hsl` bends 8 hue bands; `saturation`/`vibrance` and `grade` shape chroma. Skin hue is protected inside the Look block (pre-look skin likelihood around 52° ±12°, chroma 0.035–0.17) so Looks mostly change tone/depth rather than turning skin orange/green — but verify visually. One `look` field only: never stack a Look on a Look; check built-in Look `adj` + family `FAM_ADJ` + `fx` before pushing contrast/temp/grain/vignette manually.

### Pre-Edit Inspection Checklist

1. **Inspect current neutral baseline + render:**
   ```bash
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p6_before.jpg --long 1280
   ```
   Note `chroma`, `mean`, `fracClip`, neutral balance.
2. **Visual read:** palette already present (warm/cool anchors, foliage, sky, skin); what mood does Pass 0 ask for; does a complementary or analogous palette exist naturally (E-043/E-044); what should stay accurate (skin, brand/product colour, neutrals)?
3. **Look selection:** review the Look table below and its built-in `adj`, family `FAM_ADJ`, and `fx`. Prefer a Look that already matches the intent, then adjust `lookAmt`/`lookMood` and HSL/grade rather than fighting its built-in effects.
4. **Clipping check after any saturation/look move:** `render --clip`; check skin and vivid objects for lost detail (E-037).

### Step-by-Step Photograph Controls & Starting Ranges

#### Built-in Looks (28 + `none`) — check built-in effects first

| Look ID | Name | Family / tag | Built-in `adj` (scaled by `lookAmt`) | Family `FAM_ADJ` (scaled) | Built-in `fx` (scaled) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `none` | None | — | — | — | — | Neutral; grade manually |
| `marigold` | Marigold 64 | Classic / slide | contrast +16, vibrance +8; sat +5%, matrix, curves | — | grain 10/14/30, vignette −10 | Legacy; rich slide |
| `verde` | Verde 400 | Classic / fresh greens | contrast +4, highlights −18, shadows +10; sat −6% | — | grain 24/30/45 | Foliage/nature |
| `pacific` | Pacific 160 | Classic / portrait | contrast −8, highlights −22, shadows +16, vibrance +6; sat −10% | — | grain 12/22/35 | Soft portrait default |
| `lamplight` | Lamplight 800 | Night / blue night | contrast +8, shadows +8, temp −2, exposure −0.15; sat +4% | Night: exposure −0.6, blacks −8 | grain 34/40/55, halation 30, bloom 8 | Night; compensate exposure |
| `postcard` | Postcard 74 | Faded / faded | contrast −16, highlights −14, vibrance −8, temp +10; sat −18% | Faded: blacks +20, contrast −12, sat −3 | grain 30/46/60, vignette −16, bloom 10 | Legacy; faded matte |
| `cyanite` | Cyanite | Cinematic / bleach bypass | contrast +34, highlights −10, clarity +14; sat −52% | Cinematic: contrast +8, clarity +4 | grain 26/30/50 | High contrast mono-ish |
| `rosewater` | Rosewater | Faded / pastel | contrast −10, shadows +20, highlights −10, exposure +0.15; sat −14% | Faded | grain 8/18/30, bloom 12 | Legacy; pastel |
| `crossbath` | Cross Bath | Classic / cross process | contrast +26, vibrance +10; sat +12%, channel curves | — | grain 18/26/50, vignette −14 | Legacy; E-148 analogue |
| `peelapart` | Peel-Apart | Faded / instant | contrast +6, highlights −26, shadows +6; sat −12% | Faded | grain 14/34/40, vignette −22, bloom 20, halation 12 | Legacy; instant film |
| `ashgrove` | Ashgrove 100 | Mono / soft mono | contrast +10; mono weights [.30,.56,.14] | — | grain 14/16/30 | Soft B&W |
| `cinder` | Cinder 400 | Mono / B&W punchy | contrast +36, clarity +12, blacks −8; mono [.48,.44,.08] | — | grain 52/44/70, vignette −12 | Punchy B&W |
| `selenium` | Selenium | Mono / B&W toned | contrast +16, shadows +6; mono [.25,.60,.15]; tone tints ts [0.006,−0.022], th [0.006,0.020] | — | grain 22/26/45 | Toned B&W |
| `amber` | Amberline | Warm / warm print | contrast +8, highlights −12, shadows +8, temp +14, vibrance +6; sat +2% | Warm: temp +10, tint +2 | grain 12/22/35, bloom 8 | Warm print |
| `saturday` | Saturday 64 | Classic / rich colour | contrast +14, highlights −12, shadows +4, vibrance +6; HSL bends (blue/red/green/cyan) | — | grain 10/14/30, vignette −12 | Vivid sky/foliage |
| `apricot` | Apricot 200 | Warm / soft warm | contrast −4, highlights −18, shadows +12, exposure +0.08, temp +6; sat −4%, HSL | Warm | grain 10/22/30, bloom 10 | Soft warm portrait |
| `nordlys` | Nordlys | Cool / crisp cool | contrast +10, highlights −14, shadows +6, temp −8, vibrance +6; HSL | Cool: temp −12, tint −1, vibrance +4 | grain 6/14/25 | Crisp cool |
| `paper` | Paper Moon | Faded / pastel matte | contrast −10, highlights −16, shadows +14, exposure +0.06; sat −10%, HSL | Faded | grain 12/26/35, bloom 8 | Airy matte |
| `goldenhr` | Golden Hour | Warm / late sun | contrast +6, highlights −20, shadows +14, temp +5, tint +1, vibrance +8; sat +4%, HSL | Warm | grain 8/18/30, bloom 8, halation 8 | Golden hour |
| `sienna` | Sienna | Warm / terracotta | contrast +14, highlights −10, temp +4, vibrance +2; sat −4%, HSL | Warm | grain 16/26/40, vignette −10 | Earthy warm |
| `glacier` | Glacier | Cool / clean cool | contrast +10, highlights −10, temp −16, vibrance +4, exposure +0.05; sat −6% | Cool | grain 6/14/25 | Legacy; clean cool |
| `nordic` | Fjord | Cool / muted blue-green | contrast −4, highlights −18, shadows +12, temp −8, vibrance −10; sat −22% | Cool | grain 14/24/40 | Legacy; muted cool |
| `haze` | Overcast | Cool / soft cool | contrast −14, highlights −16, shadows +18, temp −6, exposure +0.1; sat −16% | Cool | grain 10/20/30, bloom 10 | Legacy; soft cool |
| `linen` | Linen | Faded / airy matte | contrast −18, highlights −8, shadows +22, exposure +0.18, vibrance −12, temp +6; sat −20% | Faded | grain 10/22/30, bloom 8 | Legacy; airy matte |
| `tealhour` | Teal Hour | Cinematic / teal and orange | contrast +16, highlights −14, shadows +4, vibrance +4; HSL strong blue/cyan/green bends | Cinematic | grain 12/24/40, vignette −14, halation 8 | Teal-orange |
| `dusk` | Dusk Reel | Night / tungsten night | contrast +12, highlights −20, shadows −4, temp −18, tint +6; sat −4% | Night | grain 30/36/50, halation 40, bloom 14, vignette −18 | Tungsten night |
| `neon` | Neon Rain | Night / night city | contrast +22, highlights −16, shadows −6, blacks −14, vibrance +14; HSL | Night | grain 18/30/45, halation 35, bloom 14, glow 4, vignette −16 | Neon city |
| `sodium` | Sodium | Night / street light | contrast +14, highlights −22, blacks −10, temp +1; sat −2%, HSL | Night | grain 26/36/55, halation 25, bloom 10, vignette −20 | Street lamps |
| `noir` | Noir | Mono / hard mono | contrast +48, clarity +18, blacks −16, highlights −12; mono [.40,.50,.10] | — | grain 30/30/60, vignette −26 | Hard B&W |

Look controls:
- `look`: one of the IDs above (or `none`). `lookAmt` [0,100] default 70 scales `adj`, `FAM_ADJ`, `fx`, matrix, curves, sat, HSL, tone tints; `lookAmt: 0` disables. Mono Looks stay monochrome at any nonzero `lookAmt` (strength blends tone only).
- `lookMood` [-100,100] adds family deltas: Classic (up Punchier: contrast +26, clarity +10, vibrance +10, highlights −6, blacks −8 / down Softer); Warm (temp +20, tint +3, vibrance +4 / Cooler); Cool (temp −18, tint −2, contrast +6 / Milder); Faded (blacks +26, contrast −16, saturation −10 / Less faded); Cinematic (contrast +16, vibrance +16, clarity +6 / Subtler); Night (exposure +0.35, shadows +16, bloom +14 / Darker); Mono (contrast +32, clarity +14, blacks −12 / Softer).
- **Family signatures:** Warm temp +10/tint +2; Cool temp −12/tint −1/vibrance +4; Faded blacks +20/contrast −12/sat −3; Cinematic contrast +8/clarity +4; Night exposure −0.6/blacks −8.

#### Manual colour controls

1. **HSL mixer (E-033):** `hsl` = 8 bands `[hue, sat, lum]`, each [-100,100], centres 28/58/100/142/196/256/304/340 (red/orange/yellow/green/aqua/blue/purple/magenta); hue ±100 = ±36°.
   - Skin/orange: `sat` −5..−15, `lum` +5..+10 when needed; always check skin when touching orange (band weights overlap).
   - Sky/blue: `lum` −10..−25, `sat` −10..−20 to deepen sky without banding; aqua `hue`/`sat` for cyan skies.
   - Foliage/green: `hue` +10..+20 toward yellow or −10..−20 toward aqua, `sat` −15..−30 for calm greens, `lum` ±5..15.
   - Keep deltas moderate; inspect smooth gradients for banding; remember one band affects all objects of that hue (E-033).
2. **Vibrance vs Saturation (E-037):** `vibrance` [-100,100] boosts muted colours more and protects skin (`fs-dev` weights by low chroma × skin factor); `saturation` [-100,100] is global. Typical `vibrance` +5..+25; `saturation` −10..−20 for muted/faded or +5..+15 for vivid. Don't stack both aggressively; chroma rolls off above C 0.14 in shader to limit clipping.
3. **Three-way grade (E-041):** `grade.sh` / `mid` / `hi` = `[hue 0..360, sat 0..100, lum -100..100]`, `blend` [0,100] def 50 (overlap of zones; higher = broader overlap), `balance` [-100,100] def 0 (shifts zone boundary).
   - Start with sat 5–15 on shadows and highlights, mid zero unless needed; e.g. cool shadows hue 200–220 sat 8–15, warm highlights hue 35–50 sat 6–12; lum ±5..±15 only if needed.
   - Legacy split toning: `blend: 100`, mid zero, wheel lum 0, shadow/highlight hue+sat plus `balance` (E-041). Don't confuse `balance` with `blend`; don't push both wheels to high saturation; don't let midtone tint overwhelm skin.
4. **Curves for looks (E-009, E-148, E-149):**
   - `curve.rgb`: matte/faded lifted black (move lower-left point up, add anchor above deepest shadows so midtones don't lift — E-149), filmic contrast S-curve (E-012), gentle fade (lower white output).
   - `curve.r`/`g`/`b`: cross-process colour shifts (E-148; or `crossbath` Look), tone-dependent casts (E-038); keep smooth and check channel clipping.
5. **Palette strategies:**
   - Complementary (E-043): warm subject vs cool surroundings (teal/orange via `tealhour`/`cyanite` or grade + HSL); one hue dominant, other accent; don't push skin orange.
   - Analogous (E-044): unify neighbouring hues via HSL; differentiate subject by luminance/saturation/texture.
   - Restrained cinematic (E-150): correct exposure/WB first; choose dominant bias + accent from scene colours; protect skin/neutrals.
   - Monochrome/toning (E-051, E-055, E-144): mono Looks (`ashgrove`/`cinder`/`selenium`/`noir`) or `saturation: -100`; restrained shadow/highlight tints via `grade`; no chemical toning in Photograph (E-143 external-only).
   - Gradient map / duotone (E-057, partial): mono Look + `grade` tints or `curve.r/g/b`; avoid flattening tonal separation.
   - Saturation by luminance (E-056, partial): use `grade` lum or masks with `MaskAdj.saturation`; no Lum-vs-Sat curve.
6. **Suggested sub-order:** Look (if any) at 50–80 → HSL corrections → vibrance/saturation → grade → curves → recheck skin/whites/clipping.

### Key Database Techniques

- **E-033/E-034/E-035** — HSL mixer, sampled colour range, object recolour with spatial mask + colour range (`hsl`, `color` mask + `int`, `MaskAdj.hue`/`saturation`).
- **E-036** — Selective Color (CMYK component sliders) is external-only; approximate with HSL bands/grade.
- **E-037** — Vibrance vs Saturation: vibrance for muted colours/skin gentleness; saturation for whole-palette change; inspect skin/vivid objects.
- **E-041** — Three-way colour grading and legacy split toning (`grade`, `blend`, `balance`); correct WB/exposure first.
- **E-042** — Creative 3D LUT is external-only; Photograph applies built-in Look LUTs only.
- **E-043/E-044** — Complementary and analogous palette principles; steer existing colours, keep dominance and subject separation.
- **E-051/E-055** — B&W conversion with digital colour filters / RGB channel mixer: mono Looks use fixed channel weights; no custom hue-family B&W mixer.
- **E-056/E-057** — Saturation by luminance and gradient map are partial (grade/masks/curves).
- **E-144** — Digital monochrome toning via mono Looks + restrained `grade` shadow/highlight tints.
- **E-146** — Film-stock/print emulation: start clean, choose a film-inspired Look, tune skin/shadows/colors, add grain/halation only if it supports the reference.
- **E-148** — Cross-processing digital analogue via `curve.r/g/b` or `crossbath`; no universal channel recipe.
- **E-149** — Matte blacks/faded curves: lift lower-left point up (not right), anchor above deepest shadows; or `paper`/`linen`/`postcard`.
- **E-150** — Cinematic grading with restrained palette: dominant bias + accent from scene, protect skin/neutrals.
- **E-151** — Profiles/presets as starting points: `look` + `lookAmt`/`lookMood`; save recipe JSON as reusable preset; don't bake scene-specific exposure/crop/WB.
- **E-201** — Palette harmony vs accent contrast: similar hues harmonize; stronger hue contrast makes a figure stand out; check lightness contrast too.
- **E-202** — Color-emotion associations are contextual; compare neutral vs graded with subject/context; no universal hue-emotion chart.
- **E-143** — Chemical toning is external-only darkroom; simulate tone digitally only.
- **E-146/E-155** — Film grain/halation built into several Looks; check effective values before adding more in Pass 7.

### Common Mistakes to Guard Against

- "Assuming an object contains only one hue." / "Darkening blue so heavily that a sky becomes uneven." / "Changing orange without checking skin." (E-033)
- "Sampling an atypical highlight." / "Narrowing the range so much that the edit looks patchy." / "Confusing a colour selection with an object selection." (E-034)
- "Using a global hue change for a single object." / "Missing coloured reflections on nearby surfaces." / "Leaving hard mask edges on soft or translucent boundaries." (E-035)
- "Converting to CMYK just to use the adjustment." / "Mistaking Absolute and Relative for equivalent settings." / "Assuming the Neutrals range affects only perfectly grey pixels." (E-036)
- "Stacking both controls aggressively." / "Treating Vibrance as a perfect skin mask." / "Trying to solve low tonal contrast with saturation alone." (E-037)
- "Using both wheels at high saturation by default." / "Confusing Balance with Blending." / "Allowing a midtone tint to overwhelm skin." (E-041)
- "Assuming the .cube extension specifies a colour space." / "Stacking LUTs without checking their domains." / "Expecting a LUT to correct exposure or white balance individually for each frame." (E-042)
- "Making every shadow cyan and every highlight orange." / "Pushing skin orange to fit the palette." / "Giving both hues equal intensity regardless of subject." (E-043)
- "Forcing unrelated colours into the palette." / "Making adjacent hues equally bright and saturated so the subject blends into the background." (E-044)
- "Discarding colour channels before mixing." / "Darkening skies until noise or halos show." / "Forgetting that a colour slider affects all objects of similar original hue." / "Discarding the color data before choosing the mix." (E-051)
- "Relying on the noisiest channel for the entire result." / "Using extreme or negative weights without checking edge artefacts and clipping." / "Confusing RGB channel weights with hue-family sliders." / "Giving a noisy channel too much weight." (E-055)
- "Removing colour from every dark area, including intentional coloured light." / "Making a steep transition that causes a visible change across a gradient." / "Using global desaturation to solve a tonal-range problem." (E-056)
- "Confusing Gradient Map with Gradient Fill." / "Selecting stops that flatten important tonal separation." / "Keeping full opacity when the original subject colour matters." (E-057)
- "Reversing gradient stops unintentionally." / "Making both ends so saturated that the image no longer reads as monochrome." (E-144)
- "Moving the black input right, which can clip shadows instead of lifting them." / "Flattening every shadow into the same gray." / "Using the identical curve on every frame." (E-149)
- "Grading before correcting inconsistent base exposures." / "Pushing complementary hues equally hard." / "Judging each frame in isolation." (E-150)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." / "Assuming a named profile exactly matches every scan or print of that stock." (E-146)
- "Assuming presets and profiles do the same thing." / "Saving scene-specific exposure or crop in a general-purpose look." / "Skipping checks on a second camera or lighting setup." (E-151)
- "Expecting every stock to produce the same cast." / "Crushing one color channel." / "Treating a digital look as chemically equivalent." (E-148)
- "Treating color harmony and overall preference as interchangeable." / "Increasing saturation across the whole frame to emphasize one accent." (E-201)
- "Using a universal chart such as 'blue means calm'." / "Mistaking strong saturation for a clearer emotional message." (E-202)
- "Assuming all papers shift to the same hue." / "Evaluating only the wet print." / "Treating toner as a substitute for proper fixing and washing." (E-143)

### Sub-Iteration & Rollback Protocol

- If using a Look: set `look` and `lookAmt` first (start 50–70), render, and inspect skin, whites, and shadows. Adjust `lookMood` or `lookAmt` before adding HSL/grade on top; remember Look `fx` already adds grain/vignette/halation/bloom.
- One colour family per HSL attempt; render after each. If sky banding or skin hue drift appears, roll back that band delta.
- If saturation/clipping appears on skin/vivid objects, lower `lookAmt`/`saturation`/`vibrance` or reduce the HSL sat move; check `render --clip`.
- If a grade tint overwhelms skin/neutrals, reduce grade sat or shift hue away from skin; if two attempts fail, roll back the grade and keep only a Look or HSL solution.
- If the Look's built-in grain/vignette/contrast feels heavy, lower `lookAmt` instead of cancelling with negative grain/vignette sliders (which can't go below 0 for grain and fights the Look).
- If an intended film/cross-process/toning result needs more than Photograph offers (chemical toning, custom LUT, gradient map stops), state the external-only limitation and approximate conservatively.
- Keep the Pass 6 checkpoint; Pass 7 detail/finishing should be evaluated on the final grade.

### Exit Gate Criteria

- [ ] Palette is coherent and supports the Pass 0 intent; subject still separates from background by hue/lightness/saturation.
- [ ] Skin hue/saturation plausible under the Look/grade for all people; no orange/green/magenta skin.
- [ ] Whites/neutrals believable or intentionally toned; no channel clipping (`--clip` + `fracClip` checked).
- [ ] No banding/patchiness in sky/gradients; no muddy shadows or crushed highlights from the grade.
- [ ] Look effects accounted for (no double grain/vignette/contrast/temp); only one Look; `lookAmt`/`lookMood` intentional.
- [ ] `validate` still passes; rendered preview inspected at fit + 100% on skin/sky.

---
