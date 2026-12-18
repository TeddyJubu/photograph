# 6. Food Photography

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-176 (plus E-058, E-060/E-061, E-084, E-098/E-099/E-112, E-146–E-149, E-162, E-189).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | Confirm actual serving/menu/recipe; get approval before changing ingredients, portions, or garnishes (E-176); decide styling/mood (natural vs warm editorial) and destination (menu/print/social); note any composite/generative additions are external-only and need disclosure. |
| 1 | Crop to hero the dish; level plate/table lines; perspective correction gentle (don't distort plate shape); remove dead space/table clutter; keep composition appetizing (leading lines/sauce drizzle). |
| 2 | Set dish midtone (`p50` 0.45–0.6); protect plate whites and sauce highlights (`highlights` −15..−30); lift shadows gently to show texture (+10..+20); moderate contrast; avoid crushing dark table/background. |
| 3 | Neutral starting WB (grey card if possible), then restore intentional warmth (E-176/E-189); don't overwarm plate whites to make food look richer; fix green/magenta casts on herbs/plate; preserve natural ingredient colours. |
| 4 | **Heavy.** Dish/hero mask (`subject`/`object` or radial) with `texture` +5..+15, `clarity` +5..+10, `highlights` −10..−25, `exposure` +0.05..+0.2; background/table mask `exposure` −0.1..−0.3, `blur` 20–50, `clarity` −5..−10; radial light on hero ingredient; brush for steam/glass/plate whites protection; local `saturation` +5..+15 on greens/reds only if faithful. Avoid global harsh clarity. |
| 5 | **Heavy but faithful.** `spots` clone/heal crumbs, stains, set marks, stray herbs on plate/table with same-surface donors; preserve texture (crust, seeds, grill marks, sauce sheen); never retouch away texture or change what is being sold; no generative/garnish invention (E-176). |
| 6 | Restrained food Looks: `none` for menu accuracy; `apricot` (soft warm), `amber` (warm print), `goldenhr` (late sun), `sienna` (terracotta/rustic) at `lookAmt` 40–70; gentle HSL orange/yellow/green/red; avoid cyan/teal/neon/nordic/heavy film; no oversaturated neon greens or orange skin-like cast. |
| 7 | `nr` 10–20 (keep texture), `nrColor` 15–30; `sharpen` 15–30, `sharpRadius` 0.8–1.1, `sharpDetail` 20–35, `sharpMask` 40–60; subtle `diffuse` 5–10 optional for soft highlights; no heavy grain/leak/halation; vignette 0..−12 gentle; check at menu/print/screen size (E-176). |
| 8 | Check appetizing cues + ingredient realism: colour plausible, whites not yellow, texture visible, no plastic sheen, steam/glass believable; compare to actual dish; before/after honesty. |
| 9 | Export per destination (menu print/social/web), sRGB; check plate whites/key ingredient colours at delivery size; disclose any external composite/generative additions; keep originals. |

### Recommended Looks & mask strategies

- **Preferred:** `none` (menu/accuracy) or `apricot`/`amber` at 40–70 for soft warmth; `goldenhr` at 40–65 for late-sun/rustic; `sienna` at 40–65 for terracotta/earthy scenes; `paper`/`rosewater` at 30–50 only for airy café/lifestyle.
- **Avoid:** `neon`, `sodium`, `lamplight`, `dusk`, `cyanite`, `tealhour`, `nordlys`/`glacier` (unless cold drinks/ice), heavy `cinder`/`noir` (unless B&W editorial), `crossbath`/`peelapart`/`postcard` (distorts food colour).
- **Masks:** dish/hero mask (`subject`/`object` or radial), background/table mask, radial hero light, brush for steam/glass/plate whites, color mask for a single ingredient correction (careful; E-035). Example: dish (1) + background (1) + radial hero (1) = 3 slots.

### Target tonal & colour traits

- Warm-neutral WB: plate whites neutral-to-slightly-warm (not yellow); `temp` modest positive or 0; `tint` neutral (no green on herbs/plate); chroma moderate–high for fresh greens/reds/yolks, natural for sauces/browns.
- `p50` ≈ 0.45–0.6; highlights on plate/sauce/glass not clipped (`p99` ≤ ~0.95 unless specular glints); shadows show texture in dark table/grill marks without blocked noise.
- Texture visible (crust, seeds, herbs, sauce sheen); background softer/darker than dish; no global harsh clarity; no grain/vignette muddiness.

### Common mistakes (from the KB)

- "Overwarming whites to make the dish look richer." / "Applying harsh clarity to the entire plate." / "Retouching away texture or changing what is being sold." (E-176)
- "Using one oversized stroke for a group of spots." / "Trying to repair a failed dab by repeatedly painting over it." / "Sampling across a hard edge." (E-059)
- "Sampling texture from a different plane or scale." / "Reusing one donor repeatedly." / "Copying from a different lighting zone." (E-060)
- "Reusing the same sample until a pattern becomes obvious." / "Using a soft brush to reconstruct a sharp contour." (E-061)
- "Treating pores and freckles as noise." / "Making edits visible only at extreme zoom." (E-058, general cleanup discipline)
- "Sharpening a deliberately diffused makeup edge." / "Erasing shimmer as if it were noise." (E-072, analogous for glossy sauces/glass)
- "Using Clarity as a sharpening or focus repair tool." / "Applying a strong global setting when only one area needs definition." (E-014)
- "Amplifying noise or compression artifacts as if they were texture." / "Stacking strong Texture and Clarity without evaluating their combined effect." (E-015)
- "Smoothing until surface texture disappears." / "Using strong sharpening to undo the softness and bringing the noise back." (E-116)
- "Judging grain only at 100%." / "Making grain compete with skin or fine fabric." (E-147)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." (E-146)
- "Softening wrinkles in an eye-cream result image." / "Digitally lengthening lashes for a mascara effect." / "Assuming a disclaimer cures a misleading visual claim." (E-084)
- "Accepting invented letters, reflections, or architectural details." / "Assuming a plausible fill is evidence of what was behind the removed object." (E-089)
- "Pasting in a label pass that interrupts believable reflections." / "Inventing label text or altering the product's apparent finish." (E-112)
- "Using a universal chart such as 'blue means calm'." (E-202, if grading by fixed mood rules)

### Ethics & disclosure rules

- **Truthful food representation (E-176, E-084):** match the actual serving in commercial/menu work; obtain approval before changing ingredients, portions, or garnishes; don't retouch away texture or change what is being sold; no fabricated steam/ingredients via generative tools without approval and disclosure.
- **Composites/generative (E-162):** multi-pass food styling composites (E-112), generative fills (E-089), or donor replacements are external-only and must be disclosed where material; follow client/outlet rules.
- **Colour/claims:** don't overwarm or oversaturate to imply a product/ingredient quality that isn't there; keep before/after comparable (E-084).
- **Delivery:** sRGB export per destination; keep originals + sidecar; backup (E-126).

---
