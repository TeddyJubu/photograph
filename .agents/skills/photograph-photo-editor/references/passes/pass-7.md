# Pass 7 — Detail, Noise, Sharpness & Finishing

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Finalize **texture, sharpness, noise, and analog/optical finish at output size**. Noise reduction runs in `fs-nr` before develop, so it affects detail and sharpening; sharpening runs in `fs-dev` with a Gaussian radius scaled to output pixels; finishing runs in `fs-fin` after develop — output sharpening, tilt/motion, diffusion/glow, halation/bloom (bright-pass pyramid), **post-crop vignette**, light leak, dust/scratches, grain, dither. Doing this after the grade means grain/vignette/halation are judged against final colours, and Look `fx` values are already visible in `effective()` — don't double-push them. Judge at the dimensions the viewer will see (E-147, E-208).

### Pre-Edit Inspection Checklist

1. **Render 100% detail crops and a delivery-size preview:**
   ```bash
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p7_fit.jpg --long 1280
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p7_shadow.png --crop-100 0.1,0.6,0.25
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p7_detail.png --crop-100 0.4,0.35,0.2
   ```
2. **Inspect:**
   - Flat shadow/high-ISO areas for luminance grain and colour speckles; hair/feathers/fabric for lost texture; edges for sharpening halos or halation red fringes.
   - Fit view and delivery-size render for grain size/strength, vignette corners, glow/bloom/leak/dust subtlety.
   - Check effective values: Look `fx` may already supply grain/vignette/halation/bloom/clarity (e.g., `cinder` grain 52, `noir` vignette −26, `neon` halation 35 + bloom 14 + glow 4). Don't stack on top blindly.
3. **Decide finish intent:** clean documentary/commercial vs filmic/analog (Pass 0); note destination size (grain and sharpening depend on output scale).

### Step-by-Step Photograph Controls & Starting Ranges

Apply in this order, rendering after each bounded change:

1. **Noise reduction (E-116, E-117):**
   - `nr` [0,100] luminance: start 0–15 low ISO/clean, 20–40 high ISO/night; check flat shadows + hair/fabric at 100%.
   - `nrColor` [0,100] chroma: start 20–50 high ISO/night (auto fixRecipe night: `nr: 35`, `nrColor: 50`); check small legitimate colour accents / narrow edges.
   - Don't stack strong sharpening to undo softness (brings noise back); don't treat coloured edge fringes as random noise (E-118).
2. **Sharpening (E-113, E-114, E-132, E-208):**
   - `sharpen` [0,150]: start 15–35 moderate, 40–70 crisp subject/product, 0 for soft/intentional blur; avoid aggressive on noisy/already sharpened files.
   - `sharpRadius` [0.5,3] def 1: start 0.8–1.2 for fine detail; 0.5–0.7 for low-ISO fine detail (E-132); larger radius for coarser edges risks halos.
   - `sharpDetail` [0,100] def 25: low values sharpen real edges only and hold halos; high values bring out fine texture (and noise).
   - `sharpMask` [0,100]: start 25–60 to restrict sharpening to edges and protect sky/skin/noise (smoothstep edge gate).
   - Creative local sharpening (E-114): small mask (subject/object/brush/radial) `MaskAdj.sharpen` +10..+30 (and `texture` +5..+15) on eyes, product lettering, focal textures; subtract from skin/bokeh if spill.
3. **Revisit presence if needed:** `texture` ±5..±15, `clarity` ±5..±15 (negative for dreamy finish); inspect halos/noise.
4. **Vignette (post-crop — E-026):**
   - `vignette` [-100,100]: negative darkens edges, positive lightens; start −8..−20 subtle, −20..−35 moody, 0 for clean product/catalogue.
   - `vigMid` [0,100] def 50 (midpoint: 0.15 + mid/100×0.7), `vigRound` [-100,100] def 0 (positive = round, negative = more rectangular), `vigFeather` [0,100] def 50 (softness: 0.04 + feather/100×0.5).
   - Apply only after final crop (Pass 1); check corners not muddy, no visible ring, no crushed edge highlights.
5. **Film grain (E-147):**
   - `grain` [0,100]: start 8–20 subtle, 20–40 film/B&W, 0 for clean/commercial; `grainSize` [0,100] def 25 (cell 0.7 + size/100×2.8 px), `grainRough` [0,100] def 50 (mix fine/coarse/clump).
   - Judge at intended output size, not only 100%; grain is luminance-dominant (small chroma) and responds less in deep shadows/highlights; don't confuse with colour noise.
6. **Halation & bloom (E-155):**
   - `halation` [0,100]: start 10–35 around bright sources (backlit, speculars, night lamps); highlight-driven red-orange tight scatter; check skin/outlines for red fringe; works when min(w,h) ≥ 48.
   - `bloom` [0,100]: start 5–20 wide neutral glow; subtle; don't use broad bloom as a substitute for localized halation.
7. **Diffusion / glow:**
   - `diffuse` [0,100]: start 5–20 for filmic highlight softening (mix with blur pyramid + slight lift); `glow` [0,100]: start 5–15 for dreamy screen glow; avoid hiding detail/geometry errors.
8. **Light leak (E-154):**
   - `leak` [0,100]: start 8–25 subtle; `leakType` [0,5] (0 edge wash, 1 corner burn/glow, 2 rainbow band, 3 corner glow, 4 film burn edge, 5 double edge), `leakRot` [0,360], `leakMode` [0,2] (0 screen, 1 add, 2 soft-light-like); `fxSeed` [0,999] def 7. Keep off faces/lettering; vary shape/seed across a series.
9. **Dust / scratches (optional analog):**
   - `dust` [0,100], `scratches` [0,100], `fxSeed` [0,999]; start 5–15 only for intentional analog styling; avoid on clean commercial/editorial.
10. **Creative blur (only if intended):**
    - `tilt` [0,100], `tiltPos` [0,100] def 50, `tiltWidth` [0,100] def 30, `tiltAngle` [-90,90]; `motion` [0,100], `motionAngle` [0,180] (global; can't mask off a sharp anchor — partial E-153). Skip unless Pass 0 intent calls for it.
11. **Output sharpening** is applied at export (`--sharp 0..3`) in Pass 9; if judging delivery sharpening now, render at the export long edge. Never sharpen then resize (E-115, E-120).

### Key Database Techniques

- **E-113** — Capture sharpening: restrained baseline on well-focused RAW; radius for edge scale; edge mask keeps flat areas quiet; won't rescue missed focus.
- **E-114** — Creative sharpening with a subject mask: eyes/lettering/textured focal points; subtract from skin/bokeh/spill.
- **E-115** — Output sharpening at final pixel size and medium; omit on reusable master or if lab/publication sharpens.
- **E-116/E-117** — Luminance NR (keeps texture) and colour NR (random speckles, not edge fringes); recheck sharpening and final size.
- **E-132/E-133/E-134** — Unsharp mask (`sharpen`/`sharpRadius`/`sharpDetail`/`sharpMask`); Smart Sharpen/high-pass are partial (no blur model/layer); RL deconvolution is external-only (E-135).
- **E-136** — AI denoise is external-only; conventional `nr`/`nrColor` only, and judge at 100% for texture loss.
- **E-138/E-139** — Moiré is external-only; banding/dither is partial (gl16 pipeline + `fs-fin` dither, 8-bit exports).
- **E-147** — Output-aware film grain: judge Amount/Size/Roughness at intended output size; don't bury skin/fine fabric.
- **E-152/E-153** — Synthetic DOF via mask `blur` (Pass 4, partial); directional motion blur via `motion`/`motionAngle` (global, partial).
- **E-154/E-155** — Light-leak simulation and highlight-driven halation; subtle, edge/source-linked, don't hide information.
- **E-026** — Post-crop vignette: after crop, soft transition, don't muddy corners/highlights.
- **E-208** — Sharpen for perceived detail and output size; not a substitute for focus; judge at delivery size.
- **E-132/E-208** — Radius small for fine details; threshold/mask protects low-contrast skin/sky/noise.
- **E-161** — Naturalness review: inspect at 100% and delivery size; reject implausible texture/edges.

### Common Mistakes to Guard Against

- "Smoothing until surface texture disappears." / "Using strong sharpening to undo the softness and bringing the noise back." (E-116)
- "Treating colored edge fringes as random noise." / "Removing small legitimate color accents along with speckles." (E-117)
- "Sharpening noisy shadows along with real edges." / "Stacking strong camera and editor sharpening." (E-113)
- "Sharpening the whole subject instead of the intended features." / "Leaving a visible transition at the mask boundary." (E-114)
- "Using a large radius for small details." / "Setting the threshold so high that wanted low-contrast texture receives no sharpening." (E-132)
- "Picking Motion Blur for general softness." / "Turning up Amount before matching the radius to the actual blur." (E-133)
- "Choosing a radius that produces wide halos." / "Leaving the full layer strength on grain, pores or bokeh." (E-134)
- "Assuming more iterations always recover more usable detail." / "Using a Gaussian model for obvious directional blur." (E-135)
- "Stacking strong conventional denoise on top of AI denoise without checking texture." / "Batching one intensity across images with very different noise." / "Judging only smooth patches." / "Mistaking denoised texture for recovered fact." / "Applying identical strength to every frame regardless of noise." (E-136)
- "Treating preview-only aliasing as a defect in the file." / "Assuming a chroma correction will remove every brightness pattern." (E-138)
- "Expecting conversion of an already posterized 8-bit file to 16-bit to restore lost tones." / "Adding enough dither to create obvious grain." (E-139)
- "Judging grain only at 100%." / "Making grain compete with skin or fine fabric." / "Mistaking colored sensor noise for added film grain." (E-147)
- "Blurring every background object by the same amount." / "Leaving cutout halos around hair." / "Adding conspicuous bokeh to a scene with no plausible bright sources." (E-152)
- "Choosing a streak direction inconsistent with the action." / "Blurring the sharp anchor as heavily as the moving area." (E-153)
- "Applying an opaque orange stripe." / "Using the identical shape on consecutive images." / "Confusing a leak with highlight-triggered halation." (E-154)
- "Applying a uniform orange glow." / "Using broad bloom as a substitute for a localized halo." / "Adding the same strength to diffuse and specular highlights." (E-155)
- "Finishing a crop-relative vignette before choosing the crop." / "Leaving a dark ring or muddying small edge highlights." (E-026)
- "Sharpening for delivery and then resizing again." / "Sharpening an export and applying a second output pass in the print workflow." (E-115)
- "Judging solely at high zoom." / "Sharpening noise, skin, and background as strongly as the intended detail." / "Accepting halos as evidence of sharpness." (E-208)
- "Sharpening a deliberately diffused makeup edge." / "Erasing shimmer as if it were noise." (E-072)
- "Smoothing until surface texture disappears." (E-116)
- "Oversharpening edges to compensate for heavy denoise." (E-180)
- "Smoothing away feather or fur texture." (E-180)
- "Approving a thumbnail without checking the edges." / "Trying to hide bad geometry with grain or blur." (E-161)

### Sub-Iteration & Rollback Protocol

- Order: NR → sharpening (radius first, then amount, then detail/mask) → vignette → grain/halation/bloom/other finish, one control per attempt.
- If texture becomes waxy/plastic, reduce `nr`/`nrColor` first; if sharpening halos appear, lower `sharpen` or `sharpRadius`, raise `sharpMask`, or lower `sharpDetail`; if noise returns, don't raise sharpening — roll back.
- If grain looks right at 100% but gritty at delivery size, lower `grain`/`grainSize` and re-render at export long edge; if halation produces red fringes on skin, lower `halation` or note that it is source-thresholded only by bright-pass pyramid.
- If vignette muddies corners, lower magnitude/raise `vigFeather`; if a Look already added vignette/grain/halation/bloom, reduce `lookAmt` or lower the manual addition rather than stacking.
- After 2–3 failed attempts on a finish effect, revert to checkpoint and either drop the effect or accept a cleaner finish.
- Keep the Pass 7 checkpoint for Pass 8 comparison; don't let finishing hide geometry/mask errors (E-161).

### Exit Gate Criteria

- [ ] Detail reads crisp at delivery size without halos; radius/amount/mask balanced; 100% and fit view both hold.
- [ ] Noise controlled in shadows/skin without waxy texture loss; colour speckles gone without killing small colour accents.
- [ ] Grain/leak/halation/bloom/dust subtle at intended output size and consistent with intent; not hiding information.
- [ ] Vignette follows final crop, soft transition, corners not muddy or crushed.
- [ ] Effective values don't double-count Look `fx`; no sharpening-before-resize conflict.
- [ ] Rendered preview inspected at fit, 100%, and delivery-size long edge; telemetry/clipping still healthy.

---
