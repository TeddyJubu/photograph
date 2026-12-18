# 7. Architecture & Real Estate

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-105, E-106, E-110, E-111, E-178, E-179 (plus E-021/E-022, E-091, E-105/E-106/E-107, E-162, E-172, E-175, E-184; KB gap T-007 notes local listing-service rules on virtual twilight/disclosure were not verified market by market).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | **Heavy.** Read listing/MLS/client rules and disclosure requirements for virtual twilight/alterations (E-179; verify local rules — KB gap). Classify single-frame vs multi-exposure: flash/ambient blending (E-110), window pull from matched exposure (E-111), window pull + flash/ambient (E-178), HDR bracket merge (E-021), manual bracket blend (E-022), twilight exterior blending/virtual twilight (E-179) are **external-only multi-frame/compositing steps** — agree on them or state the single-frame limit. Protect truth of permanent features/view. |
| 1 | **Heavy.** Manual lens correction `lensDist`/`lensVig`/`ca`/`defringeP`/`defringeG` (no lens-profile DB — E-105 partial); correct converging verticals/horizontals with `geo.perspV`/`perspH` (start ±5..±25; don't over-stretch rooms/furniture/people — E-106); crop **after** transform; level using true verticals/horizontals, not sloped furniture; check edge stretching and resolution after crop. |
| 2 | Balance interior exposure vs windows: protect window highlights (`highlights` −30..−60) and open interior shadows (`shadows` +15..+35) without HDR flattening; set whites/blacks for wall brightness; avoid over-brightening small rooms artificially (E-106). |
| 3 | WB for dominant interior light; neutral walls/furniture (avoid yellow/green/magenta cast); mixed light (tungsten interior + daylight windows) planned for local Pass 4 correction (E-039); for exteriors preserve twilight cool/warm balance (E-191). |
| 4 | **Heavy (single-frame limits).** Sky mask (`--kind sky`, subtract roofline/trees) with `exposure` −0.2..−0.5, `dehaze` +10..+25, `saturation` +5..+10 — watch roofline halos; window brush/radial/linear mask for local `highlights` −30..−60 + `exposure` −0.2..−0.4 to pull single-frame window view (if clipped → external bracket blend); lamp masks `temp`/`tint` to fix warm/cool mixed cast; linear/radial gradients for floor/wall light; foreground/room sculpting. **External-only:** E-110/E-111/E-178 window pull + flash/ambient blending, E-179 twilight exterior blending/virtual twilight, E-021/E-022 HDR/bracket blends. |
| 5 | Spot dust/scratches/sensor spots/outlet distractions (clone/heal with matching wall/floor donor); remove only transient non-material items and only if listing/client rules allow; never alter permanent features or view (E-179, E-162). |
| 6 | Clean, restrained Looks: `none` or low-amount `nordlys`/`glacier`/`nordic`/`haze` (30–60) for crisp/cool real-estate style; `amber`/`goldenhr` low (30–50) only for twilight/lifestyle; avoid heavy grain, leaks, halation, teal-orange, `cinder`/`noir`/`neon`; keep whites neutral, HSL minimal. |
| 7 | `lensVig` correction first, then optional creative vignette 0..−10; `nr` 15–30, `nrColor` 30–50 for interiors/high ISO; `sharpen` 20–35, `sharpRadius` 0.8–1.1, `sharpDetail` 20–35, `sharpMask` 30–55; no grain/leak/halation/dust; check perspective-corrected edges and noise amplification in corners (E-105). |
| 8 | **Heavy.** Verify verticals/horizontals, room proportions, edge stretching, window brightness plausibility (daylight window still reads as light source — E-111/E-178), roofline/skyline halos, no pasted-poster look; confirm honest disclosure of virtual twilight/alterations; compare with original/source frames. |
| 9 | Export sRGB JPEG/PNG per listing/MLS/client spec (dimensions/long edge, q, no watermark/frame, `--no-frame`); metadata privacy (GPS stripped; E-125); keep original + disclosed derivative labeled (e.g., virtual twilight), archive source frames; deliver verified files (E-184). |

### Recommended Looks & mask strategies

- **Preferred clean real-estate:** `none`; `nordlys` (crisp cool, temp −8) / `glacier` (clean cool, temp −16) / `nordic` (muted blue-green) / `haze` (soft cool) at `lookAmt` 25–55; adjust `temp` globally for neutral walls.
- **Twilight/warm lifestyle:** `goldenhr`/`amber`/`sienna` at 30–50 only when scene warmth is real (sunset/twilight); avoid `dusk`/`lamplight`/`neon` unless city night exterior (Night family exposure −0.6; compensate).
- **Avoid:** `crossbath`, `peelapart`, `postcard`, `cyanite`, `tealhour`, `cinder`, `noir`, `neon`, `sodium`, heavy grain/leak/halation.
- **Masks:** sky (roofline subtract), linear gradients (ceiling/floor/wall), brush/radial/linear window mask, lamp zone `temp`/`tint`, `lum` mask for window highlights, background/foreground gradients. Example budget: sky (1) + window (1) + lamp temp (1) + interior gradient (1) = 4 slots.

### Target tonal & colour traits

- Verticals/horizontals truly parallel (or deliberately natural); room proportions believable, no stretched furniture/people; corners even (`lensVig` corrected) and sharp.
- Interior `p50` ≈ 0.42–0.6; windows hold view detail or read as plausible bright source (`p99` ≤ ~0.95 where view matters; small lamps/speculars may clip); shadows open with texture, not noisy.
- Walls/furniture neutral grey/white (no yellow/green/magenta cast); `temp` near neutral with slight warmth allowed for mood; chroma restrained; sky natural blue/twilight (not grey/cyan), no halo along roofline/trees.
- No heavy grain/vignette; sharpening clean on architectural lines/labels.

### Common mistakes (from the KB)

- "Applying a second correction without checking what the file already received." / "Using a lens profile to fix leaning verticals." / "Using a similar-looking but incorrect profile." / "Trying to fix converging verticals with distortion correction alone." (E-105)
- "Using a genuinely sloped edge as a vertical reference." / "Correcting convergence so strongly that furnishings or people stretch." / "Drawing guides on the wrong lines." / "Stretching a small room to look larger." / "Cropping before checking the transform." (E-106)
- "Changing framing between exposures." / "Assuming Luminosity mode removes every mixed-light cast or flash artifact." (E-110)
- "Darkening the view until the panes look like pasted-in posters." / "Letting the outdoor layer spill over trim, reflections, or blinds." (E-111)
- "Leaving a hard halo around the trim." / "Darkening the view until it looks pasted in." / "Masking spill onto curtains or furniture." (E-178)
- "Making window light unnaturally orange." / "Creating a halo around the roofline." / "Sending a virtual dusk file as if it were captured at dusk." (E-179)
- "Darkening the sky enough to expose halos along the skyline." / "Missing sky visible between branches or through openings." (E-091)
- "Creating halos along a ridge." / "Lifting all shadows to the same brightness." / "Neutralizing intentional dawn or dusk color." (E-172)
- "Setting a global compromise that leaves the subject wrong." / "Drawing a sharp boundary through a gradual light transition." / "Expecting white balance to restore clipped channels or colour information the light never revealed." (E-039)
- "Using a hard digital mask on a soft lighting transition." / "Lifting shadows until noise dominates." (E-140)
- "Leaving a dark line at a horizon." / "Burning every corner by habit." / "Expecting a featureless clipped highlight to regain texture." (E-141)
- "Confusing a golden rectangle with subject placement on a spiral." / "Rotating and resizing overlays until some detail happens to fit." (E-217)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." (E-146)
- "Sharpening noisy shadows along with real edges." / "Stacking strong camera and editor sharpening." (E-113)
- "Using a large radius for small details." (E-132)
- "Assigning the destination profile instead of converting." / "Removing the embedded profile." (E-048)
- "Assuming a website preserves embedded credits." / "Checking the catalog metadata instead of the exported file." (E-125)
- "Using a different paper profile..." (not relevant unless printing)
- "Assuming HDR merge and tone mapping are the same operation." / "Applying enough local contrast to create halos or give equally strong detail to every region." (E-023, if HDR merged externally)
- "Pivoting around the tripod socket when foreground parallax matters." / "Overusing Boundary Warp on architecture." / "Missing duplicated moving subjects." (E-109, if panorama stitched externally)

### Ethics & disclosure rules

- **Honest property representation:** do not misrepresent permanent features, the view, or room size; window pulls must use the property's actual view (E-111/E-178); don't substitute a different view or remove material features (E-111).
- **Virtual twilight/disclosure (E-179, E-162):** treat day-to-dusk conversion as a distinct, potentially restricted deliverable; keep the original and label the derivative as virtually altered where permitted/required; never send a virtual dusk file as if captured at dusk.
- **Local rules (KB gap T-007):** listing-service disclosure rules for virtual twilight and other alterations were not verified market by market — verify current MLS/listing/client rules before delivery.
- **Multi-frame composites (E-021/E-022/E-110/E-111/E-178/E-179):** external-only; disclose material compositing; keep source frames; don't use flash/ambient blend to hide defects.
- **Metadata/privacy (E-125):** strip GPS/sensitive fields from public listing exports (Photograph strips GPS by default); keep originals + sidecars + disclosed derivative versions.

---
