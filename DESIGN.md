# Photograph Studio

Quiet cool-graphite workspace where the photo is the brightest, largest surface.
One citron accent, no decorative tint over pixels. Dark chrome is the default;
an explicit, accessible light theme stays available.

## Palette by role

Roles are semantic CSS variables in `src/styles/studio.css`; never pick raw
hexes in components.

| Role | Dark (default) | Light | Use |
|---|---|---|---|
| `--paper` | `#101112` | `#f3f4f5` | App page background behind all chrome |
| `--chrome` | `#1a1b1d` | `#fafbfc` | Header, rail, inspector chrome |
| `--glow` | `#191a1c` | `#f9fafb` | Raised reading surface, thumb/input base |
| `--surface` | `#1e1f22` | `#eef0f2` | Panels and sheets |
| `--raised` / `--card` | `#222427` | `#fff` | Cards, popovers |
| `--hover` | `#292b2e` | `#e6e9ec` | Hover fill |
| `--mat` / `--inset` | `#111214` | `#e1e3e5` / `#d8dbdd` | Photo mat and wells — always darker than chrome, never tinted |
| `--line` / `--line-strong` | `#2d2f32` / `#3a3d41` | `#dadddf` / `#bfc4c9` | Hairlines and hovered borders |
| `--ink` | `#f1f2f3` | `#1b1d21` | Primary text/icon |
| `--muted` / `--subtle` | `#a4a8af` / `#969ba3` | `#515860` / `#626a72` | Secondary and tertiary text (both ≥ 4.5:1 on chrome) |
| `--accent` / `--accent-hover` | `#d0f88c` / `#ddffa7` | `#426117` / `#35510e` | Citron: commit actions, focus, current state |
| `--on-accent` | `#1c290d` | `#fff` | Text on accent |
| `--selected` | `#30392a` | `#e2efcf` | Selected tint for chips, rows, tabs |
| `--danger` | `#ff9d90` | `#a83226` | Destructive only |
| `--rating` | `#e8c576` | `#986111` | Stars / ratings |
| Derived `--soft`, `--soft-2`, `--wash` | subtle raised tints | | Hover/pressed fills that should not read as a surface |

## Type & icons

Inter (locally bundled variable) is the only UI face; Playfair/Courier/Caveat
remain solely for typography rendered onto photos.

| Use | Size / weight | Extra |
|---|---|---|
| Brand "Photograph" (`.studio-brand`) | 21 / 650 | `letter-spacing: -.045em`, two-spark mark in accent (30px, 25px compact) |
| Greeting | 21 / 550 | `-.03em` |
| Panel title | 16 / 600 | |
| Body | 13 | |
| Controls (`.ui-btn`, `.ui-chip`, tabs) | 12 / 500 | |
| Labels & metadata | 11 | `--muted`; readouts `font-variant-numeric: tabular-nums` |

Lucide icons: 1.7px stroke at 15px (small controls), 17px (default), 19px
(rail controls).

Spacing: 4 / 8 / 12 / 16 / 20 / 24. Radii: 6 / 8 / 11 / 14
(`--radius-sm/md/lg/xl`). Motion: 140–180ms ease-out feedback only; honor
`prefers-reduced-motion`; no idle animation on the photo; no remote assets.

## Frame (all heights in `--studio-*` vars)

- 64px single header (`.studio-header`) — 80px left inset under native overlay
  drag / traffic lights (`[data-desktop]`).
- 64px left tool rail with 41px controls.
- Uninterrupted mat above a 46px status bar and a 125px collapsible filmstrip
  (94×62 thumbnails).
- 354px inspector; 55px tab strip (`.studio-tabs`); 19px panel insets.
- ≤1150px: rail 54 / panel 315. ≤900px: rail 48 / panel 290. ≤720px: stacked
  layout, header 53, tabs 43, tools collapse to a compact horizontal strip,
  all actions stay reachable; the 80px desktop inset is preserved.
- Minimums that must keep working: 390×844 and 680×520.

## States & components

- **Primary**: filled citron (`.ui-btn--primary`) — *only* commit, export,
  open, send. Text is `--on-accent`.
- **Secondary**: quiet outline on chrome; **ghost square** icon buttons in
  toolbars/rails.
- **Selected**: `--selected` tint + pressed shape (chips, options, list rows).
- **Tabs**: 2px accent underline on `aria-pressed="true"`, muted → ink text.
- **Focus**: 2px `--accent` ring, 2px offset, never removed.
- **Disabled**: reduced opacity + default cursor; never interactive-looking.
- **Previews**: 77×58 thumbnails in 75px rows (looks); 94×62 filmstrip cells.
- `.studio-divider` (1px hairline) and `.studio-badge` (11px muted pill, e.g.
  "Edited") mark header metadata.
- Composer is docked; only the thread scrolls (assistant).

## Rules of the work

- Assistant previews never write history. Apply commits a suggestion;
  Undo restores the previous recipe.
- Local looks are local assets, not provider responses — no fake provenance.
- Never imply local privacy when a model can receive a preview; say what is
  sent (previews, adjustment values, guide excerpts, prompt).
- No decorative color wash over pixels; the mat stays neutral.
- Anti-patterns: accent on non-commit actions · styled scrollbars over the
  photo · uppercase micro-labels with wide tracking for body text · custom
  bezier/bouncy motion · shadows with a hue · decorative overlays/badges on
  the image · remote fonts, scripts or imagery · invented content or counts.
