# Pass 8 — Holistic Aesthetic QA, Before/After Critique & Series Sync

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Step back and judge the **whole picture and the whole set**, not the slider stack. Pass 8 runs the T-008 aesthetic checklist, verifies before/after honesty, checks naturalness of retouch/masks/effects, and — for multi-photo jobs — matches every frame to an anchor through `match-vibe` plus per-frame checks (E-045, E-046, E-165). It is the last chance to catch a wrong focal point, overdone grade, plastic skin, mask halo, or series drift before committing sidecar/exports. Any weakness found here becomes a **bounded mini-loop** back to the owning pass, never an ad-hoc global pile-on.

### Pre-Edit Inspection Checklist

1. **Render before/after and final views:**
   ```bash
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p8_pair.jpg --long 1280 --pair
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p8_split.jpg --long 1280 --split
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p8_final.jpg --long 1280
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   ```
2. **Thumbnail test:** at small size, what do you notice first? Does it match the Pass 0 point of interest? Is the figure-ground contour readable? Is any bright/dark edge competing?
3. **Aesthetic checklist (T-008):** focal point/hierarchy (E-186), composition (E-192–E-200, E-207, E-217), tonal range/key (E-024/025, E-145, E-203), colour palette harmony vs accent (E-201), colour-emotion context (E-202), light consistency (E-187/188/190/191), story/emotion/relationships (E-204–E-206), processing fluency (E-211), naturalness vs preference (E-212), pattern/repetition (E-213).
4. **Technical/naturalness QA:** 100% crops of mask edges, skin, eyes, hair, skyline, product labels; before/after honesty — did the edit improve or just add contrast/saturation? E-161 naturalness review; E-077 natural-finish QC.
5. **Series check (if multiple photos):** group by lighting/camera/profile (E-045); identify anchor frame (cleanest, most typical exposure — not an unusual one); compare every target against anchor at fit + faces/sky 100%; maintain a compact per-frame ledger (file, group, anchor?, recipe path, status, issue).

### Step-by-Step Photograph Controls & Starting Ranges

1. **Before/after critique:**
   - Render `--pair` and `--split`; toggle clip overlays (`--clip`). Verify changes are visible at fit view, serve the Pass 0 intent, and didn't introduce halos/banding/plastic skin/colour casts.
   - Ask: "What did the edit fix? What did it damage? Is any remaining weakness intentional or acceptable?" If damage: roll back to the last-good pass checkpoint (or a specific pass checkpoint) and redo with a bounded mini-loop.
   - Naturalness review (E-161): at 100% check mask edges, skin/fabric texture, repeated patterns, text, anatomy; at fit check perspective, light direction, contact shadows, reflections; reduce strength/refine mask/revert.
   - Natural-finish QC (E-077): toggle diagnostic/mask overlays off; at 100% inspect repeated texture, halos, abrupt smooth patches, broken hair; at delivery size check skin depth and that teeth/eyes/makeup don't overpower expression.
2. **Mini-loop routing if an issue is found:**
   - Focal point/crop/composition → Pass 1 (bounded crop/angle change; re-check Pass 7 vignette since it is post-crop).
   - Tonal hierarchy/highlights/shadows → Pass 2 (small exposure/curve/highlights change; recheck clipping).
   - Cast/neutrals/skin hue → Pass 3 (global) or Pass 4 (local mask).
   - Local light/focus separation/mask edge → Pass 4 (refine mask/edge shift or reduce delta).
   - Blemish/retouch/skin texture/eyes/teeth → Pass 5 (undo offending spot/mask delta).
   - Palette/skin under Look/saturation → Pass 6 (lower `lookAmt`, adjust HSL/grade).
   - Halos/grain/vignette/effects → Pass 7 (reduce sharpen/halation/grain/vignette).
   - Keep a checkpoint before each mini-loop; max 2–3 attempts; if still unresolved, accept and document the limitation.
3. **Series sync workflow (E-045, E-046, E-165):**
   - **Group** frames by lighting setup and camera/profile; do not sync WB across lighting changes without checking.
   - **Anchor:** edit the anchor fully through Passes 0–7; save its recipe JSON as the group reference.
   - **Transfer:** for each target frame:
     ```bash
     node scripts/photograph_cli.mjs match-vibe <anchor-photo> <target-photo> \
       --recipe <target-recipe.json> --out-recipe <target-matched.json>
     ```
     `match-vibe` merges develop keys only (tone curve, three-way grade, saturation, HSL bends, grain, vignette); geometry, masks, spots, frame, and text stay as they were in the target recipe. It is a starting point, not a substitute for looking.
   - **Per-frame correction:** re-check/adjust exposure and white balance per frame/lighting change; apply anchor's crop/aspect, lens corrections, mask layout only where scene structure matches; choose Look per frame if lighting differs; fix mask fit if subject sits elsewhere.
   - **Verify every frame individually:** render each; check faces, sky, neutrals, crop edges, mask fit, grain/vignette; fix outliers with a bounded mini-loop, not by dragging the group.
   - **Reference/preset hygiene (E-151, E-165):** save only reusable controls (Look/lookAmt/grade/curves/grain) as preset; never bake one scene's exposure, WB, or crop into a general-purpose preset; test on bright/dark/mixed-light examples.
   - **Team headshots (E-167):** match eye line, head scale, headroom, background/contrast to reference; correct skin individually; never equalize complexions; review as a grid for outliers.
4. **Audience/empirical tests (optional, E-209–E-216):**
   - One variable at a time, matched presentation size; collect individual ratings/pairwise choices before discussing; report spread/comments, not just mean (E-209).
   - Eye tracking measures attention (first fixation/time/dwell), not liking; check center bias/task effects (E-210).
   - Keep meaningful complexity if it rewards a longer look (E-211); naturalness ≠ preference (E-212); fractal-like repetition is descriptive, not a target constant (E-213); AVA/AADB are research datasets, not universal standards (E-214/215); validate symbolism/colour meaning with intended audience (E-216).

### Key Database Techniques

- **E-045** — Anchor frames + selective synchronisation: group by lighting/camera, edit representative, sync only shared settings, leave crop/repairs/frame-specific masks unchecked, verify exceptions.
- **E-046** — Match rendered images with colour statistics is partial (`match-vibe`); don't accept automatic match as measured colour; check subject colour and mask away unwanted changes.
- **E-054** — Measured-patch chromaticity matching is external-only; use per-frame WB checks.
- **E-077** — Natural-finish QC at 100% and delivery size.
- **E-161** — Naturalness review for edits/composites: toggle before/after, inspect 100% + fit, reduce/refine/revert; visual plausibility ≠ fidelity.
- **E-165** — Reusable look presets with reference-frame matching: save reusable parts, test on bright/dark/mixed-light, correct exposure/WB per lighting group.
- **E-167** — Consistent team headshots with crop template: eye line, head scale, headroom, background/contrast; individual skin.
- **E-168** — Texture-preserving portrait retouch QC: toggle retouch at full view and 100%.
- **E-170** — Chronological wedding gallery edit: reconcile camera clocks, cull by chapter, anchor per lighting setup, review transitions/coverage.
- **E-171** — Deadline-first event editing: priority set first, verify names/details, batch remaining by room/lighting block.
- **E-180/E-181** — Wildlife/sports selection and authenticity QC (choose behaviour/timing; verify identities/captions).
- **E-183/E-184** — Proofing/versioned revisions and destination-specific delivery verification.
- **E-186** — Give the frame a point of interest.
- **E-192–E-200** — Composition: thirds option, leading lines, frame-within-frame, symmetry, visual weight, negative space, figure-ground, simplify, depth planes.
- **E-201/E-202** — Palette harmony vs accent contrast; colour-emotion in context.
- **E-203** — Shape tonal range around the subject.
- **E-204–E-206** — Decisive moment, visible emotion, story through relationships.
- **E-207** — Direct vs averted gaze.
- **E-209–E-216** — Empirical aesthetics: test judgments, eye tracking ≠ beauty, processing fluency, natural-scene preference, fractal-like repetition, AVA/AADB caveats, audience validation.
- **E-217** — Golden ratio as a crop test, not a law.

### Common Mistakes to Guard Against

- "Syncing every setting by default." / "Using an unusual exposure as the anchor frame." / "Comparing individual frames but never reviewing the series together." / "Copying from the wrong active frame." / "Applying identical exposure corrections to changing light." / "Leaving Auto Sync enabled during individual fixes." (E-045)
- "Matching subject colour from unrelated whole-image averages." / "Running the command on the only copy of the target layer." / "Accepting the automatic result as a measured colour match." (E-046)
- "Using a preset instead of correcting color casts." / "Testing on only one frame." / "Expecting different camera profiles to match automatically." (E-165)
- "Matching headroom but not head scale." / "Equalizing different complexions." / "Checking files only one at a time." (E-167)
- "Approving a thumbnail without checking the edges." / "Trying to hide bad geometry with grain or blur." / "Mistaking visual plausibility for fidelity." (E-161)
- "Reviewing only at high magnification." / "Assuming visible pores prove the face is not over-retouched." / "Leaving a diagnostic layer enabled." (E-077)
- "Grading each frame in isolation." / "Pushing complementary hues equally hard." / "Judging each frame in isolation." (E-150)
- "Leaving second-camera clocks out of sync." / "Removing a unique moment because it is technically imperfect." / "Applying ceremony white balance to the dance floor." (E-170)
- "Finishing the whole gallery before sending priority images." / "Reusing a caption with the wrong speaker name." / "Omitting required sponsor or venue coverage." (E-171)
- "Picking sharpness over the best behavior by default." / "Smoothing away feather or fur texture." / "Oversharpening edges to compensate for heavy denoise." (E-180)
- "Trusting a roster shortcut without verification." / "Applying cosmetic or content edits to news images." / "Missing reactions while selecting only peak action." (E-181)
- "Changing framing, exposure, and color at once." / "Explaining the intended answer before showing the images." / "Reporting the average as if everyone agreed." (E-209)
- "Reading a heat map as a universal scan path." / "Treating longer dwell as liking rather than possible difficulty or interest." / "Ignoring how the viewing task influences gaze." (E-210)
- "Treating simplicity as a synonym for beauty." / "Removing all ambiguity to make an image immediately legible." (E-211)
- "Comparing well-lit nature photographs with poorly lit urban ones." / "Confusing perceived naturalness with preference." (E-212)
- "Calling any regular pattern a fractal." / "Treating an experimental preference peak as a universal design constant." (E-213)
- "Treating the mean as ground truth for personal taste." / "Concluding that a feature causes beauty because it predicts ratings." (E-214)
- "Treating attributes such as good lighting or interesting content as objective facts." / "Inferring that changing one correlated attribute will raise everyone's rating." (E-215)
- "Turning a group average into a stereotype." / "Assuming an attention difference is an aesthetic preference." / "Treating linguistic and national categories as interchangeable." (E-216)
- "Confusing a golden rectangle with subject placement on a spiral." / "Rotating and resizing overlays until some detail happens to fit." / "Interpreting a descriptive fit as causal evidence." (E-217)
- "Assuming the largest object must be the subject." / "Brightening the subject without checking brighter edges or distractions." (E-186)
- "Treating a grid intersection as mandatory." / "Cropping away useful context to meet the grid." (E-192)
- "Assuming viewers will follow the same route." / "Giving a bright line more visual weight than its destination." (E-193)
- "Making the foreground frame brighter or busier than the subject." / "Creating awkward tangencies where the frame touches the subject." (E-194)
- "Using a crop to disguise an off-axis viewpoint that still shows unequal perspective." / "Assuming symmetry and visual balance are the same thing." (E-195)
- "Counting objects instead of judging their prominence." / "Giving the counterweight equal importance and losing the subject." (E-196)
- "Leaving space without considering its shape or purpose." / "Confusing quiet space with a featureless or clipped background." (E-197)
- "Blurring the background without fixing a bright merger." / "Adding a visible halo while trying to separate the subject." (E-198)
- "Stripping away everything that gives the subject context." / "Removing real scene elements in documentary work where that would misrepresent the event." (E-199)
- "Equating background blur with spatial depth." / "Letting a foreground object block the main subject." (E-200)
- "Treating color harmony and overall preference as interchangeable." / "Increasing saturation across the whole frame to emphasize one accent." (E-201)
- "Using a universal chart such as 'blue means calm'." / "Mistaking strong saturation for a clearer emotional message." (E-202)
- "Forcing every histogram to reach both endpoints." / "Confusing deep shadows with accidental clipping." / "Increasing global contrast when only the subject needs it." (E-203)
- "Using burst rate instead of anticipation." / "Choosing the sharpest frame without checking the gesture or relationships." (E-204)
- "Confusing exaggerated expression with authentic emotion." / "Captioning an inferred internal state as fact." (E-205)
- "Assuming an evocative frame explains the event by itself." / "Sequencing similar images that add no information." / "Editing out evidence that changes the meaning." (E-206)
- "Equating attention with liking." / "Cropping away the object or space that makes an averted gaze understandable." (E-207)

### Sub-Iteration & Rollback Protocol

- Before any mini-loop, snapshot the current recipe (`recipe.pass8.pre.json`). Mini-loops are bounded: one issue, one pass, max 2–3 attempts.
- If a mini-loop fix makes another dimension worse (e.g., crop fixes hierarchy but clips the head; lowering exposure fixes highlights but darkens skin), roll back to the snapshot and try a different tool (mask instead of global, different crop) or accept the original state and document the trade-off.
- For series drift: re-run `match-vibe` from the anchor, then fix only the drifting frame's exposure/WB/crop/mask fit; don't re-sync the whole group from an outlier.
- If the edit still feels overdone after two attempts, compare to original and roll back the last pass (Pass 7 or Pass 6 checkpoint) — a simpler edit that serves intent beats a stacked one.
- If an unresolved weakness is external-only (missing bracket, focus stack, perspective beyond crop, reshape, ICC print), stop and document the limitation in the handback.

### Exit Gate Criteria

- [ ] T-008 checklist passed: focal point clear, hierarchy supports it, figure-ground readable, light direction consistent, tonal range matches key, colour supports intent, story/emotion legible.
- [ ] Before/after pair/split inspected; edit improves the intended qualities rather than just adding contrast/saturation; no new defects.
- [ ] 100% detail crops and thumbnail both hold up; naturalness/finish QC passed (no plastic skin, halos, repeated texture, overdone effects).
- [ ] Series (if any): every frame rendered and verified individually; consistent with anchor on shared look; per-frame WB/exposure/crop/mask fit corrected; outliers resolved or documented.
- [ ] Any remaining limitation explicitly accepted and recorded.
- [ ] Final recipe checkpoint saved; `validate` passes before Pass 9.

---
