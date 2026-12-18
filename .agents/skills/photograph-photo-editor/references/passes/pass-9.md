# Pass 9 — Non-Destructive Sidecar Save & Output Delivery

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Persist the recipe **non-destructively** and deliver files that match destination specs. Originals are never modified; the portable sidecar `<photo>.vignette.json` (`app: "Photograph"`, `v: 2`, ≤24 MB, masks stored as base64 768×768 rasters) preserves edits next to a supported regular non-symlink photo. Exports are rendered from the recipe at final size with destination format/quality/output sharpening/metadata rules. This is last because export sharpening, sizing, sidecar saving, and delivery verification must reflect the final approved edit (E-027, E-115, E-121, E-184).

### Pre-Edit Inspection Checklist

1. **Validate the recipe and inspect final state:**
   ```bash
   node scripts/photograph_cli.mjs validate recipe.json
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   ```
   Confirm no sanitizer changes surprise you (crop bounds, curve points 2–12, masks ≤ 10 slots, spots ≤ 48, look ID valid, ranges in bounds).
2. **Confirm destination specs from Pass 0:**
   - Web/social: sRGB JPEG, pixel dimensions/long edge, quality/file-size budget, placement crop (`--target post` = 1080×1350; `--target story` = 1080×1920), output sharpening level (`--sharp 0..3`), metadata/privacy (`--no-exif`; GPS stripped by default), frame/text on or off (`--no-frame`).
   - Print: final pixel dimensions for effective PPI (E-122), lossless PNG if no lab profile needed, print sharpening, lab/publisher colour-space requirement (Photograph exports sRGB only — external conversion for Adobe RGB/Display P3/CMYK/ICC — E-048/E-049/E-123/E-124).
   - Client/archive: original + recipe JSON + sidecar; 3-2-1 backup (E-126); metadata/privacy (E-125); C2PA external (E-163).
   - Product/e-commerce: channel-specific dimensions/background/framing rules; SKU/variant/view naming; current marketplace rules (E-175).
   - Editorial/sports: IPTC captions external; `--artist`/`--copyright` supported; no content edits; outlet specs (E-181).
3. **Check sidecar ownership:** target photo must be a supported regular non-symlink file; never overwrite an unrecognized sidecar; legacy suffixes (`.photograph.json`, `.brightloom.json`, `.lumens.json`, `.safelight.json`) are read-only fallbacks; `--force` only to overwrite a Photograph-owned sidecar with user approval.
4. **Original integrity:** record original file hash/mtime before saving sidecar/exporting; verify unchanged afterward.

### Step-by-Step Photograph Controls & Starting Ranges

1. **Validate:**
   ```bash
   node scripts/photograph_cli.mjs validate recipe.json
   ```
   Fix any reported issues in the recipe and re-render (never hand-edit around validation silently).
2. **Save sidecar (when non-destructive edits should persist):**
   ```bash
   node scripts/photograph_cli.mjs save-sidecar <photo> --recipe recipe.json
   ```
   - Writes `<photo>.vignette.json` (app `Photograph`, v2, ≤24 MB; rasters base64 768×768).
   - Re-validate the saved sidecar by loading it (`validate` / inspect with recipe) and confirming edits reappear.
   - Use `--force` only for an existing Photograph-owned sidecar the user agreed to replace.
3. **Export delivery files:**
   ```bash
   node scripts/photograph_cli.mjs export <photo> --recipe recipe.json --out <file> \
     --fmt jpg --q 92 --long <px> --sharp 1 [--target post|story] [--layout pair|split] [--no-exif] [--no-frame]
   ```
   - **Screen/web/social (E-121):** `--fmt jpg --q 85..95` (default 92), `--long` per placement (e.g., 2048–4096 portfolio, 1080–1600 social), `--target post` (1080×1350) or `--target story` (1080×1920) for vertical placements, `--sharp 1` (Standard screen) typically; verify actual uploaded appearance because platforms recompress (E-121). Keep separate presets per aspect/placement; don't use screen presets for print/archive.
   - **Print (E-115, E-122–E-124):** export from the full-resolution master; compute effective PPI = final crop pixels ÷ print inches (e.g., 300 PPI × 8×10 in = 2400×3000 px; lab spec wins if different); use lossless PNG if accepted; `--sharp` conservatively (print sharpening medium-dependent); ICC/soft-proof/paper proofing external-only. Don't sharpen then resize; don't apply two output sharpening passes (E-115).
   - **JPEG delivery (E-127):** always export from master/recipe; choose lowest quality meeting visual needs at delivery size; inspect gradients/saturated edges/textures; never repeatedly resave a JPEG.
   - **Lossless PNG / WebP:** PNG for lossless 8-bit delivery. `--fmt webp` works only when the active browser engine can encode WebP; WebKit cannot, and the CLI now fails clearly instead of writing PNG bytes with a `.webp` extension — use JPEG/PNG, or run with a WebP-capable browser/engine. TIFF/PSD/AVIF/HEIF export are external-only (E-128/129/131).
   - **Frames/text:** `frame` and `text` in recipe are rendered unless `--no-frame`; verify frame style/size/color/aspect/date and text at delivery size.
   - **Pair/split sheets:** `--layout pair|split` for before/after proof sheets; verify labels and that both sides match the intended versions.
   - **Metadata/privacy (E-125):** exports rebuild EXIF from camera fields only and strip GPS by default; `--no-exif` strips EXIF entirely; `--artist`/`--copyright` when supported; no IPTC editor — use external tool for captions/credit fields.
   - **Product/e-commerce (E-175):** export by SKU/variant/view/channel; verify dimensions, file size, allowed content, correct variant, listing preview; current rules (the KB cites Amazon's public guide saying product fills at least 85% of the frame and Google Merchant Center's announced 500×500 px minimum from Jan 31, 2027 with ~1500×1500+ recommended — verify current rules for the listing's region/category).
   - **Client proofing/delivery (E-183/E-184):** stable filenames/IDs, numbered revisions, deliver only approved versions, test delivery links/downloads as recipient, no proof watermarks on finals.
4. **Verify every export:**
   - Reopen the exported file (image viewer / script) and check dimensions, format, file size, colour (sRGB profile/tag), sharpening halos at 100%, frame/text legibility, no missing content.
   - Check `inspect`/hash of original: original untouched (mtime/hash unchanged).
   - Verify sidecar content reloads to the same recipe.
   - Archive approved set + export specs; back up original + sidecar + deliverables (E-126: 3 copies, 2 media, 1 offsite; test restore).
5. **Handback report:** state what changed (passes/sliders/masks/spots/Look), final recipe/sidecar paths, exported files and specs, what you visually verified, and any limitations/research gaps (`query_kb.py gaps`).

### Key Database Techniques

- **E-027** — Reversible master: original + editable recipe/sidecar; export separate copies per destination.
- **E-047/E-048/E-049** — Wide-gamut master, delivery colour space, Assign vs Convert: Photograph exports sRGB JPEG/PNG/WebP only; external conversion/embedding for Adobe RGB/Display P3/CMYK.
- **E-050** — Soft-proof to printer/paper profile is partial (matte-paper view preview only); proof copy/edits external.
- **E-115** — Output sharpening at final size/medium; separate versions for screen/matte/glossy; omit on master or if lab sharpens.
- **E-120** — Conventional resizing/resampling: export `--long`/`--target`; one resize from full-size master, not a chain; PPI tag alone doesn't change pixels.
- **E-121** — SDR export for web/social: destination dimensions, sRGB tagged JPEG, quality to budget, inspect actual upload.
- **E-122** — Print sizing from effective PPI (final crop pixels ÷ printed inches; not sheet size, not ink-dot DPI).
- **E-123/E-124** — Single ICC conversion for printing, paper selection/physical proofing: external-only.
- **E-125** — Metadata retention/privacy: keep rights/credit in master; exclude GPS/sensitive fields on public copies; inspect exported file.
- **E-126** — Verified 3-2-1 backup and restore: originals + sidecars/recipes + deliverables; test restore.
- **E-127** — JPEG delivery from master; quality scale differs by app.
- **E-128/E-129/E-130/E-131** — TIFF/PSD/HEIF/AVIF: PNG/JPEG/WebP only; keep originals; external conversions for TIFF/PSD/AVIF; HEIF keep original/export JPEG.
- **E-163** — Content Credentials and post-export verification: external-only; verify distributed copy; readable disclosure.
- **E-166** — Non-destructive catalog/file organization: originals, working files/sidecars, exports separate; stable names.
- **E-175** — Marketplace-specific export and listing QA.
- **E-181** — Sports selects/IPTC captions/deadline transmission: metadata/transmission external; permitted tonal corrections only.
- **E-183/E-184** — Client proofing/versioned revisions; destination-specific final delivery and verification.
- **E-185** — Per-image benchmarks: quote/schedule from actual tier timings.

### Common Mistakes to Guard Against

- "Expecting RAW to recover detail never recorded by the sensor." / "Repeatedly saving an edited JPEG over the previous JPEG." (E-001)
- "Flattening the only master or failing to back up the catalog or sidecars." (E-027)
- "Assigning the destination profile instead of converting." / "Removing the embedded profile." / "Assuming all apps or platforms preserve Display P3." / "Assigning sRGB to wide-gamut pixel values instead of converting." / "Converting correctly but omitting the tag." (E-048)
- "Assigning sRGB to an Adobe RGB document to make a web copy." / "Guessing an unknown source profile with no reference." / "Expecting a narrower destination to preserve every saturated colour exactly." (E-049)
- "Choosing a large gamut but saving the editing master at low precision." / "Confusing the monitor profile with the document profile." / "Converting an already clipped sRGB file to ProPhoto and expecting lost colours to return." (E-047)
- "Using a profile for a different paper." / "Desaturating every gamut warning regardless of visual impact." / "Editing the master to compensate for one paper." / "Treating every gamut warning as a defect." (E-050)
- "Using a 72-PPI tag to try to change browser display size." / "Assuming a preferred export setting prevents a social platform from recompressing the file." (E-121)
- "Using the sheet dimensions when the print has margins." / "Treating ink-dot DPI as required image PPI." (E-122)
- "Leaving driver color correction on when the application manages color." / "Substituting the monitor profile for the printer profile." (E-123)
- "Comparing papers under different lights." / "Reusing the previous paper's profile or driver media setting." (E-124)
- "Assuming a website preserves embedded credits." / "Checking the catalog metadata instead of the exported file." (E-125)
- "Backing up only the Lightroom catalog." / "Keeping every copy on one drive or at one location." / "Never testing restoration." / "Mistaking a catalog backup for a backup of the photos." (E-126)
- "Repeatedly resaving a JPEG to make revisions." / "Treating quality numbers as equivalent across applications." (E-127)
- "Assuming every TIFF compression option is lossless." / "Assuming another editor will reconstruct Photoshop-specific layers." (E-128)
- "Flattening or overwriting the only editable revision." / "Sending a PSD without the linked assets needed to reopen it correctly." (E-129)
- "Renaming the extension rather than converting the file." / "Archiving only the automatically converted transfer copy." (E-130)
- "Comparing the same quality number across codecs instead of comparing the images." / "Providing no fallback for unsupported clients." (E-131)
- "Changing only PPI when the brief specifies pixel dimensions." / "Sharpening for a smaller size before the last reduction." (E-120)
- "Sharpening for delivery and then resizing again." / "Sharpening an export and applying a second output pass in the print workflow." (E-115)
- "Assuming a valid signature proves the scene happened as depicted." / "Assuming missing credentials prove AI use." / "Verifying only the local export and not the distributed copy." (E-163)
- "Assuming the catalog contains referenced RAW files." / "Renaming files outside the catalog without relinking." / "Mixing finals and masters." (E-166)
- "Using the wrong product variant." / "Reusing a promotional alternate as a regulated main image." / "Assuming one platform's size guidance applies everywhere." (E-175)
- "Trusting a roster shortcut without verification." / "Applying cosmetic or content edits to news images." / "Missing reactions while selecting only peak action." (E-181)
- "Renaming frames after proofs are sent." / "Accepting conflicting instructions from multiple reviewers." / "Overwriting a prior proof without tracking the replacement." (E-183)
- "Confusing pixel dimensions with PPI metadata." / "Leaving proof watermarks on finals." / "Sending a gallery link without testing downloads." (E-184)
- "Using a generic caption in place of a required label." / "Assuming consent or a small edit makes disclosure unnecessary." / "Letting a platform crop conceal the label." (E-083)
- "Sending a virtual dusk file as if it were captured at dusk." (E-179)
- "Assuming disclosure overrides a rule." / "Describing a composite only as 'enhanced'." / "Using strong tonal adjustments to remove relevant information without altering objects." (E-162)
- "Using the wrong product variant." (E-175)

### Sub-Iteration & Rollback Protocol

- If `validate` fails or clamps a value, fix the recipe in JSON and re-render/re-validate; never bypass validation.
- If export dimensions/file size/artifacts miss spec, adjust `--long`, `--q`, `--sharp`, or `--target` and re-export from the master/recipe — never resave the JPEG (E-127).
- If `save-sidecar` refuses (existing unrecognized sidecar, symlink, unsupported file), stop and report; use `--force` only for a Photograph-owned sidecar with user approval.
- If the destination requires an unsupported format/profile (TIFF/PSD/AVIF, Adobe RGB/Display P3/CMYK, ICC soft-proof, C2PA), stop at the Photograph export (sRGB PNG/JPEG) and use an external tool, documenting the step.
- If verification finds original modified, wrong recipe, stale export, or wrong variant, discard the export and redo from the checkpoint.

### Exit Gate Criteria

- [ ] `validate` passes on the final recipe.
- [ ] Sidecar saved (if requested) and re-loads to the same recipe; ownership rules respected; original file untouched (hash/mtime verified).
- [ ] Every export reopened and inspected: dimensions, format, size, sRGB colour, output sharpening (no halos), frame/text, pair/split labels, metadata/privacy (GPS stripped or `--no-exif`).
- [ ] Destination specs met (placement dimensions/aspect/quality budget; print PPI/format notes; channel/variant naming).
- [ ] Backups/archive considered (original + sidecar/recipe + exports); proofing/version rules respected.
- [ ] Handback report written: what changed, recipe/sidecar paths, exports, verified checks, limitations/research gaps.

---
