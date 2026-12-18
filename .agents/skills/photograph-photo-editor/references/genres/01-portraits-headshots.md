# 1. Portraits & Headshots

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-040, E-053, E-058–E-078, E-167, E-168, E-207 (plus E-017, E-063/E-064, E-069–E-071, E-082–E-085, E-114, E-116, E-155, E-161).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | **Heavy.** Consent/approval and likeness boundaries (E-082), use class and disclosure (E-083–E-085), gaze/expression intent (E-205, E-207), blemish triage before touching anything (E-058). Decide what must be preserved: pores, freckles, moles, scars, expression lines, body shape. |
| 1 | Eye-line/headroom crop per client aspect; team headshots match eye line, head scale, headroom, background/contrast to reference (E-167) but never equalize complexions. Lens/CA/defringe check at corners. |
| 2 | Set exposure on the face/skin (p50 ~0.45–0.55); protect skin highlights (`highlights` −15..−30); lift shadows gently (+10..+25); keep `contrast` low/moderate; `clarity` 0..+5, `texture` −5..0 on skin. |
| 3 | **Heavy.** Neutral WB first; skin hue plausible (~52° OKLab reference, not a saturation target — E-053); don't use a universal skin RGB/hue (E-040); preserve makeup/lighting colour; mixed light (window/tungsten) planned for Pass 4. |
| 4 | **Heavy.** Subject/skin mask `exposure` +0.1..+0.25 (backlit up to +0.4–0.8), background −0.1..−0.25 + `blur` 20–45 + `clarity` −5..−10; eyes/teeth tiny masks; radial dodge/burn; local skin `temp`/`tint`/`hue`/`saturation` ±3..±15. Keep total slots ≤ 6–8. |
| 5 | **Heavy.** `spots` for transient blemishes/dust with same-plane donors; keep pores/freckles/scars; micro/broad dodge & burn via masks (E-063/E-064); under-eye lift; iris/eye-white/teeth refinements; no Liquify, frequency separation, AI/PortraitPro, generative fill (E-065, E-076, E-079–E-081, E-089 — external-only); blink repair from donor frame external-only (E-169). |
| 6 | Restrained Look or manual grade; protect skin hue/saturation; avoid heavy grain/vignette/halation on faces; HSL orange checks every time (E-033). |
| 7 | `nr` 10–25 (skin texture!), `nrColor` 20–40, `sharpen` 15–30 with `sharpRadius` 0.8–1.1, `sharpDetail` 20–35, `sharpMask` 40–60; creative `sharpen` +10..+30 only on eyes/lashes via tiny mask; vignette −8..−20 soft; grain 0–10 (or Look grain); halation only for backlit rim light. |
| 8 | E-077 natural-finish QC + E-161 naturalness: toggle retouch/masks, inspect 100% and delivery size; team/series sync via `match-vibe` + per-person skin correction; check head scale/headroom (E-167). |
| 9 | Client delivery: sRGB JPEG/PNG per brief, dimensions/aspect; no reshaping without approval; record retouch/disclosure notes (E-082–E-084). |

### Recommended Looks & mask strategies

- **Natural/clean portrait:** `none` or `pacific` (Classic portrait; contrast −8, highlights −22, shadows +16, vibrance +6, sat −10%, grain 12/22/35) at `lookAmt` 50–80; `lookMood` −20..+20.
- **Soft warm:** `apricot` (soft warm, exposure +0.08, temp +6 + Warm family) or `amber` (warm print, temp +14 + Warm family) at 50–75; `goldenhr` for late-sun portraits (highlights −20, shadows +14, bloom/halation 8).
- **Airy/pastel:** `rosewater`, `paper`, `linen` at 50–75 (they lift blacks/exposure and lower saturation; watch skin contrast).
- **Cinematic/editorial:** `tealhour` (teal-orange; protect skin from orange push) or `cyanite` (bleach bypass, sat −52%, contrast +34 — strong; use 30–60) at moderate amounts.
- **Monochrome:** `ashgrove` (soft mono, grain 14), `selenium` (toned B&W, grain 22), `cinder` (punchy, grain 52 — heavy), `noir` (hard, vignette −26, grain 30) at 40–75; check skin tones/skin detail.
- **Vivid/slide:** `marigold` or `saturday` at 40–65 only for stylized fashion/editorial, not colour-critical work.
- **Masks:** `subject` or `skin` (via `auto-mask --kind skin`), `background`, `radial` eyes/dodge-burn, `brush` teeth/eye whites/skin patches, `linear` for window light falloff; boolean `sub`/`int` to keep masks off lips/eyes/hair. Slot budget example: skin (1) + background (1) + eyes (1) + teeth (1) + radial dodge (1) + local skin colour (1) = 6.

### Target tonal & colour traits

- Face/skin midtone `p50` ≈ 0.42–0.58; skin highlights textured (`highlights` negative, `p99` < ~0.95 unless deliberate bright beauty); shadows on face open but not flat.
- Skin hue near the warm orange line (~52° OKLab); chroma moderate and natural (don't push saturation to clip); no green/magenta cast; tint neutral; lips/eyes/teeth natural (teeth not blue-gray, eye whites not brightest).
- Contrast moderate; texture preserved (pores visible at 100%, not plastic); background slightly darker/softer than subject for separation.
- Grain subtle at delivery size; vignette soft, not muddying hair/skin.

### Common mistakes (from the KB)

- "Treating pores and freckles as noise." / "Removing permanent features by default." / "Making edits visible only at extreme zoom." (E-058)
- "Using a universal RGB or hue value for all skin." / "Correcting genuine redness as if it were always a cast." / "Making a global orange adjustment to fix one face." (E-040)
- "Reading the entire frame as if the trace were all skin." / "Using one target saturation for everyone." / "Treating the vectorscope as a measure of skin exposure." (E-053)
- "Using one reference hue for several people." / "Uniforming natural cheek color away." / "Letting the mask spill onto lips or blond hair." (E-066)
- "Making a bright stripe under the eye." / "Forcing identical correction on both eyes." (E-067)
- "Erasing every crease." / "Sampling a smooth cheek for fine eyelid texture." (E-068)
- "Sharpening the entire eye socket." / "Turning the pupil gray." / "Making both eyes equally bright despite directional light." (E-069)
- "Painting white over the sclera." / "Desaturating the tear duct and lids." / "Removing all veins and shading." (E-070)
- "Whitening gums and gaps." / "Making teeth blue-gray." / "Making every tooth the same brightness." (E-071)
- "Using cheek texture on the lip." / "Erasing all vertical lip lines." (E-073)
- "Treating every stray strand as a defect." / "Sampling background color into the hairline." (E-074)
- "Applying a slimming preset by default." / "Checking only the body and missing warped background lines." / "Assuming approval removes disclosure obligations." (E-076)
- "Trusting a preset without checking each face." / "Changing proportions unintentionally." (E-080)
- "Softening wrinkles in an eye-cream result image." / "Digitally lengthening lashes for a mascara effect." / "Assuming a disclaimer cures a misleading visual claim." (E-084)
- "Treating skin blemishes as equivalent to sensor dust." / "Using an AI reconstruction because it looks realistic." / "Assuming disclosure makes a prohibited manipulation acceptable." (E-085)
- "Matching headroom but not head scale." / "Equalizing different complexions." / "Checking files only one at a time." (E-167)
- "Erasing permanent features without approval." / "Repeating the same cloned texture." / "Removing natural cheek or eye-socket shading." (E-168)
- "Reviewing only at high magnification." / "Assuming visible pores prove the face is not over-retouched." (E-077)
- "Grading each frame in isolation." / "Making product changes before confirming what the image must represent." (E-078)
- "Using a donor with a different head angle." / "Masking too much of the face." / "Missing doubled eyeglass frames." (E-169)
- "Applying the same heavy look to every lighting condition." (E-146)

### Ethics & disclosure rules

- **Consent and approval (E-082):** agree in advance on permitted appearance changes and who approves; a publication release is not blanket approval for reshaping; record material changes.
- **Market disclosure (E-083):** for ads/sponsored/commercial model images, check the market. The KB cites Norway's regulator specifying approximately 7% of image area for the standard label (normally upper-left with placement exceptions; guidance includes removing a single pimple) and France's commercial model rule requiring « Photographie retouchée » when software makes the silhouette thinner or thicker. Verify current guidance; a platform crop must not conceal the label.
- **Truthful claims (E-084):** never soften wrinkles/lengthen lashes/whiten teeth to exaggerate a cosmetic product's effect; keep before/after comparable; disclaimers don't cure misleading visuals.
- **Documentary limits (E-085, E-162):** for news/documentary/contest portraits, only permitted tonal/colour corrections; no cosmetic healing, reshaping, or generative changes; disclosure never makes a prohibited edit acceptable.
- **Identity/body:** Photograph cannot reshape (Liquify is external-only E-076); any external reshape needs explicit approval and disclosure.
- **Series/team headshots:** match framing/background/tone, not skin tone (E-167).

---
