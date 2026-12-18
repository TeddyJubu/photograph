# Pass 5 — Cleanup & Subject Retouching

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Remove **transient distractions** and refine the subject **without changing identity or documentary content**. Spots run in `fs-geom` before NR and develop, so they are tone-matched to the source pixels (`g` 0.5–2; `c: 1` hard clone); masks in Pass 4 already established the final local light, so skin/eye/teeth adjustments here sit in the right lighting context. E-058 triage governs what may be touched; E-082–E-085 and E-162 govern consent/disclosure. Photograph has no Liquify, frequency separation, generative fill, or AI retouch — those are external-only (E-065, E-076, E-079–E-081, E-086–E-089, E-169, E-175).

### Pre-Edit Inspection Checklist

1. **Render 100% crops of critical areas:**
   ```bash
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p5_face.png --crop-100 0.35,0.25,0.3
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p5_sky.png --crop-100 0.6,0.05,0.25
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   ```
   Check face/skin, eyes, teeth, hair edges, product labels, sky/corners for sensor dust, and background for small distractions.
2. **Triage every mark (E-058):** transient blemish/dust/litter vs permanent freckle/mole/scar/expression line vs meaningful documentary detail. Remove only what distracts from expression/intended focal point; keep likeness.
3. **Ethics/consent check:** is retouching permitted by the brief/use class? Documentary/editorial limits (E-085), cosmetic claims (E-084), disclosure thresholds (E-083), approval for material changes (E-082, E-162).
4. **Spot budget:** count needed spots (≤ 48). Choose donors on the same plane, texture scale, lighting, and edge direction.

### Step-by-Step Photograph Controls & Starting Ranges

1. **Small blemishes / dust / spots — `spots` (E-059–E-061):**
   - Each spot: `{x, y, r, dx, dy, g, c?}` — `x,y` 0..1 source coords; `r` 0.003–0.2 (just larger than the mark); `dx,dy` offset to donor (typically 0.02–0.08); `g` 0.5–2 tone match (start 1.0; adjust ±0.05–0.2 if patch is darker/lighter); `c: 1` for hard clone (seams/outlines/edges), omit `c` for tone-matched heal (skin/dust/smooth areas).
   - One dab/spot per defect; don't paint over a whole cheek or group of spots with one oversized spot; resample donor for adjacent spots to avoid repeating texture.
   - Verify each spot at 100% (`--crop-100` around the location); if tone/texture/edge mismatches, delete the spot and choose a new donor or switch heal↔clone.
2. **Skin texture/tone refinement via masks (after Pass 4 subject/skin mask):**
   - Softening (use sparingly, never plastic): skin mask `texture` −5..−20, `clarity` −3..−10, `noise` 5..20 (edge-aware local NR), `blur` 0..15 (only if needed; high risk of plastic look). Keep pores/expression; check at 100% and delivery size.
   - Even tone / colour: skin mask `temp`/`tint` ±3..±10, `hue` ±3..±10, `saturation` ±5..±15 (E-066, E-040); exclude lips/eyes/hair; preserve blush and per-person variation.
   - Facial form dodge/burn: broad radial/brush `exposure` ±0.05..±0.2 (E-064); micro `exposure` ±0.03..±0.1 on tiny spots (E-063); under-eye radial `exposure` +0.1..+0.25 high feather (E-067).
3. **Facial details:**
   - Eyes/iris (E-069): small radial/brush mask on iris, `exposure` +0.05..+0.15, `texture` +5..+15, `sharpen` +10..+30; keep catchlight position and lit/shaded difference.
   - Eye whites (E-070): brush mask excluding iris/lids/tear duct, `saturation` −5..−15, small `tint`/`hue`, optional `exposure` +0.05..+0.1; keep curvature/shading.
   - Teeth (E-071): brush mask excluding gums/lips/gaps, `saturation` −10..−25, optional `exposure` +0.05..+0.15; keep warm notes and tooth-to-tooth differences.
4. **Wrinkles, lips, flyaways, makeup (E-068, E-072–E-074, partial):**
   - Use small healed/cloned `spots` on the most distracting segments only; preserve expression lines, lip ridges, hair silhouette, makeup shimmer/finish. Don't remove permanent features without approval.
   - Hair gaps/locks (E-075), donor blink repair (E-169), frequency separation (E-065), Liquify (E-076), generative/Content-Aware (E-086–E-089), AI/PortraitPro/scripted panels (E-079–E-081) are **external-only**.
5. **Simple distraction removal:** cables/litter/small marks can be healed/cloned with `spots` only when a clean donor exists; otherwise state that removal needs an external editor (and check documentary rules).
6. **Check counts:** spots ≤ 48, masks ≤ 10 slots; all edits remain in recipe JSON; original untouched.

### Key Database Techniques

- **E-058** — Blemish triage and texture preservation: pores, freckles, scars, moles, expression lines can be part of appearance; heal discrete blemishes, dodge/burn small tonal shadows when texture is fine.
- **E-059** — Automatic spot healing analogue: `spots` with `g` heal, small radius; don't repeat failed dabs; switch donor/tool when edge pulls in.
- **E-060** — Sampled healing analogue: explicit `dx`/`dy` donor on comparable texture/plane/scale; short strokes/resample.
- **E-061** — Clone Stamp analogue: `spots` with `c: 1` for edges/patterns; firm edge, resample, match lighting zone.
- **E-062** — Patch repair is partial (circular spots only); avoid patching across lips/hair.
- **E-063/E-064** — Micro and broad dodge/burn for skin luminosity and facial form; preserve light direction.
- **E-066** — Masked skin-tone uniformity: local hue/sat/temp corrections, preserve intentional variation.
- **E-067** — Under-eye shadow softening: feathered partial lift, keep some shadow.
- **E-068** — Partial healing of wrinkles/expression lines: blend back, preserve expression/age cues.
- **E-069–E-071** — Iris/catchlight, eye-white colour, natural teeth whitening: small masks, colour before brightness, keep natural differences.
- **E-072–E-074** — Makeup/lip/flyaway cleanup: same-region donors, preserve finish/texture/silhouette (partial).
- **E-075/E-076/E-079/E-080/E-081/E-086–E-089/E-169** — External-only: hair-gap reconstruction, Liquify, Neural Filters, PortraitPro, scripted panels, Content-Aware/Remove/Generative Fill, blink repair.
- **E-065** — Frequency separation is external-only; masked `texture`/`clarity`/`noise` are restrained alternatives.
- **E-077** — Natural-finish QC at 100% and delivery size.
- **E-078** — Layered high-end beauty workflow: keep baseline, separate cleanup/local/colour/finish, prove before approval (recipe passes approximate).
- **E-168** — Texture-preserving portrait retouch: separate pixel repairs from brightness corrections; toggle retouch.
- **E-082–E-085, E-162** — Consent, disclosure, truthful claims, documentary limits.

### Common Mistakes to Guard Against

- "Treating pores and freckles as noise." / "Removing permanent features by default." / "Making edits visible only at extreme zoom." (E-058)
- "Using one oversized stroke for a group of spots." / "Trying to repair a failed dab by repeatedly painting over it." / "Brushing over a whole cheek." / "Sampling across a hard edge." (E-059)
- "Sampling texture from a different plane or scale." / "Healing across both sides of a high-contrast boundary." / "Reusing one donor repeatedly." (E-060)
- "Reusing the same sample until a pattern becomes obvious." / "Using a soft brush to reconstruct a sharp contour." / "Copying from a different lighting zone." (E-061)
- "Reversing Source and Destination." / "Dragging to smoother skin with mismatched pore detail." / "Patching across lips or hair." (E-062)
- "Brightening every pore shadow." / "Retouching only with the check layer on." / "Lifting the subject's overall skin tone instead of correcting local spots." (E-063)
- "Forcing both sides of the face to match." / "Erasing the natural nose or cheek shadow." / "Brightening dark skin toward an unrelated reference." (E-064)
- "Using the wrong bit-depth recipe." / "Sampling the composite when editing the texture layer." / "Blurring across a feature boundary." / "Using a fixed radius across resolutions." (E-065)
- "Using one reference hue for several people." / "Uniforming natural cheek color away." / "Letting the mask spill onto lips or blond hair." (E-066)
- "Making a bright stripe under the eye." / "Using cheek texture to replace the lower lid." / "Forcing identical correction on both eyes." (E-067)
- "Erasing every crease." / "Using one opacity for unrelated lines." / "Sampling a smooth cheek for fine eyelid texture." (E-068)
- "Sharpening the entire eye socket." / "Turning the pupil gray." / "Making both eyes equally bright despite directional light." (E-069)
- "Painting white over the sclera." / "Desaturating the tear duct and lids." / "Removing all veins and shading." (E-070)
- "Whitening gums and gaps." / "Making teeth blue-gray." / "Making every tooth the same brightness." (E-071)
- "Sharpening a deliberately diffused makeup edge." / "Erasing shimmer as if it were noise." / "Recoloring a campaign product without approval." (E-072)
- "Using cheek texture on the lip." / "Erasing all vertical lip lines." / "Repeating one donor ridge across the mouth." (E-073)
- "Treating every stray strand as a defect." / "Sampling background color into the hairline." / "Leaving short broken stubs after tracing a strand." (E-074)
- "Cloning the same curl several times." / "Filling every opening in the hairstyle." / "Quietly changing the subject's hairline." (E-075)
- "Applying a slimming preset by default." / "Checking only the body and missing warped background lines." / "Assuming approval removes disclosure obligations." (E-076)
- "Keeping the effect on every detected face at the same strength." / "Judging only the filter preview." / "Assuming all Neural Filters process locally." (E-079)
- "Trusting a preset without checking each face." / "Changing proportions unintentionally." (E-080)
- "Running every button as a fixed recipe." / "Failing to verify an automated frequency split." (E-081)
- "Using an AI reconstruction because it looks realistic." / "Treating skin blemishes as equivalent to sensor dust." / "Assuming disclosure makes a prohibited manipulation acceptable." (E-085)
- "Accepting invented letters, reflections, or architectural details." / "Assuming a plausible fill is evidence of what was behind the removed object." (E-089)
- "Erasing permanent features without approval." / "Repeating the same cloned texture." / "Removing natural cheek or eye-socket shading." (E-168)
- "Using a donor with a different head angle." / "Masking too much of the face." / "Missing doubled eyeglass frames." (E-169)
- "Reviewing only at high magnification." / "Assuming visible pores prove the face is not over-retouched." / "Leaving a diagnostic layer enabled." (E-077)
- "Flattening before approval." / "Grading each frame in isolation." / "Making product changes before confirming what the image must represent." (E-078)
- "Softening wrinkles in an eye-cream result image." / "Digitally lengthening lashes for a mascara effect." / "Assuming a disclaimer cures a misleading visual claim." (E-084)

### Sub-Iteration & Rollback Protocol

- Work one region at a time (forehead, under-eye, lip, sky spot). After each spot or small mask change, render a 100% crop around it and inspect.
- If a spot patch mismatches (tone, texture scale, edge), remove that spot and retry with a new donor or switch heal↔clone; never paint over a failed spot repeatedly.
- If skin looks waxy/plastic, roll back `texture`/`clarity`/`noise`/`blur` deltas one step and re-check at delivery size; if a mask spills onto lips/eyes/hair, subtract with a component or shrink/feather the mask.
- If likeness or expression changes (wrinkle removal, hairline, face shape), roll back to checkpoint — identity is protected.
- If the request needs Liquify/frequency separation/generative/AI retouch/blink repair, stop and state the external-only limitation (with consent/disclosure implications).
- Keep the Pass 5 checkpoint; Pass 6 grading must not be used to hide bad retouch artifacts (E-161).

### Exit Gate Criteria

- [ ] Every spot is invisible at 100% and at delivery size; no repeating donor patterns or mismatched edges/tones.
- [ ] Skin retains pores/texture and natural variation; no plastic/waxy smoothing; expression lines/freckles preserved unless explicitly approved.
- [ ] Eyes/teeth/eye whites natural — not glowing, grey, blue, or overpowering the expression.
- [ ] Likeness preserved; no mask spill on lips, eyes, hair, or background.
- [ ] Spots ≤ 48; masks ≤ 10 slots; all edits in recipe JSON; original untouched.
- [ ] Ethics/consent/disclosure satisfied; documentary limits respected.
- [ ] Rendered preview inspected at 100% crops + fit view.

---
