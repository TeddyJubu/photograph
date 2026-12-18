# 9. Black-and-White & Film Emulation

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-051, E-055, E-142–E-149, E-154, E-155 (plus E-009/E-012/E-016, E-017/E-018/E-019/E-020, E-026, E-058, E-113/E-116/E-132, E-140/E-141, E-150/E-151, E-161/E-162, E-208).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | Intent: neutral documentary B&W vs toned/expressive B&W vs film-colour emulation; choose stock/print reference or tonal roles (E-145/E-146); decide if grain/halation/leak support the reference; check editorial rules if B&W conversion changes meaning (E-162). |
| 1 | Geometry/crop first (B&W reveals shape/lines); level/crop deliberately; lens/CA/defringe before mono (fringes can become grey artifacts). |
| 2 | **Heavy for B&W.** Shape tonal separation before/with mono conversion: `contrast`, anchored `curve.rgb` S-curve, parametric bands `pcSh`/`pcLi` (E-142 split-grade digital analogue — not split toning); high-key/low-key deliberate (E-024/E-025); for film colour, set neutral baseline exposure/tone first. |
| 3 | For pure B&W, WB matters less (mono weights decide grey) but channel balance/colour-cast before mono affects luminance; for film colour, correct WB first (E-029, E-189). |
| 4 | **Heavy.** Dodge/burn masks (`radial`/`brush`/`linear` + `MaskAdj.exposure` ±0.1..±0.3) to sculpt form and direct eye (E-140/E-141, E-017/E-018/E-019/E-020); sky mask for darkening/brightening sky in B&W (watch noise/halos — E-091/E-051); subject/background separation. |
| 5 | Cleanup dust/spots especially visible in mono (E-058/E-059–E-061); keep texture; no reshaping/AI (E-065/E-076). |
| 6 | **Heavy.** B&W: mono Looks `ashgrove` (soft, contrast +10, grain 14, weights .30/.56/.14), `selenium` (toned, contrast +16, shadows +6, grain 22, weights .25/.60/.15, tone tints), `cinder` (punchy, contrast +36, clarity +12, blacks −8, grain 52, vignette −12, weights .48/.44/.08), `noir` (hard, contrast +48, clarity +18, blacks −16, highlights −12, grain 30, vignette −26, weights .40/.50/.10), or `saturation: -100` neutral desat; digital mono toning (E-144) via restrained `grade.sh`/`grade.hi` tints or `curve.r/g/b`; split-grade contrast (E-142) via anchored curves/`pcSh`/`pcLi` — not split toning; matte blacks (E-149) lift lower-left `curve.rgb` up (not right), anchor above deepest shadows, or `paper`/`linen`/`postcard`. Film colour: `marigold`, `verde`, `pacific`, `postcard`, `rosewater`, `crossbath` (E-148 cross-process), `peelapart`, `amber`, `saturday`, `apricot`, `nordlys`, `paper`, `goldenhr`, `sienna`, `glacier`, `nordic`, `haze`, `linen`, `tealhour`, `lamplight`, `dusk`, `neon`, `sodium`; cross-process also via `curve.r/g/b` (E-148); check Look `fx` before adding grain/vignette/halation. |
| 7 | **Heavy.** Grain output-aware (`grain` 8–45, `grainSize` 15–50, `grainRough` 30–70; judge at delivery size — E-147); halation (`halation` 10–35 around bright sources — E-155); light leak (`leak` 8–25, `leakType` 0–5, `leakRot`, `leakMode` — E-154, subtle and varied); vignette post-crop (E-026); `nr` before sharpening (mono reveals noise/banding); `sharpen` 15–30 with `sharpMask` 40–60 (halos visible in mono); B&W banding/gradients check (E-139). |
| 8 | Check greyscale separation, tonal roles (E-145), skin/facial form, grain at output size, halation only around highlights, no lost detail from matte curves; compare with reference stock/print and intent; before/after honesty. |
| 9 | Export sRGB JPEG/PNG at delivery size; for print remember Photograph has no TIFF/ICC (external for lab profiles); keep originals + sidecar; disclose creative conversions in editorial/documentary if material (E-162); chemical toning/darkroom is external-only (E-143). |

### Recommended Looks & mask strategies

- **Soft B&W:** `ashgrove` at 50–80 (`lookAmt` scales contrast +10, grain 14; mono at any nonzero amount).
- **Toned B&W:** `selenium` at 50–80; add restrained `grade.sh`/`grade.hi` tint (sat 3–10) for sepia/cool variation (E-144).
- **Punchy B&W:** `cinder` at 40–70 (grain 52 is strong; lower `lookAmt` or reduce `grain` after? Look grain is additive — lower `lookAmt` is cleaner).
- **Hard noir:** `noir` at 40–75 (vignette −26, grain 30; strong contrast/clarity; check skin).
- **Matte/faded:** `paper`/`linen`/`postcard` at 40–70 plus lifted-black `curve.rgb` (E-149).
- **Film colour:** `marigold`/`verde`/`pacific`/`rosewater`/`crossbath`/`peelapart`/`amber`/`saturday`/`goldenhr`/`sienna`/`nordlys`/`glacier`/`nordic`/`haze`/`linen` at 50–80; `tealhour`/`cyanite` for cinematic; `lamplight`/`dusk`/`neon`/`sodium` for night film looks (Night family exposure −0.6).
- **Masks:** dodge/burn radial/brush/linear (`exposure` ±0.1..±0.3), sky mask (darken/brighten), subject/background separation, `lum` mask for highlights/shadows; keep slots ≤ 4–6. Don't use masks to fake split-grade colour tinting; split-grade is tonal separation, split toning is colour.

### Target tonal & colour traits

- B&W: true monochrome (R=G=B after mono Look at any nonzero `lookAmt`); rich blacks (not crushed unless matte/faded), textured highlights, clear tonal separation subject/background; skin/facial planes readable; toning subtle (not reading as colour image).
- Film colour: coordinated tonal/colour response from a stated stock/print reference; skin/shadows/bright colours intentional; grain size/strength matched to output; halation localized to real highlights; no heavy look stacked on heavy look.
- `p01`/`p99` consistent with matte/faded intent (lifted black floor in matte looks, not clipped); no channel clipping; gradients smooth (no banding in sky/walls).
- Grain visible but not competing with skin/fine fabric at delivery size; leak/halation subtle and varied across series.

### Common mistakes (from the KB)

- "Discarding colour channels before mixing." / "Darkening skies until noise or halos show." / "Forgetting that a colour slider affects all objects of similar original hue." / "Discarding the color data before choosing the mix." / "Darkening blue skies so far that noise or edge artifacts become obvious." (E-051)
- "Relying on the noisiest channel for the entire result." / "Using extreme or negative weights without checking edge artefacts and clipping." / "Confusing RGB channel weights with hue-family sliders." / "Giving a noisy channel too much weight." / "Using extreme negative weights without checking for blocked or inverted tones." (E-055)
- "Judging the hard exposure in isolation and skipping a combined test." / "Applying this technique to fixed-grade paper." / "Confusing split-grade printing with split toning." (E-142)
- "Assuming all papers shift to the same hue." / "Evaluating only the wet print." / "Treating toner as a substitute for proper fixing and washing." (E-143)
- "Reversing gradient stops unintentionally." / "Making both ends so saturated that the image no longer reads as monochrome." (E-144)
- "Assigning fixed RGB values to traditional zones." / "Using clipping indicators as an aesthetic target." / "Expecting a curve to restore missing capture detail." (E-145)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." / "Assuming a named profile exactly matches every scan or print of that stock." (E-146)
- "Judging grain only at 100%." / "Making grain compete with skin or fine fabric." / "Mistaking colored sensor noise for added film grain." (E-147)
- "Expecting every stock to produce the same cast." / "Crushing one color channel." / "Treating a digital look as chemically equivalent." (E-148)
- "Moving the black input right, which can clip shadows instead of lifting them." / "Flattening every shadow into the same gray." / "Using the identical curve on every frame." (E-149)
- "Grading before correcting inconsistent base exposures." / "Pushing complementary hues equally hard." / "Judging each frame in isolation." (E-150)
- "Assuming presets and profiles do the same thing." / "Saving scene-specific exposure or crop in a general-purpose look." / "Skipping checks on a second camera or lighting setup." (E-151)
- "Applying an opaque orange stripe." / "Using the identical shape on consecutive images." / "Confusing a leak with highlight-triggered halation." (E-154)
- "Applying a uniform orange glow." / "Using broad bloom as a substitute for a localized halo." / "Adding the same strength to diffuse and specular highlights." (E-155)
- "Finishing a crop-relative vignette before choosing the crop." / "Leaving a dark ring or muddying small edge highlights." (E-026)
- "Expecting conversion of an already posterized 8-bit file to 16-bit to restore lost tones." / "Adding enough dither to create obvious grain." (E-139)
- "Sharpening noisy shadows along with real edges." / "Stacking strong camera and editor sharpening." (E-113)
- "Using a large radius for small details." / "Setting the threshold so high that wanted low-contrast texture receives no sharpening." (E-132)
- "Judging solely at high zoom." / "Sharpening noise, skin, and background as strongly as the intended detail." / "Accepting halos as evidence of sharpness." (E-208)
- "Confusing Gradient Map with Gradient Fill." / "Selecting stops that flatten important tonal separation." / "Keeping full opacity when the original subject colour matters." (E-057)
- "Using a universal chart such as 'blue means calm'." (E-202)
- "Applying the same heavy look to every lighting condition." (E-146)
- "Using an AI reconstruction because it looks realistic." / "Assuming disclosure makes a prohibited manipulation acceptable." (E-085)

### Ethics & disclosure rules

- **Editorial/documentary (E-085, E-162):** B&W conversion and strong creative looks can remove or change relevant information; check outlet/contest rules; for documentary keep corrections within permitted tonal/colour limits; disclose permitted material changes plainly; disclosure doesn't override a ban.
- **Film emulation as style:** fine for creative/editorial illustration; don't present a stylized rendering as an unaltered record or claim a named stock is an exact match for every scan/print (E-146).
- **Darkroom/chemical toning (E-143):** external-only; follow safety/instructions for exact toner/paper; not a substitute for proper fixing/washing.
- **Print/delivery:** Photograph exports sRGB JPEG/PNG/WebP only; TIFF/ICC/soft-proof external (E-048/E-050/E-128/E-123/E-124); keep original + recipe/sidecar; backup (E-126).
- **Provenance:** C2PA external-only (E-163); keep readable edit notes for material changes.

---
