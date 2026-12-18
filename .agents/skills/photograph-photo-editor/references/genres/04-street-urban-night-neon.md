# 4. Street, Urban & Night / Neon

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-025, E-039, E-116, E-117, E-155, E-191 (plus E-017/E-018/E-019/E-020, E-029/E-038, E-041/E-043, E-140/E-141, E-146–E-148, E-154, E-161, E-162, E-204, E-206).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | Decide low-key intent (E-025) and story/decisive moment (E-204, E-206); note mixed illuminants (sodium, tungsten, neon, LED) for Pass 3/4; documentary limits if street used as record (E-085/E-162); check capability (no generative removal — E-089). |
| 1 | Level/crop decisively; moderate perspective correction for architecture (keep dynamic tilt if intentional); crop distractions; check verticals/keystones; remove CA/defringe on neon/sign edges (E-118/E-119). |
| 2 | **Heavy.** Low-key exposure for mood while protecting lamps/signs (`highlights` −25..−60); keep shadows deep but not crushed (`blacks` moderate, `shadows` only where detail matters); avoid lifting shadows into noise; `contrast` moderate (E-025). |
| 3 | **Heavy.** Global WB for the key light/subject; mixed lighting zones corrected locally in Pass 4 (E-039); preserve sodium orange/neon colours as scene content; don't neutralize all cool blue-hour ambience (E-191); fix green/magenta casts on skin. |
| 4 | Light-pool masks: radial/linear for street lamps and shop light (`exposure` ±0.1..±0.3, `temp`/`tint` for zone); `lum` mask for highlights/shadows; subject mask for backlit figures (+0.2..+0.5); sky mask for blue-hour sky; color mask for neon signs/object recolour (`hue`/`saturation` local); background `blur` 20–45 for busy streets. |
| 5 | Spot/clone small distractions (litter, small sensor dust) only where clean donor exists; no generative removal (external-only E-089); for documentary/news keep scene content intact; blemishes on portraits as portraits. |
| 6 | **Heavy.** Night Looks: `lamplight` (blue night; Night family exposure −0.6, temp −2, grain 34, halation 30, bloom 8 — use `lookAmt` 40–70 and compensate exposure), `neon` (contrast +22, blacks −14, vibrance +14, HSL, halation 35, bloom 14, glow 4, vignette −16), `sodium` (highlights −22, blacks −10, halation 25, bloom 10, vignette −20), `dusk` (temp −18, tint +6, halation 40 — tungsten night); urban cinematic `tealhour`/`cyanite`; B&W street `noir`/`cinder`/`ashgrove`. Avoid stacking Look `fx` with manual halation/bloom/grain. |
| 7 | **Heavy.** NR first: `nr` 30–50, `nrColor` 50–70 for high ISO/night (auto fixRecipe night: 35/50); compare hair/skin/sign edges at 100%; sharpen modest `sharpen` 15–25, `sharpRadius` 0.8–1.1, `sharpDetail` 15–30, `sharpMask` 50–70 to protect noise/sky; `halation` 10–30 + `bloom` 5–15 only around real bright sources (E-155); grain 10–25 at delivery size; vignette −10..−25 subtle. |
| 8 | **Heavy.** Check naturalness of neon glow/halation, skin colour under mixed light, noise vs detail, documentary integrity (no removed people/objects that change events), before/after honesty (E-161/E-162). |
| 9 | Export sRGB JPEG for social/web (or PNG for print/large); verify actual upload compression; metadata/privacy (GPS stripped; E-125); disclose any material composite/removal (external-only). |

### Recommended Looks & mask strategies

- **Night city/neon:** `neon` (50–75), `sodium` (45–70), `lamplight` (40–70), `dusk` (40–65). Watch Night family's built-in `exposure −0.6` / `blacks −8`; raise global `exposure` or lower `lookAmt` if too dark.
- **Blue hour/urban cinematic:** `tealhour` (50–75), `cyanite` (35–60), `nordlys`/`glacier` at low amounts for clean cool.
- **B&W street:** `noir` (50–80; hard, vignette −26), `cinder` (40–70; grain 52), `ashgrove` (50–75; softer).
- **Warm street/lamps:** `sienna`/`amber`/`goldenhr` at 40–65; `postcard`/`peelapart` only for nostalgic creative work.
- **Masks:** radial/linear light pools, `lum` masks for highlights/shadows, `color` mask for neon/object colour, subject mask for backlit figures, sky mask for blue-hour sky, local `temp`/`tint` for mixed illuminants. Example: subject (1) + lamp radial (1) + sign color (1) + sky (1) = 4 slots.

### Target tonal & colour traits

- Low-key/moody: `p50` ≈ 0.15–0.35 deliberate; `p99` ≈ 0.85–0.98 (small lamp/specular clipping acceptable); `p01` ≈ 0.01–0.03 (deep but not crushed); highlights roll off with halation/bloom around real sources.
- Mixed colour contrast preserved (warm sodium/tungsten vs cool sky/neon); skin under mixed light plausible; no muddy green/magenta cast on faces; chroma moderate–high in neon signs, controlled elsewhere.
- Noise controlled without waxy surfaces or lost signs; sharpness modest; grain/halation subtle and source-linked.

### Common mistakes (from the KB)

- "Darkening the whole frame and losing the focal highlight." / "Forcing every dark surface to pure black." (E-025)
- "Setting a global compromise that leaves the subject wrong." / "Drawing a sharp boundary through a gradual light transition." / "Expecting white balance to restore clipped channels or colour information the light never revealed." (E-039)
- "Smoothing until surface texture disappears." / "Using strong sharpening to undo the softness and bringing the noise back." (E-116)
- "Treating colored edge fringes as random noise." / "Removing small legitimate color accents along with speckles." (E-117)
- "Applying a uniform orange glow." / "Using broad bloom as a substitute for a localized halo." / "Adding the same strength to diffuse and specular highlights." (E-155)
- "Arriving after the sky has gone black." / "Assuming a tripod freezes moving subjects." / "Neutralizing all the cool color in editing." (E-191)
- "Drawing obvious streaks with a hard or full-strength stroke." / "Brightening shadows in a way that contradicts the scene's light direction." (E-017)
- "Using both wheels at high saturation by default." / "Allowing a midtone tint to overwhelm skin." (E-041)
- "Making every shadow cyan and every highlight orange." / "Pushing skin orange to fit the palette." (E-043)
- "Stacking strong conventional denoise on top of AI denoise without checking texture." / "Batching one intensity across images with very different noise." / "Judging only smooth patches." / "Applying identical strength to every frame regardless of noise." (E-136)
- "Judging grain only at 100%." / "Making grain compete with skin or fine fabric." / "Mistaking colored sensor noise for added film grain." (E-147)
- "Applying an opaque orange stripe." / "Using the identical shape on consecutive images." / "Confusing a leak with highlight-triggered halation." (E-154)
- "Picking Motion Blur for general softness." (E-133)
- "Choosing a streak direction inconsistent with the action." / "Blurring the sharp anchor as heavily as the moving area." (E-153)
- "Using burst rate instead of anticipation." / "Choosing the sharpest frame without checking the gesture or relationships." (E-204)
- "Applying cosmetic or content edits to news images." (E-181)
- "Using strong tonal adjustments to remove relevant information without altering objects." / "Describing a composite only as 'enhanced'." (E-162)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." (E-146)
- "Using an AI reconstruction because it looks realistic." / "Assuming disclosure makes a prohibited manipulation acceptable." (E-085)

### Ethics & disclosure rules

- **Documentary/street (E-085, E-162):** don't add, move, or remove scene content where the photo is used as a record; strong tonal edits that erase relevant information are also material changes; keep originals and separate creative versions.
- **No generative removal in Photograph:** Content-Aware/Remove/Generative Fill are external-only (E-086–E-089); if used for a permitted creative deliverable, disclose it; if prohibited by outlet/contest, don't.
- **Privacy (E-125):** strip GPS and sensitive metadata on public exports (Photograph strips GPS by default; `--no-exif` removes EXIF).
- **Creative night Looks:** fine for personal/creative/editorial illustration; for news/editorial follow outlet rules on colour/tonal manipulation.
- **Backups/provenance:** keep originals + sidecars; C2PA external-only (E-163).

---
