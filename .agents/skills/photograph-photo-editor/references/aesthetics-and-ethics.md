# Aesthetics and Ethics for Photograph

Two distillations from the Knowledge Base (`resources/photo-editing-database.sqlite`):

1. **Part A — What makes a photograph beautiful**: all 32 entries of topic
   `T-008` turned into editing criteria you can inspect and act on.
2. **Part B — Ethics, consent, likeness, and disclosure** (`E-082`–`E-085`,
   `E-161`–`E-163`).
3. **Part C — Photograph Capability Boundary Matrix** (native / partial /
   external-only).
4. **Part D — Research gaps** (all 27 recorded gaps across `T-001`–`T-008`) so
   the agent stays epistemically honest.

Evidence tags in the database: `official_documentation` (148 entries),
`expert_opinion` (57), `research` (12). Research findings are task- and
population-specific; no combination of them yields a universal beauty score.

---

## Part A — What makes a photograph beautiful (T-008, 32 entries)

Use these as **inspection criteria during Pass 8 (Holistic QA)** and as
hypothesis sources during every pass. Each criterion lists: what to check, what
to do in Photograph, and the recorded pitfall.

### A1. Focal point and visual hierarchy

**Entries:** E-186 (point of interest), E-196 (visual weight), E-199
(simplify without removing meaning), E-211 (processing fluency).

- **Check:** At fit view / thumbnail size, what do you notice *first*? Name it.
  Is there exactly one dominant cue (placement, focus, light, color, scale)?
  Do brighter edges or distractions compete with it?
- **Do:** Emphasize one cue per pass — local mask exposure/contrast on the
  subject, darken or blur competing edges, crop to remove the strongest
  distraction, radial mask dodge/burn to steer the eye. Reduce clutter with
  crop, spots, or background blur *before* adding contrast.
- **Pitfalls:** Assuming the largest object is the subject; brightening the
  subject without checking brighter edges; counting objects instead of judging
  prominence; a small vivid detail can counterbalance a large quiet area —
  balance is about salience, not size.
- **Fluency:** give viewers a readable way in (grouping, figure-ground,
  recognizable structure) but keep deliberate complexity, ambiguity, or
  surprise that rewards a longer look. Simplicity is not a synonym for beauty.

### A2. Lighting quality and direction

**Entries:** E-187 (hard vs soft light), E-188 (light direction), E-189 (white
balance for accuracy or atmosphere), E-190 (golden hour), E-191 (blue hour).

- **Check:** Shadow **edges** (hard = crisp/graphic, soft = gradual/rendering);
  shadow **placement** (front/side/back reveals or hides form); which light
  should look neutral and which casts should survive.
- **Do:** You cannot change physical light softness in post, but you can honor
  or fight it: hard light wants intact deep shadows and crisp micro-contrast
  (protect blacks, modest `shadows` lift); soft light wants gentle tonal
  separation (`contrast`, local dodge/burn). Preserve warm/tungsten/twilight
  casts when they carry mood (`temp` only partially neutral, or local mask
  neutralization of mixed light). Backlit subjects: lift subject via subject
  mask (`exposure` +0.3–0.8, `shadows`) or keep as silhouette deliberately.
- **Pitfalls:** Confusing softness with brightness; lifting every shadow until
  modeling disappears; neutralizing a cast that carries the mood; expecting
  one global white balance to fix mixed lighting everywhere (use masks);
  sampling a clipped highlight as a neutral reference.

### A3. Composition tools and myth-busting

**Entries:** E-192 (rule of thirds), E-193 (leading lines), E-194 (frame
within a frame), E-195 (deliberate symmetry), E-197 (negative space), E-217
(golden ratio as a crop, not a law).

- **Check:** Does the crop serve the subject's placement, spacing, and visual
  weight? Is there a leading line that connects subject to something worth
  seeing? Does a foreground enclosure add context or just decoration? Is
  there a real symmetry axis to honor?
- **Do:** In Pass 1, try 2–3 bounded crop variants (`geo.crop`, `geo.aspect`):
  thirds-based, centered/symmetric, and a free crop; then judge them side by
  side **with the grid hidden** at the same display size. Keep context that
  explains the subject; give negative space a job (scale, solitude, direction,
  room for text) — around 50% quiet area is an experiment to try, not a rule.
- **Pitfalls:** Treating a thirds intersection or golden spiral as mandatory
  (research found **no clear preference advantage** for rule-of-thirds
  alignment in tested images; the selfie study did not find predicted golden
  ratio adherence); cropping away useful context to meet a grid; rotating and
  resizing overlays until something happens to fit (a descriptive fit is not
  causal evidence); using a crop to disguise an off-axis viewpoint that still
  shows unequal perspective.

### A4. Depth and figure–ground separation

**Entries:** E-198 (figure from ground), E-200 (distinct planes), E-211
(fluency).

- **Check:** Trace the subject's outline — where does it merge with the
  background? Are foreground/middle/background planes readable (overlap,
  scale, perspective) even when everything is sharp?
- **Do:** Separate with tone, color, or focus: background `blur` mask
  30–60 (or `tilt` band), local contrast/exposure on the subject edge, sky
  mask exposure/dehaze to pull a bright merger down, `hsl`/`grade` to separate
  hue. A subtle local tonal edit at the boundary often beats global blur.
- **Pitfalls:** Equating background blur with spatial depth; blurring the
  background without fixing a **bright merger** (a bright patch behind the
  head beats any blur); adding a visible halo while separating; letting a
  foreground object block the main subject.

### A5. Color: palette harmony vs accent contrast, and color–emotion

**Entries:** E-201 (harmony vs accent), E-202 (color–emotion associations).

- **Check:** What is the dominant hue family and the main accent? Does the
  palette want to feel unified (similar hues) or does one object need to stand
  apart (hue contrast)? Check **lightness** contrast as well as hue contrast.
- **Do:** Harmonize by pulling secondary hues toward the family
  (`hsl` band saturation down, hue shifts toward neighbors); create an accent
  by *local* saturation/hue on one object (mask + `saturation`), not by
  raising global `vibrance` across the frame. Judge the palette as a whole
  **and** the subject against its immediate background — they are different
  judgments (harmonious pairs vs appealing figure against ground).
- **Pitfalls:** Assuming complementary colors make the whole image more
  pleasing; treating color harmony and overall preference as interchangeable;
  relying on a universal chart ("blue means calm") — a 30-nation, 4,598-person
  study found **shared** color–emotion patterns **with** language/geography
  differences, and it measured color *terms*, not graded photographs; mistaking
  strong saturation for a clearer emotional message. Describe the mood you
  want without naming a color, then compare a neutral and a graded version.

### A6. Tone: shape the tonal range around the subject

**Entry:** E-203.

- **Check:** Does the global range match the intended rendering? A pale,
  low-contrast scene need not fill the histogram; a dark image need not be
  brightened into a midtone image. Check clipping preview for what is actually
  lost.
- **Do:** Set exposure for the **key subject**; endpoints (`whites`, `blacks`)
  and midtone contrast (`contrast`, parametric curve) to match the intended
  key; if only one area needs more separation, use a local mask instead of
  global contrast. Let tones merge or clip only when the lost detail is
  unimportant or the effect is intentional.
- **Pitfalls:** Forcing every histogram to both endpoints; confusing deep
  shadows with accidental clipping; increasing global contrast when only the
  subject needs it.

### A7. Emotion, story, timing, gaze, and portraiture

**Entries:** E-204 (decisive moment), E-205 (visible emotion), E-206 (legible
story), E-207 (direct or averted gaze).

- **Check:** Does the chosen frame carry the gesture/relationship (compare
  adjacent frames when you have them)? Do face, body, and situation agree? Is
  the gaze direction deliberate (into lens = direct address; at a specific
  target = interaction)? Can the viewer state who/what is involved and how
  they relate?
- **Do:** Mostly this is *selection*, not sliders: pick the frame whose
  gesture/spacing is strongest before editing. In post, protect expression:
  do not smooth the muscles around eyes/mouth (`texture`/`noise` masks away
  from expression areas, or reduced opacity); keep the object/space that makes
  an averted gaze understandable in the crop.
- **Pitfalls:** Choosing the sharpest frame without checking the gesture;
  confusing exaggerated expression with authentic emotion; cropping away what
  makes the gaze readable; captioning an inferred internal state as fact; in
  documentary work, editing out evidence that changes the meaning.

### A8. Technical rendering: sharpen for perceived detail at output size

**Entry:** E-208.

- **Check:** At 100%, is useful detail actually soft (focus/motion), or just
  not yet sharpened? Sharpening cannot recover missed focus or motion blur.
- **Do:** Diagnose at 100%; set `sharpen` amount/radius on representative
  edges; use `sharpMask` to protect smooth/noisy regions; review at delivery
  size and choose `--sharp 0..3` for the destination. Leave intentional blur
  and smooth textures alone.
- **Pitfalls:** Judging only at high zoom; sharpening noise, skin, and
  background as strongly as the subject; accepting halos as evidence of
  sharpness.

### A9. Empirical aesthetics: test, don't assume

**Entries:** E-209 (test judgments), E-210 (eye tracking), E-212
(natural-scene preference), E-213 (fractal-like repetition), E-214 (AVA),
E-215 (AADB), E-216 (cultural validation).

- **Core honesty rules from the research literature:**
  - Beauty, liking, clarity, and interest are **different measures**, not
    interchangeable. Keep the distribution of responses, not just the mean —
    in AVA (~255k contest photos, votes 1–10, ~200 votes/image) roughly half
    the photos have vote standard deviation above ~1.4 points; similar means
    can hide very different agreement.
  - AADB (10,000 curated Flickr photos, 5 raters each, 11 attributes, overall
    score 1–5): within-rater comparisons avoid some cross-person scale-use
    differences and improved ranking in the cited experiments, and adding
    attribute/content info improved it further. Attribute labels ("good
    lighting", "interesting content") are annotations, **not a causal recipe**
    — changing one correlated attribute does not raise everyone's rating.
  - Eye tracking shows where viewers **look**, not what they **enjoy**; longer
    dwell can mean difficulty or interest. Use it to audit attention
    (is the subject found? does a distraction steal the first fixation?), not
    to infer liking.
  - Natural-scene studies: naturalness and preference are different judgments;
    recognizable scene features explained more preference variance than
    low-level features in the cited study. Do not assume all natural scenes
    beat built ones, or that preference proves restoration/health benefits.
  - Fractal-like repetition: preferred statistical patterns in some studies
    cluster around dimension ~1.3–1.4 — a reported experimental peak, **not** a
    camera or editing setting, and exact recursive designs showed different
    patterns than approximate natural repetition.
  - Cultural validation: people share broad visual tendencies while attending
    to context and interpreting color differently (one study found different
    average object-vs-background viewing in its American and Chinese samples).
    Test with the **intended audience**; report within-group variation; do not
    turn a group average into a stereotype.
- **Practical A/B method when stakes are high:** change **one** variable
  (crop, exposure, or color — never all at once); export comparable versions at
  the same size; vary presentation order; collect individual ratings or
  pairwise choices before discussion; record the spread and comments, not just
  the winner. An agent's own render/inspect loop is exactly this with n=1 —
  say so when asked to justify taste decisions.

### A10. Quick Pass-8 checklist (one line per criterion)

```
[ ] One focal point; nothing brighter/stronger competes
[ ] Lighting direction/quality honored; modeling intact; casts intentional
[ ] Crop serves subject + spacing + visual weight; grid myths ignored
[ ] Figure-ground separation at subject boundary; no bright mergers
[ ] Palette harmony vs accent is a deliberate choice; lightness checked
[ ] Tonal range matches intent; no accidental clipping; subject key set
[ ] Story/emotion/gaze readable and preserved; best frame selected
[ ] Detail crisp without halos at delivery size; smooth areas protected
[ ] Whole image reads at fit view; deliberate complexity kept
[ ] Audience/test evidence claims are honest (or absent)
```

---

## Part B — Ethics, consent, likeness, and disclosure

### B1. Consent, likeness, and retouch approval (E-082)

Treat as **three separate decisions**: (1) which appearance changes are
acceptable and who approves them, (2) permission to publish, (3) any required
disclosure label.

- Identify subject, client, intended audience, and publication context
  *before* retouching.
- Record what must be preserved and which changes — if any — are permitted to
  identity, body shape, age, or skin tone. Photograph has **no Liquify or
  reshaping**, but skin/texture/clarity masks and healing still change
  appearance; get the same approval for those.
- Confirm whether external processing or AI tools may be used on unreleased
  files (this skill's engine is local and non-destructive — say so, but do not
  assume that makes AI/local edits pre-approved).
- Show material changes in a proof; get the agreed approval before release.
- Keep a record of what changed.
- **Mistakes to avoid:** treating a publication release as blanket approval
  for reshaping; uploading an unreleased image to any external service without
  checking permissions; keeping no record of material changes.

### B2. Market-specific retouch disclosure (E-083)

- Check each publication market's rule; triggers differ. Examples recorded in
  the database (confirm current rules for the specific campaign):
  - **Norway (advertising):** regulator-specified standardized label for
    covered changes to body shape, size, or skin (including removal of a
    single pimple); label covers approximately 7% of image area, normally in
    the upper-left corner, subject to placement exceptions.
  - **France (commercial model photographs):** if software made the silhouette
    thinner or thicker, the wording « Photographie retouchée » is required.
- Record skin/face/body/silhouette changes per published variant; verify label
  placement and visibility on the final output (a platform crop can conceal a
  label); have the advertiser approve the labeled asset.
- **Mistakes:** using a generic caption instead of the required label;
  assuming consent or a small edit exempts disclosure; letting a crop hide the
  label.
- Scope note: these examples govern ads/commercial model images, not private
  portraits, journalism, or other jurisdictions.

### B3. Truthful cosmetic claims and before/after sets (E-084)

- Do not use retouching, filters, or unequal production conditions to make a
  product appear to work better than the evidence supports — an edit to the
  advertised feature changes the claim even when the copy stays the same.
- Keep before/after comparable in framing, expression, and production
  conditions; retain originals (Photograph always keeps the original
  untouched; a `.vignette.json` recipe is your edit log).
- Avoid edits that improve the feature used as proof, especially edits made
  only to the after image (softening wrinkles in an eye-cream result;
  lengthening lashes for a mascara effect). A disclaimer does not cure a
  misleading visual claim; revise the asset.

### B4. Documentary portrait editing limits (E-085)

- When a portrait is a documentary record (news, documentary, contest
  submissions): read the applicable editorial/contest rules **before**
  editing; retain the original capture.
- Limit adjustments to permitted tonal/color corrections that do not obscure,
  remove, or materially change content. Avoid cosmetic healing, Liquify-style
  changes, and generative replacement unless the rules specifically permit
  them.
- Review the original against the export; disclose posing directions or other
  context when required.
- **Mistakes:** treating skin blemishes as equivalent to sensor dust (they
  are content); assuming an AI reconstruction is acceptable because it looks
  realistic; assuming disclosure makes a prohibited manipulation acceptable.

### B5. Naturalness review for AI/assisted edits and composites (E-161)

Applies equally to Photograph's automatic masks, denoise, and sky/subject
processing:

- Inspect changes both at **100%** (mask edges, skin/fabric texture, repeated
  patterns, text, anatomy) and at **intended viewing size** (perspective,
  light direction, contact shadows, reflections).
- Keep a reference version and toggle the change off/on (`render` before/
  after, `--pair`, `--split`; mask `--mask-overlay`).
- Reduce strength, refine the mask (`edgeShift`, `edgeFeather`, `--refine`),
  or revert — then inspect a sample export at delivery size.
- Visual plausibility is not evidence of fidelity.

### B6. Authenticity and material-edit disclosure (E-162)

- Decide what edits are permitted for the image's intended use **before**
  editing; check the assignment/contest/publisher's current rules.
- Preserve the camera original; keep documentary corrections separate from
  creative versions (Photograph's sidecar + untouched original does this
  naturally — keep both files together).
- If a policy bars an edit, do not make it for that deliverable; **disclosure
  does not make a prohibited edit acceptable.**
- Where material changes are allowed, describe them plainly ("Sky replaced",
  "Canvas extended with generative AI", "Background blurred") rather than
  "enhanced"; provide the original or edit record when required. Using strong
  tonal adjustments to remove relevant information counts as a material change.

### B7. Content Credentials and post-export verification (E-163)

- Photograph's export writes a fresh EXIF APP1 with camera fields and strips
  GPS; it does **not** sign C2PA Content Credentials. If provenance matters,
  use a tool that attaches signed credentials and verify the **delivered**
  copy in the actual distribution channel — credentials can be removed in
  distribution.
- A valid signature proves the provenance chain, not that the depicted scene
  happened; missing credentials do not prove AI use. Keep conventional source
  records and a human-readable caption for material edits alongside any
  credential.

### B8. Decision table — which rules apply

| Use | Governing rules | Photograph posture |
| --- | --- | --- |
| Personal / fine-art / portfolio | Your own standards; disclose composites if audience assumes camera reality | Free rein; keep original + sidecar |
| Client portrait / beauty / campaign | E-082 consent + approval; E-083 market disclosure (NO/FR examples); E-084 claim truthfulness | Agree appearance changes in writing; record changes; label per market |
| Documentary / news / contest | E-085 editorial limits; E-162 authenticity; outlet rules | Tonal/color corrections only; no cosmetic healing or generative changes; keep originals |
| Cosmetic / product advertising | E-084 before/after comparability; substantiation | No edits to the advertised feature; keep originals and edit log |
| Any AI/composite work | E-161 naturalness review; E-162 disclosure; E-163 provenance | Inspect at 100% + delivery size; describe material changes plainly |

---

## Part C — Photograph Capability Boundary Matrix

Be explicit with the user when a request crosses a boundary. Do not simulate,
promise, or half-implement external-only capabilities.

### Native (do it in Photograph)

| Capability | How |
| --- | --- |
| Global exposure/contrast/highlights/shadows/whites/blacks, parametric + point curves | Light sliders, `pc*`, `curve` |
| White balance (temp/tint), HSL 8-band mixer, three-way grade, saturation/vibrance | Color sliders, `hsl`, `grade` |
| 28 built-in Looks + mood + strength, mono families | `look`, `lookAmt`, `lookMood` |
| Local edits: 16 MaskAdj fields per group, 10 mask slots, boolean add/sub/int, group invert | `masks` (see engine reference) |
| Auto masks: sky, subject, skin, background, click-object | `auto-mask` CLI / detectors |
| Edge refinement: shift ±50, feather 0–100, guided refine | `--refine`, `edgeShift`, `edgeFeather` |
| Heal (tone-matched) and clone spots, up to 48 | `spots` |
| Noise reduction (luma/chroma), sharpening with radius/detail/mask | `nr`, `nrColor`, `sharpen*` |
| Lens distortion, lens vignette, CA, purple/green defringe | `lensDist`, `lensVig`, `ca`, `defringeP/G` |
| Crop/aspect (incl. 1:1, 4:5, 9:16), straighten ±45°, keystone ±100, rotate/flip | `geo` |
| Tilt-shift band, motion blur | `tilt*`, `motion*` |
| Post-crop vignette (shape/midpoint/round/feather) | `vignette*` |
| Film grain (size/rough), halation, bloom, diffusion, glow | `grain*`, `halation`, `bloom`, `diffuse`, `glow` |
| Light leaks (6 types, rotation, 3 modes), dust, scratches | `leak*`, `dust`, `scratches`, `fxSeed` |
| Film/instant/ticket/scrap/gallery frames, date stamp, 4 text layers | `frame`, `text` |
| Export JPG/PNG/WebP with quality and size control, output sharpening | `export` CLI |
| Post (1080×1350) / story (1080×1920) crops with cover fill | `--target post\|story` |
| Before/after pair or split exports | `--layout pair\|split` |
| Non-destructive persistence, ratings/flags/labels | `.vignette.json` sidecars |

### Partial (possible in Photograph, with a stated workaround)

| Requested | Photograph approach | Limit |
| --- | --- | --- |
| Skin/beauty retouch | Skin mask + `texture`/`clarity`/`noise` locally, spots for blemishes, `sharpDetail`/`sharpMask` to protect | No Liquify, no frequency separation, no body reshaping — anything identity-changing is out |
| Sky replacement | Sky mask + tone/color (`exposure`, `dehaze`, `temp`, `hsl` blue band) to re-grade the existing sky | Cannot insert a different sky image — external composite needed |
| Object removal | Up to 48 tone-matched heal/clone spots on simple backgrounds | No generative fill; complex or textured backgrounds need external tools |
| Background replacement | Subject/background masks for blur and tone separation only | No compositing of a new background |
| "HDR look" | RAW gl16 scene-linear headroom (`uHi = 64`) + highlight recovery + local tone mapping | Single-frame only; no bracket merge |
| Extended depth of field (fake) | `tilt` focus band, background `blur` mask, `sharpMask` protection | No focus stacking of real frames |
| Wider view / panorama | Crop/rotate/perspective only | No stitching; frames cannot be synthesized |
| Print prep | Screen-side soft proof (matte paper simulation) in the app; export sRGB at target size, `--sharp 3` for print | No ICC/CMYK soft-proof or press separations in this skill's CLI |
| Series color sync | `match-vibe` + selective recipe copy per lighting group | Per-frame visual verification still required |
| Metadata control | Fresh EXIF with camera fields, GPS stripped, artist/copyright; `--no-exif` | No C2PA signing, no full metadata editor |
| Upscaling / "more resolution" | Render at full source resolution (`fullOutSize`), no interpolation beyond that | No AI super-resolution |

### External-only (say so; agree on tool and handoff)

- HDR bracket merge / tone mapping of merged brackets
- Focus stacking (real multi-frame)
- Panorama stitching
- Liquify / mesh warp / body reshaping / face sculpting
- Frequency-separation beauty retouch
- Generative fill / expand / sky insertion / object synthesis
- AI upscaling / super-resolution
- ICC/CMYK print soft-proof and press separation
- Video / replay timeline editing (the app records an edit replay, but that is
  a playback artifact, not a video editor)

When a request is external-only: state the boundary, what Photograph *can* do
adjacent to it, and ask whether to proceed with the partial approach, hand off
to an external tool, or stop.

---

## Part D — Research gaps: what the Knowledge Base does NOT establish

All 27 recorded gaps across the eight topics, condensed. Cite these whenever a
claim drifts toward universal truth.

### T-001 Exposure, contrast, and tone (4 gaps)

- Clarity/Texture/Dehaze/local-contrast **strengths are not equivalent across
  editors**; numeric settings are not interchangeable between Photograph and
  other software.
- Highlight/shadow recovery limits were **not quantified** per camera model,
  ISO, or RAW converter — judge available detail visually rather than promising
  stops.
- Output tone mapping covers standard displays and print; **HDR delivery
  formats are not covered**.
- High-key/low-key entries cover tonal editing, not studio lighting setups or
  fixed lighting ratios.

### T-002 Colour correction and grading (3 gaps)

- No universal slider values for creative grading, skin correction, or
  mixed-light adjustments — everything is image-dependent.
- Display P3 support and profile retention were **not verified** per
  browser/platform/print lab.
- No chart profile was verified to keep measured accuracy across arbitrary LED
  spectra or mixed illuminants.

### T-003 Portrait, skin, and beauty retouching (3 gaps)

- Disclosure coverage is limited to **Norway, France, and UK advertising
  guidance** — not a worldwide legal survey, and not a review of every
  platform's AI-label policy.
- France's scope was checked against ARPP's explanation of the decree; the
  decree page itself could not be opened directly.
- No controlled comparison ranks manual vs AI-assisted retouching, and no
  universal threshold for a "natural-looking" result exists.

### T-004 Cleanup, masking, selections, compositing (3 gaps)

- No independent benchmarks for generative models, scene-selection accuracy,
  or repair quality — vendor docs describe controls, not comparative
  performance.
- No universal numeric presets for mask feather, shadow blur, focus step
  size, or window exposure; they depend on scene and output.
- Listing-service disclosure rules, marketplace rules, and client
  restrictions on composites/generated pixels were not reviewed.

### T-005 Sharpening, noise, detail, output (3 gaps)

- Exact social-placement pixel limits, upload recompression behavior, and
  metadata retention were not confirmed from readable platform docs — verify
  current requirements and inspect a test upload.
- Covers ordinary SDR screen delivery and color-managed photo printing; **HDR
  platform delivery and press-specific CMYK separations were not evaluated**.
- No cross-application benchmarks rank denoise models, enlargement algorithms,
  or codec quality settings — compare matched exports for the actual image and
  destination.

### T-006 Film, darkroom, B&W, creative looks, AI editing (3 gaps)

- Ilford's public pages could not be read directly; split-grade printing rests
  on practitioner sources; chemical toning uses ADOX's formulation-specific
  guidance (not transferable times/dilutions).
- No independent benchmark for AI selection accuracy, denoise fidelity,
  relighting realism, or culling speed — entries describe workflows and review
  checks, not performance rankings.
- Content Credentials retention was not tested per publishing platform;
  verify the delivered copy in the actual channel.

### T-007 Professional workflows by photography type (4 gaps)

- No representative cross-genre dataset for active minutes per delivered
  image; published examples cover event/wedding/headshot editing only.
- Marketplace rules illustrated with Amazon and Google Merchant Center;
  category/country/seller-account exceptions not exhaustively verified.
- Local listing-service rules on virtual twilight and property alterations
  were not verified market by market.
- Astrophotography coverage focuses on calibrated deep-sky stacking — not
  planetary lucky imaging or separate sky/foreground stacking for untracked
  nightscapes.

### T-008 What makes a photograph beautiful (4 gaps)

- The original 2012 AVA paper was not accessible; AVA details rely on opened
  follow-up papers, not unverified original numbers.
- The original rule-of-thirds and selfie studies were not accessible from
  their publisher; limitations rely on the opened cropping paper's account.
- The color-emotion and processing-fluency papers were accessible only through
  indexed abstracts; claims are limited to what those abstracts establish.
- **No universal best crop, gaze path, tonal range, or editing preset was
  established.** The cited studies use different tasks, stimuli, and
  populations, and do not combine into a single beauty score.

### Standing honesty rules

1. Never present a slider value, preset, or "rule" as universally optimal.
2. Never quantify recovery/sharpness in stops or percentages without visual
   verification on the actual file.
3. Verify platform (social/print) requirements and disclosure rules at
   delivery time; they change.
4. Attribute taste decisions to inspection and (when relevant) audience tests,
   not to a beauty formula.
5. When the database records a gap on the point you are making, say so in the
   summary.
