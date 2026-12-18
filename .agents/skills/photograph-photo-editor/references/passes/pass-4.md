# Pass 4 — Local Masking, Lighting Sculpting & Focus Separation

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Direct the viewer's eye with **local light, depth, and colour** after the global baseline is clean (E-027, E-017). Masks are evaluated inside `fs-dev` and add per-pixel deltas to global parameters before develop, so a mask `exposure`/`shadows`/`dehaze`/`temp` is relative to the Pass 2/3 baseline; mask `blur` selects blur-pyramid levels for focus separation; mask `sharpen` adds to global sharpening; mask `noise` does edge-aware local NR. Do this before Pass 5 retouching so skin/spots are judged in final local lighting, and before Pass 6 grading so the grade sits on a shaped image. **Hard budget: 10 mask slots total including every boolean component.**

### Pre-Edit Inspection Checklist

1. **Inspect with the current recipe and plan slot budget:**
   ```bash
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p4_before.jpg --long 1280
   ```
2. **Visual read:** where does the eye go first (Pass 0 POI)? Is the subject darker than the background (backlit)? Are there bright distractions at edges? Does the background compete in tone/colour/detail? Are there mixed light zones (window vs lamp, neon vs shade)? Is the skyline/hair edge complex?
3. **List needed masks** (head + components) and count slots:
   - Portrait: subject/skin (1) + background (1) + eyes (1) + teeth (1) + radial dodge/burn (1) = 5 slots.
   - Landscape: sky (1) + linear foreground (1) + radial light (1) = 3 slots.
   - Mixed lighting: subject (1) + window/daylight zone (1) + warm lamp zone (1) = 3 slots.
   - Remember each `add`/`sub`/`int` component consumes a slot; combine or reuse before adding.
4. **Check auto-mask support:** `sky`, `subject`, `skin`, `background`, `object` (object needs `--point u,v`). For complex edges plan `--refine` and `edgeShift`/`edgeFeather`.

### Step-by-Step Photograph Controls & Starting Ranges

1. **Create the head mask** (one per attempt):
   ```bash
   node scripts/photograph_cli.mjs auto-mask <photo> --recipe recipe.json \
     --kind sky --refine --edge-shift 0 --edge-feather 5 \
     --name "Sky" --out-recipe recipe.json --overlay-out mask_sky.png
   ```
   - Kinds: `sky` (E-091), `subject` (E-090), `skin` (portrait/skin colour), `background`, `object` with `--point u,v` (E-090).
   - Inspect the overlay PNG (`--mask-overlay <idx:ruby|bw|outline>` in `render`) at fit and 100% before applying adjustments.
2. **Refine / combine:**
   - `--refine`, `edgeShift` [-50,50] (inward/outward shift), `edgeFeather` [0,100]; raster masks are 768×768 over source UV.
   - Boolean components: `--op add|sub|int --group <headIdx>`; e.g. subtract trees/roof from sky (`sub`), intersect object with `color` mask (E-035). `groupInvert` flips the combined group; `invert` flips a single mask; `opacity` 0..100; `on` toggles.
   - Manual types in recipe JSON: `linear` (`p0`, `p1` normalized, default [0.5,0.2]→[0.5,0.55]) for sky/foreground gradients (E-019); `radial` (`c`, `r` [0.01,3], `rot` ±180, `feather` 0..100 def 55) for light pools (E-020); `lum` (`lo`/`hi` 0..100, `smooth` 0..100 def 30) for tonal masks (E-018); `color` (`lab` [L 0..1, a/b -0.5..0.5], `tol` 1..100 def 30) for sampled colours (E-034/035); `layer` for an adjustment layer group head.
3. **Apply only `MaskAdj` fields (16 fields):**
   - `exposure` [-4,4], `contrast`/`highlights`/`shadows`/`whites`/`blacks`/`temp`/`tint`/`hue`/`saturation`/`texture`/`clarity`/`dehaze`/`sharpen` [-100,100], `noise`/`blur` [0,100].
   - **No local vibrance, curve, HSL, grade, or Look.** Use `saturation`/`hue` for local colour; use `type: "layer"` groups for local tone with boolean components.
4. **Typical starting ranges (render after each):**
   - **Subject lift (backlit):** `exposure` +0.25..+0.6 (up to +0.8–1.2 for strong backlight per `subjectLift` logic: target ~0.52, backlit EV clamp 0.6–1.5, shadows +22, contrast +8); non-backlit subject +0.1..+0.3, contrast +5..+10, clarity +4..+8.
   - **Sky control:** `exposure` −0.15..−0.4, `dehaze` +10..+20, `saturation` +5..+15, `highlights` −10..−30 (auto fixRecipe sky: exposure −0.3, dehaze 15, sat 8; with `saturday` Look clamp sky exposure to −0.15).
   - **Background separation:** `exposure` −0.1..−0.3, `blur` 30..60 (start 30–45 for natural falloff; `fs-dev` blends through blur pyramid via smoothstep), `clarity` −5..−15, `saturation` −5..−15, `texture` −5..−10. Keep subject edges clean; avoid cutout halos (E-152 partial).
   - **Radial dodge/burn:** `exposure` ±0.1..±0.3 with high feather (60–85); invert if the effect lands on the wrong side (E-020).
   - **Linear sky/foreground:** sky `exposure` −0.2..−0.5 / `highlights` −15..−30; foreground `exposure` +0.2..+0.5 / `shadows` +10..+30; align gradient with the actual light transition (E-019).
   - **Luminosity masks:** highlights `lo` 55–85, `hi` 100, `smooth` 25–45 for clouds/specular control; shadows `lo` 0–15, `hi` 30–50 for dark-area shaping (E-018).
   - **Mixed lighting zones (E-039):** second-illuminant mask `temp`/`tint` ±5..±25, feather overlap; local skin `temp`/`tint`/`hue`/`saturation` ±3..±15 (E-040, E-066).
   - **Eyes / teeth / facial features:** iris/eye radial or tiny brush `exposure` +0.05..+0.15, `texture` +5..+15, `sharpen` +10..+30 (E-069); eye whites `saturation` −5..−15, small `tint`/`hue` (E-070); teeth `saturation` −10..−25, optional `exposure` +0.05..+0.15 (E-071); under-eye radial `exposure` +0.1..+0.25 high feather (E-067); broad facial dodge/burn ±0.05..0.2 (E-064); micro ±0.03..0.1 (E-063).
   - **Focus separation (E-114, E-152):** subject `sharpen` +10..+30, background `blur` 30..60; check 100% edges and transition.
   - **Landscape single-RAW (E-172):** sky mask + foreground gradient + local dehaze; subtract trees/ridgelines from sky.
5. **Verify each mask:** render with `--mask-overlay <idx:ruby|bw|outline>` and 100% crops on boundaries (hair, glasses, skyline, branches, product edges); toggle masks off/on; check no halo, spill, visible transition, or double-counted adjustment. Check total slot count ≤ 10.

### Key Database Techniques

- **E-017** — Dodge/burn to direct attention and shape form: separate soft brush masks, build exposure in passes, check fit + close.
- **E-018** — Luminosity masks (`lum` `lo`/`hi`/`smooth`) target lights/darks/bands; combine spatially when unrelated areas share tone.
- **E-019/E-020** — Linear gradient for edge-to-edge transitions; feathered radial for off-centre pools of light; avoid narrow stripes/too little feather.
- **E-090/E-091** — Subject/object selection and sky selection via `auto-mask`; inspect overlay for gaps/spill, refine.
- **E-092/E-093/E-094** — Non-destructive masks, edge refinement, hair/fur edge refinement (raster/refine partial).
- **E-097** — Blend-If tonal masking analogue: `lum` mask with smooth falloff.
- **E-035** — Recolour one object with spatial head mask + `int` `color` range component + `MaskAdj.hue`/`saturation`.
- **E-039/E-040** — Mixed lighting by illumination zone; local skin colour without flattening.
- **E-063/E-064/E-067/E-069/E-070/E-071** — Micro/broad dodge-burn, under-eye, iris/catchlight, eye-white, teeth via small masks.
- **E-140/E-141** — Darkroom dodging/burning analogues: feathered mask exposure up/down; don't hard-mask soft transitions or burn every corner.
- **E-152/E-159** — Synthetic depth of field (`MaskAdj.blur`, partial) and depth-aware relighting (subject/background masks + exposure, partial).
- **E-157** — AI-assisted masking with manual refinement; verify each synced mask individually.
- **E-172** — Single-RAW landscape local tonal control: sky mask + gradient + local dehaze; watch ridge halos.
- **E-198** — Figure-ground separation via local tone/focus; fix bright mergers instead of just blurring.

### Common Mistakes to Guard Against

- "Drawing obvious streaks with a hard or full-strength stroke." / "Brightening shadows in a way that contradicts the scene's light direction." (E-017)
- "Expecting a brightness-based mask to recognize objects." / "Narrowing the mask so much that its falloff becomes visible." (E-018)
- "Making the fade so narrow that it looks like a stripe." / "Darkening trees or buildings just because they extend into the sky." (E-019)
- "Using too little feathering." / "Applying the effect to the wrong side of the ellipse." (E-020)
- "Treating the overlay as proof that the selection is accurate." / "Amplifying a small edge error with a large exposure change." / "Assuming a synced mask works on every frame." (E-157)
- "Assuming the detected subject is the one the client intended." / "Missing background trapped between limbs, handles, or spokes." (E-090)
- "Darkening the sky enough to expose halos along the skyline." / "Missing sky visible between branches or through openings." (E-091)
- "Softening a hard object edge until it becomes visibly transparent." / "Painting on the pixel layer by accident." (E-092)
- "Judging the edge from marching ants alone." / "Using global Feather to hide a problem confined to one corner." (E-093)
- "Brushing well inside solid hair and making it transparent." / "Confusing background color spill with missing strands." (E-094)
- "Leaving a visible transition at the mask boundary." / "Sharpening the whole subject instead of the intended features." (E-114)
- "Darkening the sky enough to expose halos along the skyline." / "Creating halos along a ridge." / "Lifting all shadows to the same brightness." (E-172)
- "Brightening every pore shadow." / "Retouching only with the check layer on." / "Lifting the subject's overall skin tone instead of correcting local spots." (E-063)
- "Forcing both sides of the face to match." / "Erasing the natural nose or cheek shadow." / "Brightening dark skin toward an unrelated reference." (E-064)
- "Making a bright stripe under the eye." / "Using cheek texture to replace the lower lid." / "Forcing identical correction on both eyes." (E-067)
- "Sharpening the entire eye socket." / "Turning the pupil gray." / "Making both eyes equally bright despite directional light." (E-069)
- "Painting white over the sclera." / "Desaturating the tear duct and lids." / "Removing all veins and shading." (E-070)
- "Whitening gums and gaps." / "Making teeth blue-gray." / "Making every tooth the same brightness." (E-071)
- "Using one reference hue for several people." / "Uniforming natural cheek color away." / "Letting the mask spill onto lips or blond hair." (E-066)
- "Blurring every background object by the same amount." / "Leaving cutout halos around hair." / "Adding conspicuous bokeh to a scene with no plausible bright sources." (E-152)
- "Brightening the subject while leaving incompatible reflections or shadows." / "Ignoring a visible depth boundary." / "Using relighting to disguise missing capture detail." (E-159)
- "Blurring the background without fixing a bright merger." / "Adding a visible halo while trying to separate the subject." (E-198)
- "Setting a global compromise that leaves the subject wrong." / "Drawing a sharp boundary through a gradual light transition." (E-039)
- "Holding the darkroom paddle still." / "Using a hard digital mask on a soft lighting transition." / "Lifting shadows until noise dominates." (E-140)
- "Leaving a dark line at a horizon." / "Burning every corner by habit." / "Expecting a featureless clipped highlight to regain texture." (E-141)

### Sub-Iteration & Rollback Protocol

- One mask per attempt: create head → inspect overlay → refine edges → apply small `adj` → render + inspect. Never add two masks and then adjust both blindly.
- If an edge error is visible at 100%, fix the mask (`--refine`, `edgeShift`, `edgeFeather`, `sub`/`int` component) **before** increasing the adjustment; large exposure deltas amplify small mask errors.
- If a sky/ridge halo appears, lower `dehaze`/`exposure` deltas or subtract foliage/buildings; if it persists after 2–3 attempts, roll back and accept the global Pass 2 result.
- If the slot budget is full, simplify: merge roles (e.g. one subject mask carrying exposure + clarity), remove masks that don't visibly earn their slot, or choose a linear/radial gradient instead of a raster mask.
- If two attempts with one mask type fail, switch type (radial ↔ brush ↔ lum ↔ linear) rather than pushing the same mask; roll back to checkpoint if local light starts contradicting the scene's light direction.
- Keep the Pass 4 checkpoint; Pass 5 spots/retouch and Pass 6 grading build on it.

### Exit Gate Criteria

- [ ] Focal subject reads first at fit view and thumbnail; local light follows the scene's light direction.
- [ ] Background/focus separation is natural; no visible mask edges, halos, spill, or cutout rings at 100%.
- [ ] Every mask is on and earns its slot; total slots ≤ 10 (including boolean components).
- [ ] Overlay inspected for each mask (`--mask-overlay`); sky/hair/glasses/ridge boundaries clean.
- [ ] Local colour/skin corrections plausible; no local adjustment exceeding ±1 EV without backlit rationale (mask `exposure` max ±4 allowed but justify).
- [ ] No local contrast/clarity/dehaze artefacts; rendered preview inspected at fit + 100% crops.

---
