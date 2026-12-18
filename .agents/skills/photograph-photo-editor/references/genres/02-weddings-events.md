# 2. Weddings & Events

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-045, E-164, E-165, E-169, E-170, E-171 (plus E-121, E-126, E-161, E-181, E-184, E-185).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | **Heavy.** Two-pass culling with flags/ratings (E-164); reconcile camera clocks and sort chronologically (E-170); identify priority people/sponsors/moments and deadline set (E-171); check coverage against shot list; keep uncertain unrepeatable frames until coverage is verified. |
| 1 | Consistent crops/aspects within chapters; straighten using true verticals/horizons; watch venue lines/architectural keystone; consistent head scale in formals. |
| 2 | Batch by lighting chapter (prep window light, ceremony, reception tungsten/LED, dance floor); protect dress whites (`highlights` −20..−40, keep lace texture); don't crush black suits (`shadows` +10..+25). |
| 3 | **Heavy per lighting group.** WB for each setup separately; never apply ceremony WB to the dance floor (E-170); mixed light at receptions handled with local masks in Pass 4 (E-039); keep venue ambience (don't fully neutralize warm/cool mood). |
| 4 | Key portraits: subject mask lift for backlit ceremony/exit; background blur for busy receptions (20–45); radial light for dance floor/table pools; local temp/tint for mixed zones; sync mask layout only where subject position matches and verify every frame (E-045, E-157). |
| 5 | Blemish/dust spots on formals/portraits; blink repair from neighbouring donor frame is **external-only** (E-169); don't remove unique moments for technical imperfection (E-170). |
| 6 | Anchor frame per lighting group; finish anchor then `match-vibe` + per-frame WB/exposure checks (E-045, E-165); one consistent look across the gallery, adapting intensity by lighting chapter (e.g., softer ceremony, moodier dance floor). |
| 7 | Batch NR for high-ISO receptions (`nr` 20–40, `nrColor` 30–60), sharpen modest 15–30 with `sharpMask` 40–60, grain subtle; output sharpening per delivery size. |
| 8 | **Heavy.** Review chronological transitions between chapters (E-170), verify every frame individually, check dress/whites, skin across chapters, and that no frame drifts; grid/contact-sheet review for outliers. |
| 9 | Deadline-first delivery: send verified priority set first (E-171), then full gallery by chapter; stable names, sRGB JPEG per gallery/lab spec, no proof watermarks on finals, test delivery downloads (E-183/E-184); back up originals + sidecars (E-126). |

### Recommended Looks & mask strategies

- **Portrait/romantic:** `pacific` at 50–80; `apricot`/`amber` for warm golden portraits; `rosewater`/`linen`/`paper` for airy pastel (watch dress whites/black suits).
- **Golden hour/outdoor ceremony:** `goldenhr` (late sun, bloom/halation 8) at 50–75; `sienna` for earthy venue tones.
- **Evening/reception/dance floor:** `dusk` (tungsten night; Night family exposure −0.6, temp −18, halation 40 — compensate exposure or use 40–65), `lamplight` (blue night, halation 30) at 40–70, `neon` only for neon/party moments at low amounts; `tealhour` for cinematic receptions.
- **B&W set:** `ashgrove` (soft, versatile) or `selenium` (toned) at 50–75; `cinder`/`noir` for high-contrast details.
- **Masks:** subject (backlit ceremony), background blur (busy receptions), radial (dance floor/table), skin/skin colour, linear (window light at prep). Avoid syncing masks blindly across frames; use `match-vibe` for look only, then verify masks per frame.

### Target tonal & colour traits

- Consistent skin/whites across lighting chapters; dress whites retain lace detail (`p99` ≤ ~0.97, `fracClip` limited to speculars/lamps); black suits retain fabric separation (`p01` not crushed).
- Mid-key portraits (`p50` 0.42–0.6); receptions/dance floor may be lower-key (`p50` 0.3–0.45) with controlled noise.
- Warm/cool venue ambience preserved intentionally; mixed light zones balanced without sharp mask seams; no green/magenta cast on skin.
- Noise controlled at high ISO without waxy faces; grain subtle; vignette gentle.

### Common mistakes (from the KB)

- "Retouching during the first pass." / "Choosing for sharpness alone." / "Deleting rejects before checking coverage." (E-164)
- "Leaving second-camera clocks out of sync." / "Removing a unique moment because it is technically imperfect." / "Applying ceremony white balance to the dance floor." (E-170)
- "Finishing the whole gallery before sending priority images." / "Reusing a caption with the wrong speaker name." / "Omitting required sponsor or venue coverage." (E-171)
- "Syncing every setting by default." / "Using an unusual exposure as the anchor frame." / "Comparing individual frames but never reviewing the series together." / "Copying from the wrong active frame." / "Applying identical exposure corrections to changing light." / "Leaving Auto Sync enabled during individual fixes." (E-045)
- "Using a preset instead of correcting color casts." / "Testing on only one frame." / "Expecting different camera profiles to match automatically." (E-165)
- "Using a donor with a different head angle." / "Masking too much of the face." / "Missing doubled eyeglass frames." (E-169)
- "Setting a global compromise that leaves the subject wrong." / "Drawing a sharp boundary through a gradual light transition." (E-039)
- "Assuming a synced mask works on every frame." / "Amplifying a small edge error with a large exposure change." (E-157)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." (E-146)
- "Batching one intensity across images with very different noise." / "Applying identical strength to every frame regardless of noise." (E-136)
- "Renaming frames after proofs are sent." / "Accepting conflicting instructions from multiple reviewers." / "Overwriting a prior proof without tracking the replacement." (E-183)
- "Confusing pixel dimensions with PPI metadata." / "Leaving proof watermarks on finals." / "Sending a gallery link without testing downloads." (E-184)
- "Assuming a preferred export setting prevents a social platform from recompressing the file." (E-121)
- "Backing up only the Lightroom catalog." / "Keeping every copy on one drive or at one location." / "Never testing restoration." (E-126)

### Ethics & disclosure rules

- **Editorial events (E-171, E-181):** follow the commissioning outlet's rules; no adding/moving/removing scene content for news delivery; verify names/captions; permitted tonal corrections and crops only.
- **Posed portraits/formals:** blink repair from a neighbouring frame is acceptable only for permitted posed portraits with matching pose/gaze/lighting — never for news or when it changes what the scene documents (E-169); still external-only in Photograph.
- **Client approval & privacy (E-183, E-125):** publish restricted proofs with stable IDs; strip GPS/sensitive metadata on public copies; deliver only approved versions.
- **Backups (E-126):** 3 copies, 2 media, 1 offsite; include originals + sidecars/recipes; test restore.

---
