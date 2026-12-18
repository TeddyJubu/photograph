# 8. Wildlife & Sports / Documentary

> Part of [Genre Workflows](../genre-workflows.md). Run the 10-pass loop in [pass-playbook.md](../pass-playbook.md).

**Primary KB entries:** E-085, E-162, E-180, E-181 (plus E-058, E-105/E-107, E-113/E-114, E-116/E-117, E-132, E-136, E-155, E-160, E-161, E-164, E-184, E-204–E-206).

### Pass emphasis / overrides

| Pass | Emphasis / override |
| --- | --- |
| 0 | **Heavy.** Editorial/outlet/contest rules first (E-085, E-162, E-181); cull for behavior/gesture/expression/timing over sharpness (E-180, E-204, E-205); AI culling external-only (E-160); decide documentary vs creative use; if documentary, scene content is protected (no adding/moving/removing). |
| 1 | Crop to strengthen subject while preserving meaningful habitat/context (E-180); level horizon (not sloped shoreline/field edge); check CA/defringe on backlit fur/feathers; keep enough pixels for delivery crop. |
| 2 | Protect highlights on white plumage/fur/water (`highlights` −20..−40); lift shadows cautiously for dark fur/eyes (+10..+25) without noise; moderate contrast; avoid flattening habitat with global shadows/dehaze. |
| 3 | WB neutral from known neutrals (grey card, neutral grey plumage/feathers, stadium surfaces); mixed stadium/arena lighting zones handled locally in Pass 4 (E-039); preserve natural habitat/stadium colour; no creative cast in editorial. |
| 4 | Subject/animal/object mask (`--kind subject` or `--kind object --point u,v`) with subtle `exposure` +0.1..+0.3, `shadows` +10..+25, `clarity` +5..+10, `texture` +5..+10; background mask −0.1..−0.2 + `blur` 20–40 + `clarity` −5..−10 (don't over-blur habitat into fake bokeh); radial/brush on eyes/face `sharpen` +10..+25, `texture` +5..+10, `exposure` +0.05..+0.15; linear gradients for uneven light; keep total slots small. |
| 5 | Only transient cleanup: sensor dust spots in sky/water (heal/clone on clean donor), small distractions if non-documentary/creative and allowed; **never** add/move/remove scene content, cosmetic-heal animals/people, or use AI/generative reconstruction in news/documentary (E-085, E-162, E-181); blink/eye issues: choose another frame, not donor compositing for news (E-169 is posed-portrait only). |
| 6 | Editorial: `look: "none"` or restrained `pacific`/`verde`/`nordlys`/`glacier` at `lookAmt` 25–55; keep natural colour; no film leaks/grain/halation, no teal-orange, no heavy vignette, no mono unless editorial style permits; creative wildlife/sports can use `saturday`/`marigold`/`sienna`/`goldenhr` at 40–65 but still avoid misleading colour. |
| 7 | **Heavy.** Noise is critical: `nr` 25–45, `nrColor` 50–70 for high-ISO wildlife/sports/night; inspect eye, fine feather/fur texture, and background at 100% (`render --crop-100`), avoid waxy detail; `sharpen` 20–35, `sharpRadius` 0.8–1.1, `sharpDetail` 20–35, `sharpMask` 40–60; creative local sharpen on eyes only; grain 0–8 (or none in editorial); no halation/leak/dust; vignette 0..−10 only if natural. |
| 8 | **Heavy.** Check behavior/gesture choice, authenticity, naturalness (E-161), noise vs texture, sharpening halos, species/identity/caption accuracy (E-181), before/after honesty; for sports selects review peak action + reactions + context. |
| 9 | Deadline-first: export sRGB JPEG per outlet specs (`--q`, `--long`, `--sharp`), captions/IPTC and transmission are external (Photograph metadata limited to EXIF artist/copyright + GPS strip — E-181/E-125); verify files received; keep originals + edit record; disclose permitted material changes plainly (E-162); C2PA external (E-163). |

### Recommended Looks & mask strategies

- **Editorial/natural:** `none`; `pacific` (soft neutral portrait), `verde` (habitat greens, grain 24 — use low `lookAmt` to keep grain subtle), `nordlys`/`glacier` (cool clean), `saturday` (rich sky/colours at 40–60).
- **Warm golden wildlife:** `goldenhr`/`apricot`/`amber` at 40–65 for creative/golden-hour shots.
- **Creative sport:** `marigold`/`saturday` at 40–65; `tealhour` only for stylized features, not news.
- **B&W:** `ashgrove`/`selenium`/`cinder` only if editorial style/outlet permits.
- **Avoid in news/documentary:** `neon`, `sodium`, `dusk`, `lamplight`, `crossbath`, `peelapart`, `postcard`, `cyanite`, `noir` (unless outlet approves B&W), any heavy grain/leak/halation.
- **Masks:** subject/animal/object, background (gentle), radial/brush eyes/face, linear for light falloff, color mask only if neutral/grey reference needs correction. Example: subject (1) + background (1) + eye radial (1) = 3 slots.

### Target tonal & colour traits

- Natural colour fidelity: neutrals neutral, habitat/stadium colours believable; no heavy stylized cast in editorial; skin/fur/feather tones natural.
- `p50` ≈ 0.40–0.55; highlights on white plumage/fur/ball/water unclipped (`highlights` negative, `p99` ≤ ~0.95); shadows retain fur/feather detail without noise.
- Noise low without smoothing away feather/fur texture; sharpness on eye/face with no halos; background softly separated without fake bokeh cutouts; grain 0 (editorial).

### Common mistakes (from the KB)

- "Picking sharpness over the best behavior by default." / "Smoothing away feather or fur texture." / "Oversharpening edges to compensate for heavy denoise." (E-180)
- "Trusting a roster shortcut without verification." / "Applying cosmetic or content edits to news images." / "Missing reactions while selecting only peak action." (E-181)
- "Treating skin blemishes as equivalent to sensor dust." / "Using an AI reconstruction because it looks realistic." / "Assuming disclosure makes a prohibited manipulation acceptable." (E-085)
- "Assuming disclosure overrides a rule." / "Describing a composite only as 'enhanced'." / "Using strong tonal adjustments to remove relevant information without altering objects." (E-162)
- "Picking technical sharpness over expression or timing." (E-160)
- "Retouching during the first pass." / "Choosing for sharpness alone." / "Deleting rejects before checking coverage." (E-164)
- "Using burst rate instead of anticipation." / "Choosing the sharpest frame without checking the gesture or relationships." (E-204)
- "Confusing exaggerated expression with authentic emotion." / "Captioning an inferred internal state as fact." (E-205)
- "Assuming an evocative frame explains the event by itself." / "Sequencing similar images that add no information." / "Editing out evidence that changes the meaning." (E-206)
- "Smoothing until surface texture disappears." / "Using strong sharpening to undo the softness and bringing the noise back." (E-116)
- "Treating colored edge fringes as random noise." / "Removing small legitimate color accents along with speckles." (E-117)
- "Sharpening noisy shadows along with real edges." / "Stacking strong camera and editor sharpening." (E-113)
- "Sharpening the whole subject instead of the intended features." / "Leaving a visible transition at the mask boundary." (E-114)
- "Stacking strong conventional denoise on top of AI denoise without checking texture." / "Batching one intensity across images with very different noise." / "Judging only smooth patches." / "Mistaking denoised texture for recovered fact." / "Applying identical strength to every frame regardless of noise." (E-136)
- "Blurring every background object by the same amount." / "Leaving cutout halos around hair." / "Adding conspicuous bokeh to a scene with no plausible bright sources." (E-152)
- "Applying a uniform orange glow." / "Using broad bloom as a substitute for a localized halo." (E-155)
- "Approving a thumbnail without checking the edges." / "Mistaking visual plausibility for fidelity." (E-161)
- "Applying the same heavy look to every lighting condition." / "Stacking strong looks without checking the input rendering." (E-146)
- "Leaving second-camera clocks out of sync." / "Removing a unique moment because it is technically imperfect." (E-170)
- "Finishing the whole gallery before sending priority images." (E-171)
- "Confusing pixel dimensions with PPI metadata." / "Sending a gallery link without testing downloads." (E-184)

### Ethics & disclosure rules

- **Documentary/news/contest (E-085, E-162, E-181):** only permitted tonal/colour corrections and crops; no adding, moving, removing, cosmetic healing, or generative reconstruction; disclosure does not make a prohibited edit acceptable; check the specific outlet/contest rules before editing; keep camera original and separate documentary from creative versions.
- **Wildlife/contest rules (E-180):** check contest/publication processing rules; don't clone out elements or fabricate detail; denoise/sharpen must preserve real feather/fur detail; don't claim recovered fact from denoised texture (E-136).
- **Captions/identities (E-181):** verify every identity/action; roster shortcuts need verification; shared event metadata (venue/date/credit/rights) correct.
- **Sports deadline (E-181):** transmit priority files, confirm receipt; no content edits; permitted tonal corrections/crop per outlet.
- **Provenance/backup:** keep originals + edit record; C2PA external-only (E-163); GPS/privacy filtering on public exports (E-125); 3-2-1 backup (E-126).

---
