# Pass 0 — Triage, Diagnosis & Aesthetic Intent

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Decide **what the photograph is for, what it should say, what must not change, and whether Photograph can do it** before touching a slider. The edit is non-destructive (recipe JSON over an untouched original), so the highest-leverage work is diagnostic: naming the focal point, the one-sentence intent, the use class (creative / commercial / documentary / editorial), protected elements (identity, documentary content, product/brand colours), and the destination spec. This follows E-027 (reversible, broad-to-local) and E-001 (RAW vs JPEG limits); it also prevents building Pass 1–7 work on a wrong target or an unethical/unsupported request.

### Pre-Edit Inspection Checklist

1. **Run telemetry** (no recipe yet):

   ```bash
   node scripts/photograph_cli.mjs inspect <photo>
   ```

   Record: pixel dimensions + format (RAW vs JPEG/PNG/WebP), `p01/p10/p50/p90/p99`, `fracClip`, `fracLo`/`fracHi`, `mean`, `chroma`, `neutral`/`neutralFrac`/`neutralSky`, `air`/`darkLow`, and the scene guess (`backlit`, `night`, `hazy`).
2. **Look at the image** at fit view and at 100% crops (`render` with an empty/identity recipe if needed). Name what you notice first (E-186), where the light comes from and how hard it is (E-187, E-188), where the gaze goes (E-207), and what story/gesture the frame carries (E-204–E-206).
3. **Diagnose from telemetry + eyes:**

   | Signal | Likely diagnosis | First-pass plan |
   | --- | --- | --- |
   | `p50` < 0.13 and `p90` < 0.5 (`night`) | Low-key or underexposed; noise risk | Pass 2: protect lamps with `highlights`; Pass 7: plan `nr`/`nrColor` |
   | `backlit` true | Subject dark against bright background | Global exposure modest; Pass 4 subject mask + `shadows` |
   | `hazy` true / `darkLow` > 0.24 with `p90−p10` < 0.42 | Veiled/flat frame | Pass 2: `dehaze` 10–25, `blacks` −5..−15, contrast |
   | `fracClip` > 0.02 | Highlight pressure | Pass 2: `highlights` negative; check whether clipped area is specular/lamp or important texture (E-002/E-004) |
   | `neutral` present, `neutralSky` ≤ 0.5 | Useful WB clue | Pass 3: temp/tint starting hint; verify visually |
   | `chroma` low (< 0.075) | Muted palette | Pass 6: modest `vibrance` |
   | `p99 − p01` wide with `fracClip`/`fracLo` high | High contrast / clipped ends | Pass 2: recover highlights/shadows before contrast |
   | `p50` 0.42–0.58, spread moderate | Technically balanced | Focus on intent, crop, local sculpting, restrained grade |
4. **Check capability limits** before promising anything. Photograph has **no** HDR bracket merge (E-021), manual bracket compositing (E-022), focus stacking (E-108), panorama stitching (E-109), Liquify/body reshape (E-076), frequency separation (E-065), Content-Aware/Generative Fill or Expand (E-086–E-089, E-158), sky replacement (E-099), donor compositing (E-098–E-104), flash/ambient or window-pull blending (E-110/111/178/179), multi-pass product compositing (E-112), AI denoise/Super Resolution (E-136/137), camera profiling (E-031/032/052), user 3D LUTs (E-042), ICC soft-proof/print conversion (E-050/123/124), CMYK, C2PA signing (E-163), TIFF/PSD/AVIF export (E-128/129/131), or AI culling (E-160). Say so and agree on an external step or workaround.
5. **Run the ethics check** (if people, products, or editorial/contest use are involved): consent/approval and disclosure rules (E-082–E-085, E-162), cosmetic-claim limits (E-084), market-specific labels (E-083: Norway's regulator specifies ~7% of image area for the standard label; France's commercial model rule requires « Photographie retouchée » when software makes the silhouette thinner or thicker), documentary limits (E-085).
6. **Query the KB** for the subject if needed: `python3 scripts/query_kb.py search "<subject>"`, `pass 0`, `entry E-xxx`, and `gaps`.

### Step-by-Step Photograph Controls & Starting Ranges

Pass 0 writes **no recipe deltas**; it writes a short intent record (a working note or ledger entry, not inside the recipe):

1. **Intent sentence:** "Subject ___; mood ___; destination ___ (print / web / social / story / client proof / archive); single most important fix ___."
2. **Use class & disclosure:** creative / commercial / documentary / editorial; consent status; required labels or captions; protected elements (identity, body shape, documentary content, product/brand colour, brand palette).
3. **Target key:** mid-key (p50 ≈ 0.45–0.55), high-key (light tones dominate, keep whites textured — E-024), low-key (dark tones dominate, protect focal highlight — E-025).
4. **Destination spec:** aspect ratio, pixel dimensions/long edge, format, colour space (Photograph exports sRGB), sharpening, metadata/privacy needs (E-048, E-121, E-122, E-125, E-184).
5. **Pass plan & budgets:** which passes apply; mask slot budget (≤ 10 total including components); spot budget (≤ 48); whether a Look will be used in Pass 6 (keep `look: "none"` until then so Pass 2–5 are judged on a neutral baseline).
6. **Lookup references:** `query_kb.py entry E-027`, `E-001`, `E-002`, `E-058`, `E-186`, `E-204`; `mistakes --pass 0`.

### Key Database Techniques

- **E-001** — Develop RAW when substantial tonal changes are likely; JPEG is already rendered, so keep corrections conservative and inspect gradients/shadows for artifacts. Never overwrite the original.
- **E-002** — Read the histogram and clipping overlays together; check individual RGB channels; touching an edge is not automatically wrong; an editor's clipping preview is not proof the RAW sensor clipped.
- **E-027** — Keep edits reversible and work broad → local: original + editable recipe, global tone, endpoints/contrast, local masks, finishing, separate export.
- **E-028** — Judge on a calibrated/profiled display in stable light; an overly bright display makes files too dark.
- **E-058** — Blemish triage before any retouch: pores, freckles, scars, moles, expression lines may be part of the person; remove only distractions.
- **E-082–E-085, E-162** — Consent, likeness, market disclosure, truthful cosmetic claims, documentary limits, material-edit disclosure. Disclosure never overrides a rule that prohibits the edit.
- **E-164** — Two-pass culling: flag obvious keepers/rejects first, then compare close alternatives; don't retouch during the first pass; don't delete rejects before checking coverage.
- **E-171** — Deadline-first event editing: identify the priority set from the brief/run of show, deliver it first, then batch-edit the rest.
- **E-185** — Benchmark hands-on minutes by edit tier separately from calendar turnaround; published numbers are examples, not norms.
- **E-186** — Give the frame a point of interest; name what made you take the picture and choose one cue (placement, focus, light, colour, scale).
- **E-187/E-188** — Read light hardness from shadow edges and direction from shadow placement; don't confuse softness with brightness or lift every shadow.
- **E-204–E-206** — Choose decisive moments, authentic expression, and legible relationships/context; verify factual captions.
- **E-207** — Direct vs averted gaze is a deliberate choice; don't crop away what explains an averted gaze.
- **E-160** — AI-assisted culling is external-only and needs a human veto; pick expression/timing over technical sharpness.

### Common Mistakes to Guard Against

- "Assuming that touching an edge makes an image incorrectly exposed." (E-002)
- "Treating an editor's clipping preview as proof that the RAW sensor data itself clipped." (E-002)
- "Setting exposure solely by centering the histogram." (E-003)
- "Expecting RAW to recover detail never recorded by the sensor." (E-001)
- "Flattening the only master or failing to back up the catalog or sidecars." (E-027)
- "Editing on an overly bright display and then compensating by making the file too dark." (E-028)
- "Treating a publication release as blanket approval for reshaping." (E-082)
- "Using a generic caption in place of a required label." / "Assuming consent or a small edit makes disclosure unnecessary." / "Letting a platform crop conceal the label." (E-083)
- "Softening wrinkles in an eye-cream result image." / "Digitally lengthening lashes for a mascara effect." / "Assuming a disclaimer cures a misleading visual claim." (E-084)
- "Treating skin blemishes as equivalent to sensor dust." / "Using an AI reconstruction because it looks realistic." / "Assuming disclosure makes a prohibited manipulation acceptable." (E-085)
- "Assuming disclosure overrides a rule." / "Describing a composite only as 'enhanced'." (E-162)
- "Retouching during the first pass." / "Choosing for sharpness alone." / "Deleting rejects before checking coverage." (E-164)
- "Picking technical sharpness over expression or timing." (E-160)
- "Finishing the whole gallery before sending priority images." (E-171)
- "Dividing hands-on time by captures instead of deliveries." / "Quoting active minutes as calendar turnaround." (E-185)
- "Assuming the largest object must be the subject." / "Brightening the subject without checking brighter edges or distractions." (E-186)
- "Confusing light softness with brightness." / "Judging direction by overall brightness rather than by shadow placement." / "Lifting every shadow until the modeling disappears." (E-187/E-188)
- "Equating attention with liking." / "Cropping away the object or space that makes an averted gaze understandable." (E-207)
- "Using burst rate instead of anticipation." / "Choosing the sharpest frame without checking the gesture or relationships." (E-204)
- "Confusing exaggerated expression with authentic emotion." / "Captioning an inferred internal state as fact." (E-205)
- "Assuming an evocative frame explains the event by itself." / "Editing out evidence that changes the meaning." (E-206)
- "Assuming the catalog contains referenced RAW files." / "Mixing finals and masters." (E-166)

### Sub-Iteration & Rollback Protocol

- Pass 0 makes no image changes, so there is nothing to roll back — but **do not start Pass 1** until the intent record exists.
- If the intent is ambiguous, the use class crosses an ethics/disclosure boundary, or the request needs an external-only capability, **stop and ask/agree** (e.g., external HDR merge or cutout, or a different creative deliverable).
- If `inspect` telemetry conflicts with your visual read, trust the eyes for aesthetics and re-run `inspect` after rendering a neutral preview; note the discrepancy (e.g., sky-dominated `neutralSky` making the WB hint unreliable).
- If the user changes destination or use class mid-edit, return to Pass 0 and re-check Pass 8/9 specs.

### Exit Gate Criteria

- [ ] One-sentence intent written: subject, mood, destination, single most important fix.
- [ ] Use class + consent/disclosure obligations recorded; protected elements listed.
- [ ] Capability check done; any external-only step named and agreed.
- [ ] Target key (high/mid/low), aspect/dimensions, and export spec written.
- [ ] Pass plan and budgets set (≤ 10 mask slots, ≤ 48 spots, Look planned for Pass 6).
- [ ] Original path recorded as untouched; recipe/sidecar plan decided.

---
