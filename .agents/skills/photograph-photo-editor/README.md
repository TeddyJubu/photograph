# photograph-photo-editor

An installable agent skill for editing photographs with the
[Photograph](https://github.com/TeddyJubu/photograph) engine — a local, non-destructive macOS photo
editor — through a disciplined, visually inspected iterative loop.

The skill turns any coding or assistant agent into a careful photo editor:

- **Non-destructive.** Every edit is a recipe (JSON) applied to an untouched
  original; portable `.vignette.json` sidecars carry the edits.
- **Iterative and visual.** One editing domain per iteration, rendered and
  *looked at* before advancing, with explicit pass gates and rollbacks.
- **Grounded.** A 217-entry photo-editing knowledge base (exposure, color,
  retouching, masking, output, film/looks, workflows, aesthetics, ethics) is
  queryable from the terminal, and the skill documents its own research gaps.
- **Honest about limits.** A capability boundary matrix separates what
  Photograph can do, what it can approximate, and what needs external tools
  (HDR merge, focus stacking, panorama stitching, Liquify, Generative Fill,
  CMYK soft-proof).

## How the 10-pass iterative loop works

Every pass runs the same closed loop — **Inspect → Hypothesize a bounded delta
→ Apply to recipe JSON → Render via the CLI → Visually inspect the preview (.jpg) +
telemetry → Pass Gate** (retry up to 2–3× or roll back if degraded). Only one
major editing domain changes per iteration.

| Pass | Domain | Key questions |
| --- | --- | --- |
| 0 | Triage, Intent, Ethics | What is this photo for? What must not change? Consent/disclosure? |
| 1 | Geometry, Framing, Optics | Straight, well-cropped, no lens errors? |
| 2 | Foundation Lighting & Tone | Exposure, highlight/shadow recovery, contrast, tonal key |
| 3 | White Balance & Color Correction | Neutrals believable? Skin plausible? Casts kept or killed? |
| 4 | Masking, Local Light, Focus Separation | Sky/subject/background/skin local edits; clean mask edges |
| 5 | Cleanup & Subject Retouching | Spots healed, distractions gone, identity/documentary preserved |
| 6 | Color Grading, HSL, Looks | Deliberate palette and mood; no double-pushing look sliders |
| 7 | Detail, Noise, Sharpness, Finishing | Crisp without halos; grain/vignette/effects at delivery size |
| 8 | Holistic QA, Before/After, Series Sync | Does the whole picture work? Series consistent? |
| 9 | Sidecar Save & Output Delivery | Recipe validated/saved; export matches destination specs |

Multi-photo batches work per lighting group: edit one **anchor frame**, then
`match-vibe` the rest and verify each frame individually.

Full workflow rules, guardrails, and the CLI contract live in
[`SKILL.md`](./SKILL.md). Deep references:

- [Engine reference](./references/photograph-engine.md) — pipeline order,
  Recipe v2 schema, all sliders, all 28 Looks + family/mood deltas, masks and
  boolean groups, spots, geometry, frames, export.
- [Pass playbook](./references/pass-playbook.md) — index + shared guide;
  per-pass files under [references/passes/](./references/passes/) (load only the
  current pass) with diagnosis tables and parameter recipes.
- [Genre workflows](./references/genre-workflows.md) — index; per-genre files
  under [references/genres/](./references/genres/) for portrait, landscape,
  street, night, product, food, real estate, wedding, wildlife, film looks.
- [Aesthetics and ethics](./references/aesthetics-and-ethics.md) — what makes
  a photograph beautiful (32 entries), consent/disclosure rules, capability
  boundary matrix, research gaps.
- [Database index](./references/database-index.md) — generated 217-entry map
  (`python3 scripts/build_database_index.py` regenerates it from the SQLite KB).

## Installation

```sh
./scripts/install.sh                      # default target: antigravity (~/.gemini/config/skills/)
```

Targets and options (exact contract):

```sh
./scripts/install.sh [--target antigravity|workspace|claude|codex|agents|all|<dir>] \
                     [--symlink|--copy] \
                     [--photograph-dir <path>] \
                     [--dry-run] \
                     [--force] \
                     [--uninstall]
```

- `--target` — where to install: Antigravity, this workspace's
  `.agents/skills/`, Claude, Codex, every agent target at once (`all`), or any
  directory you name.
- `--symlink|--copy` — link the skill into the target (stays in sync with this
  repo) or copy the files.
- `--photograph-dir` — point at the Photograph engine checkout when it is not
  discoverable from the install location.
- `--dry-run` — show what would happen without touching anything.
- `--force` — allow replacing an existing non-symlink directory/file at the
  target (without it, install refuses to delete a real directory).
- `--uninstall` — remove a previous install.

## Photograph CLI examples

```sh
# 1. Inspect telemetry (dimensions, histogram, neutral balance, scene guess; --masks adds coverages)
node scripts/photograph_cli.mjs inspect DSC_0042.CR3

# 2. Render a preview of the current recipe, with clipping overlay (.jpg is ~5x faster / ~6x smaller)
node scripts/photograph_cli.mjs render DSC_0042.CR3 --recipe recipe.json \
  --out preview.jpg --clip

# 3. Pass 4: add a sky mask, refined edges, and check it
node scripts/photograph_cli.mjs auto-mask DSC_0042.CR3 --recipe recipe.json \
  --kind sky --refine --name Sky --out-recipe recipe.json --overlay-out sky.png
node scripts/photograph_cli.mjs render DSC_0042.CR3 --recipe recipe.json \
  --out preview.jpg --mask-overlay 0:ruby

# 4. Pass 8: before/after comparison
node scripts/photograph_cli.mjs render DSC_0042.CR3 --recipe recipe.json \
  --out ba.jpg --pair

# 5. Batch: match a frame to the group anchor's grade
node scripts/photograph_cli.mjs match-vibe anchor.jpg DSC_0043.CR3 \
  --recipe recipe-0043.json --out-recipe recipe-0043.json

# 6. Validate, save the portable sidecar, export for Instagram
node scripts/photograph_cli.mjs validate recipe.json
node scripts/photograph_cli.mjs save-sidecar DSC_0042.CR3 --recipe recipe.json --force
node scripts/photograph_cli.mjs export DSC_0042.CR3 --recipe recipe.json \
  --out DSC_0042-post.jpg --fmt jpg --q 92 --sharp 2 --target post

# Session: browser commands auto-reuse a persistent daemon (first call starts it)
node scripts/photograph_cli.mjs session status   # start | stop; --no-session disables
```

All commands accept `--photograph-dir <dir>` when the Photograph repo is not
discoverable. WebP export/render requires a browser canvas encoder; WebKit cannot
encode WebP, so the CLI fails clearly instead of writing PNG bytes with a `.webp`
extension — use JPEG or PNG. Full flag contract is in [`SKILL.md`](./SKILL.md).

## Knowledge Base CLI examples

```sh
python3 scripts/query_kb.py entry E-186 E-217     # read specific entries
python3 scripts/query_kb.py search "figure ground separation"
python3 scripts/query_kb.py pass 4                # the Pass 4 reading list
python3 scripts/query_kb.py mistakes --pass 6     # recorded mistakes for a pass
python3 scripts/query_kb.py topics                # list topics
python3 scripts/query_kb.py gaps                   # research gaps, all topics
python3 scripts/query_kb.py stats --json           # database statistics
```

## Directory layout

```
photograph-photo-editor/
├── SKILL.md                          # workflow, guardrails, CLI contract
├── README.md
├── references/
│   ├── photograph-engine.md          # engine ground truth
│   ├── pass-playbook.md              # pass index + shared guide
│   ├── passes/00-shared.md           # CLI, telemetry glossary, pipeline, key map
│   ├── passes/pass-0.md … pass-9.md  # one file per pass (load only current)
│   ├── genre-workflows.md            # genre index
│   ├── genres/01-…md … 10-…md        # one file per genre (load only relevant)
│   ├── aesthetics-and-ethics.md      # T-008, ethics, capability matrix, gaps
│   └── database-index.md             # generated knowledge base map
├── scripts/
│   ├── photograph_cli.mjs            # CLI entry: commands + handlers
│   ├── lib/common.mjs                # constants, paths, cache, bundle builder
│   ├── lib/browser.mjs               # loopback server, session daemon, runner
│   ├── lib/sidecar.mjs               # sanitize-diff validation + sidecar save
│   ├── harness-entry.ts              # Vite-bundled browser engine bridge
│   ├── query_kb.py                   # knowledge base queries
│   ├── build_database_index.py       # regenerates database-index.md
│   └── install.sh                    # installer for agent targets
└── resources/
    └── photo-editing-database.sqlite # 217-entry photo-editing KB
```

## Source database provenance

`resources/photo-editing-database.sqlite` — a curated photo-editing knowledge
base with explicit source attribution per entry.

| Table | Count |
| --- | --- |
| Topics | 8 |
| Entries | 217 |
| Steps (numbered procedures) | 1,000 |
| Mistakes (recorded pitfalls) | 589 |
| Software references | 344 |
| Sources | 245 |
| Entry–source links | 593 |

- **Entries by kind:** 101 method, 94 workflow, 22 principle.
- **Entries by evidence class:** 148 official documentation, 57 expert
  opinion, 12 research.
- **Sources by type:** 165 official documentation, 53 professional article,
  14 reference, 12 research paper, 1 other; years 2004–2026.
- **Topics:** T-001 Exposure/contrast/tone (28 entries), T-002 Colour
  correction and grading (30), T-003 Portrait/skin/beauty retouching (28),
  T-004 Cleanup/masking/selections/compositing (30), T-005 Sharpening/noise/
  detail/output (30), T-006 Film/darkroom/B&W/creative looks/AI editing (28),
  T-007 Professional workflows by photography type (28), T-008 What makes a
  photograph beautiful (32). Entry counts sum above 217 because entries can
  belong to multiple topics.
- **Known gaps:** 27 research gaps are recorded in the `topics` table and
  summarized in
  [aesthetics-and-ethics.md](./references/aesthetics-and-ethics.md). No
  universal slider values, beauty rules, or cross-editor setting equivalents
  are claimed.

Engine facts in `references/photograph-engine.md` are derived from the
Photograph engine source (`src/engine/` and `src/storage/sidecar.ts`,
`src-tauri/src/library.rs`) in this repository.
