# Pass 2 — Foundation Lighting & Tone

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Set the **global tonal baseline** — overall brightness, highlight/shadow separation, endpoints, contrast, and presence — before white balance, masks, or creative colour. E-027 and E-003 make exposure the first tonal decision; E-004–E-006 then recover highlights/shadows and set endpoints; E-008/E-009–E-016 shape contrast and local scale. Keep `temp`/`tint` at 0 and `look: "none"` during this pass so tone is judged on a neutral rendering (WB gain is luminance-normalised in the shader, but colour casts still bias perception; E-003/E-029). Masks in Pass 4 will refine local light; global tone must first be right so local edits don't compensate for a bad baseline.

### Pre-Edit Inspection Checklist

1. **Render the current baseline and clipping preview:**
   ```bash
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p2_before.jpg --long 1280
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p2_clip.jpg --long 1280 --clip
   ```
2. **Read telemetry:** `p50` vs target key; `p99`/`fracClip`/`fracHi` for highlight pressure; `p01`/`fracLo` for shadow crush; `p90 − p10` for tonal spread; `darkLow`/`air`/`hazy` for veil; `backlit`/`night` scene guesses.
3. **Look at the PNG:** where is the subject's midtone? Are important whites (clouds, pale fabric, skin highlights) textured or flat? Are dark surfaces readable or blocked? Is there a veiling haze or flat midtone? Are there halos or noise when zoomed?
4. **Decide tonal roles (E-145):** which darks should keep texture, which middle values carry the subject, which lights need detail; decide intended key (high/mid/low — E-024/E-025) and whether histogram endpoints should be used (E-006: not every photo needs pure black/white).

### Step-by-Step Photograph Controls & Starting Ranges

Change in this order, rendering after each bounded delta:

1. **Exposure (E-003):** `exposure` [-5,5].
   - Start from `inspect` `p50`: `autoParams` targets p50 ≈ 0.47 (with a 0.6 factor and a cap keeping the brightest 1% under ~0.93), then round to 0.05 EV. Typical manual range ±0.15–0.6 EV; high-key may go higher, low-key lower.
   - Judge on the main subject's representative tone, not the histogram centre. Recheck `fracClip` after any positive move.
2. **Highlights (E-004):** `highlights` [-100,100], typical −15..−45 for recoverable clouds/pale fabric/skin; auto formula ≈ −clamp((p99−0.88)×300 + fracHi×160 + max(0,ev)×18, 0, 70).
   - Stop when further lowering only turns blank whites grey or introduces magenta/false colour; small speculars/lamps may clip intentionally.
3. **Shadows (E-005):** `shadows` [+10..+40 typical; +22..+55 for backlit frames only where detail is needed]. Auto ≈ clamp(fracLo×80 + (0.2−p10)×110 + lowKeyLift×40, 0, 65). Keep silhouettes and deep accents dark; inspect lifted areas at 100% for noise/banding/colour shift.
4. **Whites & blacks (E-006):** `whites` [−30..+40] (auto ≈ (0.955−p99)/0.25×70), `blacks` [−30..+20] (auto ≈ −(p01−0.025)/0.25×80, hazy floor −18).
   - Adjust `whites` watching highlight clipping; `blacks` watching shadow clipping. Back off if clipping reaches important detail. Don't force pure black/white on misty/soft/compressed renderings.
5. **Contrast (E-008, E-012):** `contrast` [−15..+30]; auto ≈ clamp((0.56−(p90−p10))×80, −5, 28).
   - If endpoints already work and only midtone separation is weak, prefer a restrained `curve.rgb` S-curve (e.g. `[[0,0],[0.25,0.22],[0.75,0.79],[1,1]]`) or parametric bands `pcDa`/`pcLi` rather than moving endpoints.
6. **Parametric / point curves (E-009, E-010, E-012, E-142):**
   - Parametric: `pcSh`, `pcDa`, `pcLi`, `pcHi` [-100,100], split points `pcS1` [5,45] def 25, `pcS2` [30,70] def 50, `pcS3` [55,95] def 75. Use to shape shadows/darks/lights/highlights independently (split-grade digital analogue).
   - Point curve: `curve.rgb` 2–12 `[x,y]` points in 0..1; keep smooth, anchor endpoints, avoid many points. Channel curves `curve.r`/`g`/`b` are for Pass 3 cast correction (E-038), not here.
7. **Presence — detail scale (E-013–E-016):**
   - `texture` [-100,100]: start +4..+10 for fabric/foliage/wood surface detail; negative to quiet distracting patterns; inspect 100% for noise.
   - `clarity` [-100,100]: start +4..+10 for architecture/weathered surfaces; negative (−5..−15) to soften; watch halos at high-contrast boundaries.
   - `dehaze` [-100,100]: only when haze/veil is the problem (`hazy` or `darkLow` > 0.24 with narrow spread): start +8..+25 (auto `clamp((darkLow−0.22)×150, 0, 30)`); negative −5..−20 for intentional atmospheric softness. Don't use as general contrast on clear scenes.
   - Avoid stacking strong `texture` + `clarity` without checking their combined effect.
8. **Key-specific recipes:**
   - **High-key (E-024):** lift midtones (`exposure` +0.2..+0.6, `shadows` +10..+25), protect textured whites (`highlights` −15..−35, `whites` modest), keep a few dark accents for definition.
   - **Low-key (E-025):** lower midtones (`exposure` −0.2..−0.8, `curve.rgb` lower-mid pull), protect the focal highlight (`highlights` −20..−50), keep dark textures separated rather than crushing all to black.
   - **Backlit:** keep global exposure modest (don't blow background), `shadows` +15..+35, `highlights` −20..−40; plan subject lift in Pass 4 (E-005, E-017).
   - **Hazy/flat:** `dehaze` +10..+25, `blacks` −5..−15, `contrast` +5..+15, `clarity` +4..+10; check dark tones/colour.
   - **Night/low-key:** protect lamps/signs (`highlights` −25..−60), don't lift shadows globally into noise; plan `nr`/`nrColor` in Pass 7.
   - **Golden/blue hour (E-190/E-191):** protect sun/sky highlights; keep tonal contrast between warm/cool zones; don't flatten with global shadows lift.

### Key Database Techniques

- **E-003** — Correct overall exposure on a representative subject tone before refining ranges; exposure changes rendering, not captured light.
- **E-004** — Recover highlights by lowering `highlights`; test with brief `exposure` drop only to see if separation survives; stop at grey/magenta.
- **E-005** — Open shadows only where detail is useful; inspect noise/banding/colour at 100%; leave silhouettes dark.
- **E-006** — Set white/black points by intended endpoint, not by rule; use clipping previews on textured surfaces.
- **E-007** — Levels analogue: input endpoints (`blacks`/`whites`), midpoint (`curve.rgb`), output floor/ceiling (lifted black point / lowered white point).
- **E-008** — Global contrast after exposure; don't use it to fix one dull object.
- **E-009/E-010/E-012** — Point curve, parametric regions, restrained S-curve; smooth curves, protect endpoints, check colour shifts.
- **E-011** — Luminosity curve ideal: Photograph's curves are display-space RGB; keep moves restrained or use masked luminance shaping (partial).
- **E-013–E-016** — Local contrast scale (`clarity`/`texture`), surface detail (`texture`), atmospheric veiling (`dehaze`); inspect halos, noise, and depth.
- **E-023** — Tone-map a wide-range master to output range: Photograph's filmic shoulder compresses single-frame highlights; no HDR input.
- **E-024/E-025** — High-key and low-key renditions are deliberate tonal distributions, not over/underexposure.
- **E-142** — Split-grade contrast shaping: adjust shadow separation and highlight separation independently via anchored curves / `pcSh`/`pcLi` (not split toning).
- **E-145** — Zone System thinking: assign textured darks, middle values, textured lights; don't force histogram shape.
- **E-203** — Shape tonal range around the subject; pale/dark scenes need not fill the histogram.
- **E-190/E-191** — Golden-hour and blue-hour planning/tonal balance (protect highlights, keep sky/lamp balance, don't neutralize all cool).
- **E-021/E-182** — HDR merge and astro stacking are external-only pre-processing before this pass.

### Common Mistakes to Guard Against

- "Setting exposure solely by centering the histogram." (E-003)
- "Brightening until the subject looks right without checking highlights elsewhere." (E-003)
- "Confusing a darker white patch with recovered texture." / "Ignoring a magenta or otherwise discolored transition after reconstruction." (E-004)
- "Opening every shadow equally." / "Judging heavily lifted shadows only in a small preview." (E-005)
- "Forcing every picture to contain pure black and pure white." / "Using endpoint controls as substitutes for selective highlight or shadow recovery." (E-006)
- "Confusing input and output endpoint sliders." (E-007)
- "Using global contrast to fix one dull object." / "Mistaking added contrast for a correct exposure." (E-008)
- "Adding so many points that smooth gradients become uneven." / "Assuming a composite RGB curve cannot change the appearance of color." (E-009)
- "Confusing the Tone Curve region sliders with the same-named Basic controls." / "Forgetting that an existing point curve can change the combined result." (E-010)
- "Moving endpoints when only middle-tone separation needs work." / "Making the curve so steep that gentle transitions in the subject look abrupt." (E-012)
- "Boosting noise and fine detail when the larger structures are what need separation." / "Missing halos along strongly backlit edges." (E-013)
- "Using Clarity as a sharpening or focus repair tool." / "Applying a strong global setting when only one area needs definition." (E-014)
- "Amplifying noise or compression artifacts as if they were texture." / "Stacking strong Texture and Clarity without evaluating their combined effect." (E-015)
- "Using Dehaze as a general-purpose contrast slider on a clear scene." / "Removing atmospheric depth or overlooking blocked shadows." (E-016)
- "Pushing exposure until pale subject detail disappears." / "Removing all tonal separation between the subject and its background." (E-024)
- "Darkening the whole frame and losing the focal highlight." / "Forcing every dark surface to pure black." (E-025)
- "Treating HDR merge and tone mapping as the same operation." / "Applying enough local contrast to create halos or give equally strong detail to every region." (E-023)
- "Assigning fixed RGB values to traditional zones." / "Using clipping indicators as an aesthetic target." / "Expecting a curve to restore missing capture detail." (E-145)
- "Forcing every histogram to reach both endpoints." / "Confusing deep shadows with accidental clipping." / "Increasing global contrast when only the subject needs it." (E-203)
- "Assuming the window lasts exactly 60 minutes." / "Assuming low sun always produces soft shadow edges." (E-190)
- "Arriving after the sky has gone black." / "Assuming a tripod freezes moving subjects." (E-191)

### Sub-Iteration & Rollback Protocol

- Order of attempts: `exposure` → `highlights`/`shadows` → `whites`/`blacks` → `contrast`/curve → presence.
- If a positive exposure move clips important highlights, split the intent: restore exposure and recover highlights instead, or plan a Pass 4 subject mask for backlit subjects.
- If `highlights` at −45 still shows a flat grey patch, the file has no more detail — roll `highlights` back to the last version with separation and accept clipping (E-004).
- If lifted shadows show distracting noise/banding, lower `shadows` and note that Pass 7 NR may help; don't sharpen or over-dehaze to compensate.
- If `clarity`/`dehaze` produces halos or unnatural depth, halve the delta; after 2–3 failed attempts revert to checkpoint and solve locally with a mask in Pass 4 instead.
- Keep the Pass 2 checkpoint; never carry a noisy/haloed curve into Pass 3.

### Exit Gate Criteria

- [ ] Main subject reads at the intended key (p50/histogram shape matches intent, not forced to both endpoints).
- [ ] Important highlights hold texture; `fracClip` is limited to acceptable speculars/lamps (or clipping is deliberate and documented).
- [ ] Important shadows show detail without crushed blacks or obvious noise/banding.
- [ ] No halos from `clarity`/`dehaze`; tonal transitions look natural.
- [ ] Histogram shape matches high/mid/low-key intent; `p01`/`p99` and `--clip` reviewed.
- [ ] Rendered preview inspected at fit view + 100% (shadows/highlights/skin); telemetry agrees.

---
