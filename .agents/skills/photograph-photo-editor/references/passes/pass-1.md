# Pass 1 — Geometry, Framing & Optical Cleanup

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Fix framing and optical errors **before** tone and colour. In `fs-geom`, geometry (crop, rotation, perspective, lens distortion) and optical corrections (CA, defringe) act on the source image and set the coordinate frame for everything downstream: spots are in source space, masks are mapped through the geometry matrix, and the finishing vignette is **post-crop**. Correcting lens distortion and perspective before cropping matches E-105 → E-106 → E-107; cropping first can lock in wrong geometry or remove pixels needed for straightening. Composition decisions (thirds, leading lines, negative space, figure-ground) belong here because they determine the final frame.

### Pre-Edit Inspection Checklist

1. **Inspect current state** (with the Pass 0 checkpoint recipe if any):
   ```bash
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p1_before.jpg --long 1280
   ```
   Check output dimensions and aspect; confirm whether the file already has embedded lens corrections (E-105).
2. **Visual checklist:**
   - Horizon level? Check true horizon, not a sloping shoreline or receding architectural edge (E-107).
   - Verticals/horizontals: do building edges, door frames, poles lean? Is convergence from camera tilt or lens distortion? (E-106 vs E-105)
   - Straight lines near corners bowed (barrel) or pinched (pincushion)?
   - Coloured fringes (purple/green) on high-contrast edges near corners at 100% (`render --crop-100 0.05,0.05,0.25` etc.) — E-118/E-119.
   - Corner falloff/vignetting from the lens (distinct from a creative post-crop vignette planned for Pass 7).
   - Crop: dead space, clipped limbs/heads, tangencies, subject placement, headroom, room for gaze (E-207), foreground/background planes (E-200), competing edges.
3. **Destination geometry:** required aspect ratio and pixel dimensions from Pass 0; check that the cropped region retains enough pixels for target output (effective PPI = pixels / print inches — E-122).

### Step-by-Step Photograph Controls & Starting Ranges

Apply in this order; render after each bounded change.

1. **Lens distortion & vignetting (manual profile equivalent — E-105):**
   - `lensDist` [-100,100]: positive corrects barrel distortion, negative corrects pincushion (per `fs-geom`). Start ±5..±20; check straight lines at edges; stop when lines are straight, not when corners bulge.
   - `lensVig` [-100,100]: positive corrects lens vignetting. Start +10..+30 only if corners are darker from the lens; leave intentional falloff alone.
   - Do not use `lensDist` to fix converging verticals (that is `perspV`/`perspH`).
2. **Chromatic aberration & defringe (E-118, E-119):**
   - `ca` [-100,100] (channel scale correction, scaled 0.014 in shader); start ±10..±40; inspect two or more corners at 100%.
   - `defringeP` and `defringeG` [0,100]: apply only if purple/green fringes remain after `ca`; start 10–40, stop when fringe stops drawing attention; check foliage/clothing of similar hue elsewhere.
3. **Perspective / keystone (E-106):**
   - `geo.perspV` [-100,100] for converging verticals (camera tilted up/down); start ±5..±25 for interiors/façades.
   - `geo.perspH` [-100,100] for skewed horizontals; start ±3..±15.
   - Inspect for stretched furniture, people, or room proportions; back off if convergence correction creates unnatural stretching.
4. **Rotation & flips:**
   - `geo.rot` 0–3 (90° steps) for orientation; `geo.flipH` / `geo.flipV` only for genuine mirror/scan needs (not for likeness changes).
   - `geo.angle` [-45,45] fine straightening; typical ±0.3–2°. Rotation crops corners — check for blank/transparent edges or lost subject parts.
5. **Crop & aspect (E-107):**
   - `geo.crop` `[x, y, w, h]` normalized 0..1 (bounds: x ≤ 0.98, y ≤ 0.98, w ≤ 1−x, h ≤ 1−y, min 0.02); `geo.aspect` (`orig|free|1:1|4:5|5:4|3:2|2:3|16:9|9:16`).
   - Composition checks: point of interest / visual hierarchy (E-186), thirds as one option (E-192), leading lines ending at something worth seeing (E-193), frame-within-frame quieter than subject (E-194), true symmetry axis (E-195), visual weight balance by salience (E-196), purposeful negative space (E-197), readable figure-ground contour (E-198), simplify without stripping context (E-199), distinct depth planes (E-200), room for averted gaze (E-207), golden ratio as a comparison test only (E-217).
   - Leave pixels outside the crop untouched (non-destructive); keep crop ratio and minimum pixel needs for output.
6. **Verify geometry:** render fit view and 100% corners (`--crop-100 0,0,0.2`, `0.8,0.8,0.2`), plus `inspect` for output dimensions. Vignette (Pass 7) will be evaluated against this final crop.

### Key Database Techniques

- **E-105** — Lens-profile correction: apply calibrated distortion/vignetting/CA correction, don't double-correct embedded data, don't use it for leaning verticals. Photograph equivalent: manual `lensDist`/`lensVig`/`ca`.
- **E-106** — Guided perspective: correct converging verticals/horizontals from reliable scene lines; don't use genuinely sloped edges; don't over-stretch rooms/people; crop after transform.
- **E-107** — Non-destructive crop and straighten: complete lens/perspective first, rotate on a reliable reference, keep cropped pixels.
- **E-118/E-119** — Lateral CA channel realignment (`ca`), then targeted purple/green defringe (`defringeP`/`defringeG`) only where needed.
- **E-026** — Add a vignette only **after** setting the crop (post-crop `fs-fin`); it's a finishing effect, not lens correction.
- **E-186, E-192–E-200, E-207, E-217** — Composition and framing principles: POI, thirds option, leading lines, frame-within-frame, symmetry, visual weight, negative space, figure-ground, simplify, depth planes, gaze, golden-ratio test.
- **E-076, E-108, E-109, E-158** — External-only geometry: Liquify/reshape (requires explicit approval), focus stacking, panorama stitching, Generative Expand.
- **E-102** — Donor horizon/scale/perspective matching is external compositing (principle for checking horizon/scale in your own crop).

### Common Mistakes to Guard Against

- "Applying a second correction without checking what the file already received." (E-105)
- "Using a lens profile to fix leaning verticals." / "Trying to fix converging verticals with distortion correction alone." (E-105)
- "Using a genuinely sloped edge as a vertical reference." / "Drawing guides on the wrong lines." (E-106)
- "Correcting convergence so strongly that furnishings or people stretch." / "Stretching a small room to look larger." (E-106)
- "Cropping before checking the transform." / "Cropping too tightly before geometry correction." (E-106/E-107)
- "Leveling against a sloping shoreline or receding architectural edge." (E-107)
- "Checking only the center of the frame." (E-118)
- "Using broad desaturation instead of correcting channel alignment." (E-118)
- "Sampling adjacent real color instead of the fringe." / "Widening the hue range until foliage or clothing loses color." (E-119)
- "Using a crop to disguise an off-axis viewpoint that still shows unequal perspective." (E-195)
- "Treating a grid intersection as mandatory." / "Cropping away useful context to meet the grid." (E-192)
- "Assuming viewers will follow the same route." / "Giving a bright line more visual weight than its destination." (E-193)
- "Making the foreground frame brighter or busier than the subject." / "Creating awkward tangencies where the frame touches the subject." (E-194)
- "Counting objects instead of judging their prominence." / "Giving the counterweight equal importance and losing the subject." (E-196)
- "Leaving space without considering its shape or purpose." / "Confusing quiet space with a featureless or clipped background." (E-197)
- "Stripping away everything that gives the subject context." / "Removing real scene elements in documentary work where that would misrepresent the event." (E-199)
- "Equating background blur with spatial depth." / "Letting a foreground object block the main subject." (E-200)
- "Confusing a golden rectangle with subject placement on a spiral." / "Rotating and resizing overlays until some detail happens to fit." / "Interpreting a descriptive fit as causal evidence." (E-217)
- "Applying a slimming preset by default" / "Checking only the body and missing warped background lines" (E-076, for any external reshape)
- "Changing only PPI when the brief specifies pixel dimensions." (E-120, when sizing the crop)

### Sub-Iteration & Rollback Protocol

- One operation per attempt: lens distortion → CA/defringe → perspective → straighten → crop.
- If straightening exposes blank corners or clips the subject, reduce `geo.angle` or widen the crop; if perspective stretches faces/furniture, halve the `perspV`/`perspH` delta or roll back.
- If lens distortion and perspective appear to fight each other, roll back both and solve with one control at a time; never stack compensating errors.
- After 2–3 failed attempts on a geometry control, revert to the checkpoint and accept a less aggressive correction, or note that the source lacks pixels/resolution for the requested framing (don't fake with upscaling — E-137 is external-only).
- Re-check crop after any later change to `lensDist`/`perspV`; always keep the Pass 1 checkpoint as the base for Pass 2.

### Exit Gate Criteria

- [ ] Horizon level (or deliberately tilted) and verticals/horizontals plausible; no unintended keystone.
- [ ] No blank/transparent edges, no clipped subject parts, no lost essential context.
- [ ] Crop matches destination aspect and leaves enough pixels for target output dimensions/PPI.
- [ ] No visible purple/green fringe in corners at 100%; lens distortion/vignette corrected or intentionally retained.
- [ ] Subject placement/hierarchy serves the Pass 0 intent; thumbnail test reads the intended focal point first.
- [ ] Rendered preview inspected at fit view and 100% corners; `inspect` confirms output dimensions.

---
