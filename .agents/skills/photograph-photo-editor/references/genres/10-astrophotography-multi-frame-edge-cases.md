# 10. Astrophotography & Multi-Frame Edge Cases

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-021, E-022, E-108, E-109, E-182 (plus E-001, E-002/E-004/E-005/E-006, E-016, E-029, E-051/E-055, E-091, E-105/E-107, E-116/E-117, E-132/E-133/E-135, E-147/E-155, E-161/E-162, E-172, E-188/E-191).

**Clear split — what is external vs what Photograph does:**

| Task | Where it happens | Notes |
| --- | --- | --- |
| Calibrated deep-sky stacking (E-182) | **External-only** (e.g., Siril): lights + matching dark/flat/bias calibration frames → calibrate → register → reject trailed/cloudy frames → integrate with normalization/rejection → save **linear master before stretching** | Photograph cannot calibrate/register/stack frames. Import the stretched master or finish after external stretch. |
| HDR bracket merge (E-021) | **External-only** (Lightroom HDR Merge, Affinity, etc.): aligned brackets, alignment, deghosting only if needed, save merged master | Photograph finishes the merged single frame; don't merge redundant exposures by habit. |
| Manual bracket blend / luminosity compositing (E-022) | **External-only** (Photoshop layers/masks): align brackets, reveal best exposure per region, refine transitions | Photograph has no layers/multi-frame blend. |
| Focus stacking (E-108) | **External-only** (Helicon Focus, Photoshop Auto-Blend): overlapping focus planes, align, stack, retouch seams from best frame | Photograph cannot extend depth of field across frames; single-frame focus is fixed. |
| Panorama stitching (E-109) | **External-only** (Lightroom Panorama, PTGui): ≥30% overlap single row, projection choice (cylindrical/spherical/perspective), no-parallax point, seam inspection | Photograph finishes the stitched master; check seams again after finishing. |
| Nightscape with tracked sky + fixed foreground | **External-only** compositing (separate sky/foreground stacks) | KB gap T-007 notes coverage focuses on calibrated deep-sky stacking, not planetary lucky imaging or separate foreground/sky stacking. |
| Single-frame nightscape / city astro / Milky Way JPEG or stretched master finishing | **Photograph** (Passes 0–9 below) | Tone stretch, WB, local sky/foreground masks, spot cleanup, restrained look, NR/sharpen, export. |
| Large print upscaling (E-137) | **External-only** (Super Resolution/upscaler) | Photograph cannot invent resolution; export at native/limited enlargement. |
| Planetary lucky imaging | **External-only** (not covered by KB) | Treat as external specialty stacking. |

### Pass emphasis / overrides (single-frame / already-stacked master finishing in Photograph)

| Pass | Emphasis / override |
| --- | --- |
| 0 | Identify source: linear stacked master (needs careful stretch/levels/curves, not display-referred contrast) vs camera JPEG/nightscape; check if stacking/HDR/focus/panorama is still needed (external-only — stop and agree); intent (natural sky colour vs creative); contest/publication rules on stacking/compositing/removing objects (E-162, E-181). |
| 1 | Minimal geometry: level horizon (foreground), crop to composition while keeping stars; lens distortion/CA/defringe on star corners (E-105/E-118/E-119); **no** Generative Expand (E-158 external); if panorama/stack needed, external (E-108/E-109). |
| 2 | **Heavy.** Stretch faint detail carefully: raise `exposure`/`shadows` moderately, set `blacks` to establish sky background floor without clipping faint nebulosity (watch `fracLo`/`p01`); protect star cores/highlights (`highlights` −15..−40); gentle `contrast`/`curve.rgb`; `dehaze`/`clarity` only lightly (avoid star bloat/halos — E-016/E-013); no global clarity overdrive. |
| 3 | WB for natural star/sky colour (or preserve night mood); reduce light-pollution cast with `temp`/`tint` if needed (E-029/E-189); don't neutralize all night cool if creative (E-191); for B&W astro, channel balance affects nebula/star luminance (E-051/E-055). |
| 4 | **Heavy.** Sky/star-field mask (`--kind sky` may struggle on starry sky; use `linear`/`radial`/`brush`/`lum` masks) for sky contrast/dehaze/saturation; foreground mask (linear/radial/brush) for separate foreground exposure lift/shadows/colour (untracked nightscape foreground); radial mask on Milky Way core/galactic centre (`exposure` +0.1..+0.3, `clarity` +5..+15, `dehaze` +5..+15, `saturation` +5..+15); lum mask for star/highlight control; avoid halos around trees/rocks at horizon. |
| 5 | Hot pixels/dust/sensor spots (`spots` heal/clone on clean sky donor; dark-frame subtraction is better done externally); small satellite/plane trails only if permitted and disclosed for documentary/contest (E-162); don't invent stars/objects. |
| 6 | Restrained: `none` or low-amount `nordlys`/`glacier` (cool clean, 25–50) for astro; `lamplight`/`dusk`/`neon`/`sodium` only for city nightscapes with lights (Night family exposure −0.6, halation/bloom built-in); avoid heavy teal-orange/film looks that misrepresent sky colour unless clearly creative; HSL blue/purple gentle to avoid banding/star colour shifts. |
| 7 | **Heavy.** NR critical: `nr` 20–45, `nrColor` 40–70 (auto night 35/50), inspect stars vs background at 100%; sharpening very gentle `sharpen` 10–25, `sharpRadius` 0.7–1.0, `sharpDetail` 15–30, `sharpMask` 50–70 to avoid star bloat/halos; no grain 0–10; vignette −5..−15; `halation`/`bloom` off or very low only for city lights; `diffuse`/`glow` off; check banding in sky gradients (E-139). |
| 8 | Check stars round (no coma/CA/star bloat), natural sky/nebula colour (no purple/green cast), noise vs detail, foreground readable and light-consistent, horizon halo-free, stacking/seam artifacts if externally stacked/stitched; before/after honesty (E-161). |
| 9 | Export sRGB JPEG/PNG at delivery size; large print: compute PPI, upscale externally if needed (E-137); keep originals + linear master + calibration frames (E-126); disclose stacking/compositing/removal per contest/editorial rules (E-162); C2PA external (E-163). |

### Recommended Looks & mask strategies

- **Natural nightscape/astro:** `none` or `nordlys`/`glacier` at 25–50 (cool clean, temp −8/−16 — may over-cool; check sky colour); adjust WB globally rather than stacking a warm look.
- **City nightscape:** `lamplight` (blue night, halation 30/bloom 8), `dusk` (temp −18, halation 40), `neon` (halation 35/bloom 14/glow 4) at 35–65 — Night family adds exposure −0.6/blacks −8, compensate or lower `lookAmt`.
- **B&W astro:** `ashgrove`/`selenium` at 40–65; `noir` only for high-contrast lunar/star fields (vignette −26 may darken corners).
- **Avoid:** `crossbath`, `peelapart`, `postcard`, `marigold`/`saturday` (unless creative star-trail art), `tealhour`/`cyanite` (can misrepresent sky colour), heavy grain/leak/dust.
- **Masks:** sky/star field (`linear`/`radial`/`brush`/`lum`), foreground (`linear`/`radial`/`brush`), Milky Way core (`radial`), horizon blend (`linear` + `sub`/`int`), star highlights (`lum`). Example: sky (1) + foreground (1) + Milky Way radial (1) = 3 slots.

### Target tonal & colour traits

- Sky background dark but not clipped (`p01`/`fracLo` controlled; background floor set with `blacks` without cutting faint nebulosity); star cores/nebula highlights not blown (`highlights` negative; `p99` ≤ ~0.95 unless small star speculars); foreground readable if intended.
- Natural star colours (blue-white/yellow/orange; not magenta/green fringes from CA/over-sharpening); Milky Way warm core vs cool outer dust plausible; city light colour preserved (sodium/neon) without muddy casts.
- Noise controlled while keeping stars/nebulosity; sharpening minimal to avoid star bloat/halos; no heavy grain/halation/leak; gradients band-free (PNG for master, avoid heavy 8-bit JPEG sky banding).

### Common mistakes (from the KB)

- "Using mismatched calibration frames." / "Stretching individual lights before integration." / "Keeping trailed frames that degrade the stack." (E-182)
- "Leaving a gap between sharp zones." / "Assuming automatic alignment fixes subject movement or all changes in magnification." / "Confusing exposure brackets with focus brackets." / "Ignoring halos at foreground edges." (E-108)
- "Pivoting around the tripod socket when foreground parallax matters." / "Using strong boundary warp without checking straight lines near the edges." / "Overusing Boundary Warp on architecture." / "Missing duplicated moving subjects." / "Ignoring mismatched source frames." (E-109)
- "Bracketing too narrowly to capture the missing detail." / "Using strong deghosting by default without inspecting the preview." / "Merging redundant exposures as a habit." / "Using High deghosting by default." / "Assuming a merge requires a heavily tone-mapped look." (E-021)
- "Leaving misaligned doubled edges." / "Blending exposures with mismatched color or an implausible brightness step." (E-022)
- "Expecting RAW to recover detail never recorded by the sensor." / "Repeatedly saving an edited JPEG over the previous JPEG." (E-001)
- "Confusing a darker white patch with recovered texture." / "Ignoring a magenta or otherwise discolored transition after reconstruction." (E-004)
- "Using Dehaze as a general-purpose contrast slider on a clear scene." / "Removing atmospheric depth or overlooking blocked shadows." (E-016)
- "Smoothing until surface texture disappears." / "Using strong sharpening to undo the softness and bringing the noise back." (E-116)
- "Treating colored edge fringes as random noise." / "Removing small legitimate color accents along with speckles." (E-117)
- "Sharpening noisy shadows along with real edges." / "Stacking strong camera and editor sharpening." (E-113)
- "Using a large radius for small details." / "Setting the threshold so high that wanted low-contrast texture receives no sharpening." (E-132)
- "Picking Motion Blur for general softness." / "Turning up Amount before matching the radius to the actual blur." (E-133)
- "Assuming more iterations always recover more usable detail." / "Using a Gaussian model for obvious directional blur." (E-135)
- "Judging grain only at 100%." / "Mistaking colored sensor noise for added film grain." (E-147)
- "Applying a uniform orange glow." / "Using broad bloom as a substitute for a localized halo." (E-155)
- "Expecting conversion of an already posterized 8-bit file to 16-bit to restore lost tones." / "Adding enough dither to create obvious grain." (E-139)
- "Treating a preview-only aliasing as a defect in the file." (E-138)
- "Darkening the whole frame and losing the focal highlight." / "Forcing every dark surface to pure black." (E-025)
- "Neutralizing all the cool color in editing." (E-191)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." (E-146)
- "Approving a thumbnail without checking the edges." / "Trying to hide bad geometry with grain or blur." / "Mistaking visual plausibility for fidelity." (E-161)
- "Using strong tonal adjustments to remove relevant information without altering objects." / "Describing a composite only as 'enhanced'." / "Assuming disclosure overrides a rule." (E-162)
- "Assigning a fixed value to traditional zones..." / "Expecting a curve to restore missing capture detail." (E-145)

### Ethics & disclosure rules

- **Pre-stacking is part of the image:** calibrated stacking (E-182), HDR merge (E-021), bracket blends (E-022), focus stacks (E-108), and panoramas (E-109) are external-only; if a contest/outlet restricts stacking/merging/compositing, follow its rules and keep all source frames + calibration frames + edit record.
- **Disclosure (E-162):** disclose permitted material changes plainly (e.g., satellite/plane trail removed, sky/foreground composited, canvas extended); disclosure never overrides a rule that prohibits the edit.
- **Authenticity (E-161):** denoised/sharpened detail is not recovered fact; don't present invented or AI-upscaled pixels as captured detail (E-137 external-only).
- **Provenance/backup:** C2PA external-only (E-163); 3-2-1 backup of originals, calibration frames, linear masters, sidecars (E-126); privacy/metadata filtering on public exports (E-125).
