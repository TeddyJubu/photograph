# Photograph Pass Playbook — Index

Operational playbook for editing any photograph with the Photograph engine and CLI. Every pass runs the same closed loop: **inspect → hypothesize one bounded delta → edit recipe JSON → render → look at the rendered image + telemetry → gate**. Never advance on telemetry alone; never stack multiple editing domains into one blind mega-edit.

Load only the pass you are in (plus [00-shared.md](./passes/00-shared.md) for CLI, telemetry glossary, pipeline order and recipe key map):

| Pass | File | Focus |
| ---: | --- | --- |
| 0 | [pass-0.md](./passes/pass-0.md) | Triage, diagnosis & aesthetic intent |
| 1 | [pass-1.md](./passes/pass-1.md) | Geometry, framing & optical cleanup |
| 2 | [pass-2.md](./passes/pass-2.md) | Foundation lighting & tone |
| 3 | [pass-3.md](./passes/pass-3.md) | White balance & color correction |
| 4 | [pass-4.md](./passes/pass-4.md) | Local masking, lighting sculpting & focus separation |
| 5 | [pass-5.md](./passes/pass-5.md) | Cleanup & subject retouching |
| 6 | [pass-6.md](./passes/pass-6.md) | Color grading, HSL & creative looks |
| 7 | [pass-7.md](./passes/pass-7.md) | Detail, noise, sharpness & finishing |
| 8 | [pass-8.md](./passes/pass-8.md) | Holistic aesthetic QA, before/after critique & series sync |
| 9 | [pass-9.md](./passes/pass-9.md) | Non-destructive sidecar save & output delivery |

Shared reference: [00-shared.md](./passes/00-shared.md) — shared CLI commands, telemetry glossary, pipeline order, Recipe v2 quick key map.

Related references: [photograph-engine.md](./photograph-engine.md) (exact engine/schema ground truth), [genre-workflows.md](./genre-workflows.md) (genre overrides), [aesthetics-and-ethics.md](./aesthetics-and-ethics.md) (T-008 aesthetics, ethics, capability boundaries, research gaps).

> Context tip: do not load all 10 pass files at once. Open the current pass file; return to [00-shared.md](./passes/00-shared.md) only when you need the key map, telemetry glossary or pipeline order.

---

## Cross-pass troubleshooting quick table

| Symptom | First suspect | Fix / rollback |
| --- | --- | --- |
| Subject still dark against bright background | Global exposure limited by highlights | Pass 4 subject mask `exposure`/`shadows` (E-005/E-017); don't blow background |
| Sky looks grey or flat after highlight recovery | No remaining highlight data | Roll back `highlights`; accept clip; check RAW vs JPEG (E-004/E-001) |
| Coloured halo around trees/skyline | `dehaze`/`clarity`/sky mask overreach | Lower delta; subtract trees/ridge component; check 100% (E-091/E-172) |
| Plastic skin | `texture`/`clarity`/`noise`/`blur` on skin mask too strong | Roll back skin deltas; keep pores; compare delivery size (E-058/E-077) |
| Repeated texture around retouch | Same donor reused | Move `dx`/`dy` or switch heal↔clone; remove spot (E-060/E-061) |
| Skin orange/green under Look | Grade/HSL/Look stacked | Lower `lookAmt`, reduce grade sat, check orange band/HSL; skin protection is not absolute |
| Banding in sky gradient | HSL blue lum too strong / 8-bit JPEG | Reduce HSL/contrast deltas; use PNG for master; check gl16 pipeline (E-139) |
| Grain too strong at delivery size | Judged only at 100% / Look fx | Lower `grain`/`grainSize` or `lookAmt`; re-render at export long edge (E-147) |
| Sharpening halos / red fringes | `sharpen`/`radius`/`halation` too high | Lower amount/radius, raise `sharpMask`, lower `halation` (E-113/E-155) |
| Series drift | Different lighting/WB/masks per frame | Re-run `match-vibe` from anchor; fix per-frame WB/exposure/crop/mask (E-045) |
| Export wrong dimensions or PPI confusion | `--long` vs `--target` vs PPI tag | Set pixel dimensions explicitly; compute effective PPI externally (E-120/E-122) |
| Sidecar refused | Unrecognized existing sidecar/symlink | Stop and report; never `--force` without approval |
