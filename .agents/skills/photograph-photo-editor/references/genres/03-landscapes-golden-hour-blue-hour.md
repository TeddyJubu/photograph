# 3. Landscapes, Golden Hour & Blue Hour

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-016, E-018–E-020, E-091, E-172, E-190, E-191 (plus E-004, E-005, E-024/E-025, E-043/E-044, E-105/E-106/E-107, E-145, E-155, E-162, E-192–E-200, E-203, E-217).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | Intent: natural/atmospheric vs dramatic; time of day (golden hour solar elevation ~−6° to +6°; blue hour ~−8° to −4° — E-190/E-191); decide if foreground/background need separate treatment; note external-only HDR bracket merge/panorama/focus stacking if the scene exceeds one frame. |
| 1 | Level against true horizon (not sloping shoreline), correct lens distortion/vignetting, crop to simplify (remove dead foreground/sky), place horizon/POI deliberately (E-192/E-196–E-200/E-217); check corners for CA/defringe. |
| 2 | **Heavy.** Global exposure for the scene while protecting sky/sun highlights (`highlights` −20..−45); open foreground shadows (+15..+35) only where detail helps; preserve tonal depth (don't lift all shadows equally); high-key mist or low-key dusk deliberate (E-024/E-025, E-145, E-203); `dehaze` only when veiled (E-016). |
| 3 | WB accuracy vs atmosphere (E-189): preserve golden warmth/blue-hour cool (restore 30–50% if neutralized); fix unwanted green/magenta casts; avoid neutralizing dawn/dusk colour (E-172). |
| 4 | **Heavy.** Sky mask (`auto-mask --kind sky --refine`, subtract trees/ridge/rooftops) with `exposure` −0.15..−0.4, `dehaze` +10..+20, `saturation` +5..+15 (auto fixRecipe sky: −0.3/15/+8); linear gradient foreground (`exposure` +0.2..+0.5, `shadows` +10..+30); radial dodge for sun/light pool; `lum` mask for clouds/sky highlights; watch ridge halos at 100% (E-091/E-172). |
| 5 | Spot dust/sensor spots in sky (clone/heal on clean sky donor), small distractions; keep natural elements (don't remove landscape features in documentary/contest work — E-162). |
| 6 | Palette from natural anchors: `goldenhr`/`apricot`/`sienna`/`amber` (warm sun), `nordlys`/`glacier`/`nordic`/`haze` (cool/overcast), `tealhour`/`cyanite` (dramatic), `verde` (foliage), `saturday` (rich sky), `paper`/`linen` (soft matte). HSL blue/aqua/green gentle; avoid cyan sky/oversaturated greens. |
| 7 | `texture`/`clarity` local/gentle; `sharpen` 20–40 with `sharpRadius` 0.9–1.2, `sharpMask` 30–55; NR modest unless night; vignette −8..−18 subtle post-crop; grain 0–10 (or film look); halation only for sunset sun if desired (E-155). |
| 8 | **Heavy.** Check skyline/ridge at 100% for halos, sky/foreground transition believability, natural atmosphere retained, foreground still believable at fit (E-172); compare before/after; series/panorama frames (external stitch E-109) consistency. |
| 9 | Export sRGB JPEG/PNG at high resolution; for print compute effective PPI (E-122); keep original + recipe; disclose any sky replacement/HDR merge/composite (external-only E-021/E-099) per E-162. |

### Recommended Looks & mask strategies

- **Golden hour/warm:** `goldenhr` (highlights −20, shadows +14, temp +5, vibrance +8, bloom/halation 8) at 50–80; `apricot`/`amber` for softer/warm print; `sienna` for terracotta canyons/deserts; `marigold` for saturated slide look.
- **Blue hour/cool:** `nordlys` (crisp cool, temp −8 + Cool family), `glacier` (clean cool, temp −16), `nordic` (muted blue-green), `haze` (soft overcast); `tealhour`/`cyanite` for moody drama; `dusk`/`lamplight` only if city lights dominate (Night family exposure −0.6).
- **Foliage/nature:** `verde` (fresh greens, grain 24), `saturday` (rich colour, HSL blue/green bends; clamp blacks ≥ −12, whites ≤ 20 per fixRecipe note).
- **Soft/minimal:** `paper`, `linen`, `rosewater` for mist/air; `noir`/`ashgrove` for B&W landscapes.
- **Masks:** sky (`--kind sky` + `sub` components for trees/ridge/buildings), linear gradients (sky/foreground/water), radial (sun/light pool), lum mask (clouds/highlights), brush for small spill correction. Example budget: sky (1) + linear foreground (1) + radial light (1) + lum cloud (1) = 4 slots.

### Target tonal & colour traits

- Wide but controlled tonal range: `p01` ≈ 0.02–0.05, `p99` ≈ 0.90–0.97 (sun/clouds may clip small speculars); `p50` ≈ 0.35–0.55 depending key.
- Sky holds texture/colour (not grey after recovery, not cyan); foreground has readable detail without looking HDR-flat; natural depth/haze retained where it conveys distance.
- Golden warmth or blue-hour cool preserved intentionally; complementary warm/cool separation natural; greens believable (not neon); no halos along ridges/skyline.
- Local contrast (`clarity`/`dehaze`) adds form without halos; vignette subtle; grain at most light.

### Common mistakes (from the KB)

- "Using Dehaze as a general-purpose contrast slider on a clear scene." / "Removing atmospheric depth or overlooking blocked shadows." (E-016)
- "Expecting a brightness-based mask to recognize objects." / "Narrowing the mask so much that its falloff becomes visible." (E-018)
- "Making the fade so narrow that it looks like a stripe." / "Darkening trees or buildings just because they extend into the sky." (E-019)
- "Using too little feathering." / "Applying the effect to the wrong side of the ellipse." (E-020)
- "Darkening the sky enough to expose halos along the skyline." / "Missing sky visible between branches or through openings." (E-091)
- "Creating halos along a ridge." / "Lifting all shadows to the same brightness." / "Neutralizing intentional dawn or dusk color." (E-172)
- "Confusing a darker white patch with recovered texture." / "Ignoring a magenta or otherwise discolored transition after reconstruction." (E-004)
- "Opening every shadow equally." / "Judging heavily lifted shadows only in a small preview." (E-005)
- "Forcing every picture to contain pure black and pure white." (E-006)
- "Moving endpoints when only middle-tone separation needs work." (E-012)
- "Boosting noise and fine detail when the larger structures are what need separation." / "Missing halos along strongly backlit edges." (E-013)
- "Using Clarity as a sharpening or focus repair tool." (E-014)
- "Amplifying noise or compression artifacts as if they were texture." / "Stacking strong Texture and Clarity without evaluating their combined effect." (E-015)
- "Pushing exposure until pale subject detail disappears." (E-024)
- "Darkening the whole frame and losing the focal highlight." / "Forcing every dark surface to pure black." (E-025)
- "Applying a lens profile to fix leaning verticals." / "Leveling against a sloping shoreline or receding architectural edge." (E-105/E-107)
- "Making every shadow cyan and every highlight orange." / "Giving both hues equal intensity regardless of subject." (E-043)
- "Forcing unrelated colours into the palette." / "Making adjacent hues equally bright and saturated so the subject blends into the background." (E-044)
- "Forcing every histogram to reach both endpoints." / "Confusing deep shadows with accidental clipping." (E-203)
- "Assuming the window lasts exactly 60 minutes." / "Assuming low sun always produces soft shadow edges." (E-190)
- "Arriving after the sky has gone black." / "Assuming a tripod freezes moving subjects." / "Neutralizing all the cool color in editing." (E-191)
- "Treating a grid intersection as mandatory." / "Cropping away useful context to meet the grid." (E-192)
- "Leaving space without considering its shape or purpose." / "Confusing quiet space with a featureless or clipped background." (E-197)
- "Stripping away everything that gives the subject context." / "Removing real scene elements in documentary work where that would misrepresent the event." (E-199)
- "Choosing a sunset plate for a foreground with hard midday shadows." / "Missing the original sky in water, glass, or between branches." / "Leaving the old sky in reflections." / "Accepting bright halos along a skyline." (E-099, if tempted to replace sky externally)
- "Treating HDR merge and tone mapping as the same operation." / "Applying enough local contrast to create halos or give equally strong detail to every region." (E-023)

### Ethics & disclosure rules

- **Material edits (E-162):** sky replacement (E-099), generative expand (E-158), composite additions, or other material changes are external-only and must be plainly disclosed; disclosure never overrides contest/publication rules.
- **HDR merge/panorama/focus stacking (E-021/E-022/E-108/E-109):** external-only; if a contest/outlet restricts composites/merges, follow its current rules and keep originals/brackets.
- **Documentary/contest landscapes:** don't remove real scene elements that change what the scene represents (E-199, E-162); keep originals and edit record.
- **Provenance/backup:** C2PA external-only (E-163); 3-2-1 backup of originals + sidecars (E-126).

---
