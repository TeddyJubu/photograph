# 5. Product & E-Commerce

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-030, E-048, E-173–E-175 (plus E-028, E-031/E-032/E-052, E-034/E-035, E-037, E-089, E-112, E-121/E-122/E-123/E-124, E-162).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | **Heavy.** Record channel rules (background, framing, overlays, format, dimensions, file size) — verify current rules for the listing's region/category (KB cites Amazon's public seller guide: product fills at least 85% of frame; Google Merchant Center announces 500×500 px minimum from Jan 31, 2027, recommends ~1500×1500+). Identify SKU/variant/view; colour accuracy is the protected element; decide if white-background isolation is needed (external-only E-173) and whether multi-pass lighting composite is needed (external-only E-112). |
| 1 | Square/vertical/channel aspect; straighten and correct perspective (product edges parallel, no keystone); minimal lens distortion; crop to channel framing/percentage (85% fill rule is an external check; crop via `geo.crop`); check label edges. |
| 2 | Set product midtone; protect label/packaging highlights (`highlights` −20..−40); set whites/blacks to represent background/white packaging without clipping the product (E-173: don't make product white by clipping whole image); avoid contrast pushes that clip brand colours. |
| 3 | **Heavy.** Neutral target/grey card under product lighting (E-030); `temp`/`tint` neutral; no warm/cool creative cast; verify neutrals and brand colours; chart profiling/camera profiles external-only (E-031/E-032/E-052); mixed light (softbox vs room) corrected locally. |
| 4 | Minimal, restrained masks: `object` (via `--point u,v`) or `subject` for subtle exposure/clarity; background mask only for separation (no background replacement in Photograph — E-173 external-only); brush mask to protect label/logo/white packaging; color mask for correcting one product colour range (E-035) only if faithful to reference. |
| 5 | **Heavy but conservative.** `spots` clone/heal dust/scratches/seams/threads on same-material donor; preserve product finish, texture, colour, label text; never invent label text or alter apparent finish (E-112/E-173); no generative edits. |
| 6 | **Mostly none.** Colour accuracy over style: `look: "none"` preferred; low-amount `glacier`/`nordlys` (30–50) only for clean cool e-commerce style; no film looks, leaks, heavy grain, heavy vignette, teal-orange, or HSL hue shifts that change product colour; gentle `vibrance` or HSL only to match reference under consistent light (E-174). |
| 7 | Clean detail: `nr` 10–20, `nrColor` 15–30; `sharpen` 20–35, `sharpRadius` 0.8–1.0, `sharpDetail` 20–35, `sharpMask` 30–50 (label edges crisp, no halos); no grain, halation, leak, dust, tilt/motion; vignette 0 (clean catalogue) or very subtle for lifestyle only. |
| 8 | Check SKU/variant/colour fidelity, label legibility, background cleanliness, edges at 100%, and listing-role fit (main vs detail/scale/lifestyle). Compare with product/approved reference under consistent light (E-174). |
| 9 | **Heavy.** Export per channel/SKU/variant/view: sRGB JPEG/PNG, channel dimensions/long edge, q 90–95, `--no-frame`, no text/frame, verify dimensions/file size/prohibited elements/correct variant/listing preview (E-175); naming convention; keep masters/originals; promise only what sRGB delivery can guarantee (screens vary — E-174). |

### Recommended Looks & mask strategies

- **Preferred:** `none` with accurate `temp`/`tint` and restrained `contrast`/`clarity`/`vibrance`.
- **Clean cool e-commerce:** `glacier` (temp −16, highlights −10, exposure +0.05) or `nordlys` (temp −8, crisp cool) at `lookAmt` 25–45 — only if brand/channel accepts a cool style; never on colour-critical SKU reference images.
- **Warm/lifestyle only:** `apricot`/`amber` at 30–50 for secondary lifestyle images, not main product images.
- **Avoid:** mono Looks unless brand is monochrome, `cinder`/`noir`/`neon`/`sodium`/`dusk`/`lamplight`/`crossbath`/`peelapart`/`postcard`, heavy grain/vignette/halation/leak.
- **Masks:** `object`/`subject` for subtle separation; brush protect label/logo; `color` mask + `MaskAdj.hue`/`saturation` for one colour range correction; background replacement/white isolation is **external-only** (E-173).

### Target tonal & colour traits

- Neutrals neutral (`temp`/`tint` ≈ 0; `inspect` neutral near balanced, `mean` channels balanced); no warm/cool cast on white/grey packaging.
- Product midtone `p50` ≈ 0.45–0.65 depending background; whites keep texture/detail (`p99` ≤ ~0.97 except intentional pure-white background, which requires external isolation); blacks show shape (no crushed edges).
- Chroma matches approved product reference; no clipped brand colours; label edges sharp, no sharpening halos; background clean/even; no grain/halation/leak.
- Framing per channel (e.g., Amazon main image product ≥85% fill — verify current); aspect/dimensions per channel.

### Common mistakes (from the KB)

- "Sampling a specular highlight, tinted wall or brightened paper." / "Assuming every grey exposure card is suitable for colour measurement." / "Using a target frame lit differently from the subject." (E-030)
- "Sampling a clipped white patch." / "Using a chart shot under different light." / "Promising identical color on every customer screen." (E-174)
- "Making the product white by clipping the whole image." / "Leaving halos or cutting off fine details." / "Checking only one background pixel." (E-173)
- "Using the wrong product variant." / "Reusing a promotional alternate as a regulated main image." / "Assuming one platform's size guidance applies everywhere." (E-175)
- "Using a global hue change for a single object." / "Missing coloured reflections on nearby surfaces." / "Leaving hard mask edges on soft or translucent boundaries." (E-035)
- "Sampling an atypical highlight." / "Narrowing the range so much that the edit looks patchy." / "Confusing a colour selection with an object selection." (E-034)
- "Stacking both controls aggressively." / "Treating Vibrance as a perfect skin mask." / "Trying to solve low tonal contrast with saturation alone." (E-037)
- "Accepting invented letters, reflections, or architectural details." / "Assuming a plausible fill is evidence of what was behind the removed object." (E-089)
- "Moving the product between passes." / "Pasting in a label pass that interrupts believable reflections." / "Inventing label text or altering the product's apparent finish." (E-112)
- "Applying a second correction without checking what the file already received." (E-105)
- "Repeatedly resaving a JPEG to make revisions." / "Treating quality numbers as equivalent across applications." (E-127)
- "Using the wrong product variant." (repeated for emphasis, E-175)
- "Assigning the destination profile instead of converting." / "Removing the embedded profile." (E-048)
- "Assuming every TIFF compression option is lossless." (E-128, if lab requests TIFF)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." (E-146)
- "Judging grain only at 100%." / "Making grain compete with skin or fine fabric." (E-147)
- "Sharpening the whole subject instead of the intended features." / "Leaving a visible transition at the mask boundary." (E-114)
- "Using the wrong product variant." (E-175)

### Ethics & disclosure rules

- **Faithful representation:** product colour, texture, label text, and finish must match the actual product; no invented label text/generative changes (E-112, E-089, E-162).
- **Cosmetic/appearance claims (E-084):** don't retouch the advertised feature (whitening teeth/smoothing wrinkles/lengthening lashes) to exaggerate product performance; keep before/after comparable.
- **Composites/generative (E-162):** white-background isolation, sky/scene replacement, multi-pass composites, or generative fills are external-only and must be disclosed where material; follow channel rules (E-175).
- **Marketplace rules (E-175):** verify current rules for region/category/seller account; KB gap T-007 notes marketplace rules are illustrated with Amazon/Google and exceptions were not exhaustively verified.
- **Colour management (E-048):** deliver sRGB unless destination specifies another profile; Photograph cannot embed Adobe RGB/P3/ICC — external conversion required; don't promise identical colour on every customer screen (E-174).
- **Backups/provenance:** keep originals + sidecars; C2PA external-only (E-163).

---
