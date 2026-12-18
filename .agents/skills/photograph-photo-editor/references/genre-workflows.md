# Photograph Genre Workflows

Actionable genre playbooks synthesized from the Photograph Knowledge Base (Topic `T-007` professional workflows, `T-003` portraits/skin, `T-006` film/B&W/creative, `T-008` aesthetics) and Photograph's Recipe v2/CLI. Every genre still runs the 10-pass loop in [pass-playbook.md](./pass-playbook.md); the per-genre files tell you **where to spend effort, which passes to override or trim, which Looks and masks fit, what the target tonal/colour traits are, which mistakes to avoid, and what ethics/disclosure rules apply**.

## Genre files

Load only the genre(s) relevant to the photo:

| # | Genre | File |
| ---: | --- | --- |
| 1 | Portraits & Headshots | [01-portraits-headshots.md](./genres/01-portraits-headshots.md) |
| 2 | Weddings & Events | [02-weddings-events.md](./genres/02-weddings-events.md) |
| 3 | Landscapes, Golden Hour & Blue Hour | [03-landscapes-golden-hour-blue-hour.md](./genres/03-landscapes-golden-hour-blue-hour.md) |
| 4 | Street, Urban & Night / Neon | [04-street-urban-night-neon.md](./genres/04-street-urban-night-neon.md) |
| 5 | Product & E-Commerce | [05-product-e-commerce.md](./genres/05-product-e-commerce.md) |
| 6 | Food Photography | [06-food-photography.md](./genres/06-food-photography.md) |
| 7 | Architecture & Real Estate | [07-architecture-real-estate.md](./genres/07-architecture-real-estate.md) |
| 8 | Wildlife & Sports / Documentary | [08-wildlife-sports-documentary.md](./genres/08-wildlife-sports-documentary.md) |
| 9 | Black-and-White & Film Emulation | [09-black-and-white-film-emulation.md](./genres/09-black-and-white-film-emulation.md) |
| 10 | Astrophotography & Multi-Frame Edge Cases | [10-astrophotography-multi-frame-edge-cases.md](./genres/10-astrophotography-multi-frame-edge-cases.md) |

## How to read the genre overrides

- **Default pass order:** 0 Triage/Intent → 1 Geometry/Framing/Optics → 2 Foundation Tone → 3 WB/Color Correction → 4 Local Masking/Light/Focus → 5 Cleanup/Retouch → 6 Color Grade/HSL/Looks → 7 Detail/Noise/Sharpening/Finishing → 8 Holistic QA/Series Sync → 9 Sidecar/Export.
- **"Emphasis"** = passes that deserve extra iterations or stricter gates for this genre. **"Trim"** = passes that can be light or skipped *only if* the Pass 0 intent and Pass 8/9 gates are still met.
- Numeric starting ranges are starting points, not universal laws (KB gap T-002: universal slider values for creative grading/skin/mixed light are not established; judge on the image).
- Look IDs in backticks are exact Recipe v2 `look` values; check the Look table in [pass-playbook.md](./pass-playbook.md) for built-in `adj`/family/`fx` before adding manual sliders.
- Mask slot budget is always ≤ 10 including boolean components; spots ≤ 48; `MaskAdj` has 16 fields only (no local vibrance/curve/HSL/grade/look).
- External-only capabilities are flagged explicitly — never pretend Photograph merged brackets, stacked focus, stitched a panorama, reshaped a body, replaced a sky, or signed C2PA.

---
