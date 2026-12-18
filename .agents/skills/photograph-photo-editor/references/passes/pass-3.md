# Pass 3 — White Balance & Color Correction

> Part of the [Pass Playbook](../pass-playbook.md). Shared CLI, telemetry glossary, pipeline order and recipe key map: [00-shared.md](./00-shared.md).

### Goal & Why This Order

Make **neutrals believable and skin plausible** before creative colour. The shader applies `wbGain(temp, tint)` scene-referred before Look matrix and OKLab colour, so WB errors propagate into every later colour decision (E-029, E-189). Global WB handles one dominant illuminant; mixed-light zones and local skin casts are corrected with masks in Pass 4 (E-039, E-040). Keep `look: "none"`, `hsl`/`grade` zero, and `vibrance`/`saturation` 0 so this pass corrects rather than styles (E-037 is Pass 6).

### Pre-Edit Inspection Checklist

1. **Telemetry + render:**
   ```bash
   node scripts/photograph_cli.mjs inspect <photo> --recipe recipe.json
   node scripts/photograph_cli.mjs render <photo> --recipe recipe.json --out p3_before.jpg --long 1280
   ```
   Read `neutral` (linear RGB of near-greys), `neutralFrac`, `neutralSky`, `mean`, `chroma`.
2. **Visual WB read:**
   - Known neutrals: white/grey clothing, walls, clouds, paper, product packaging; do they look neutral or tinted?
   - Skin: plausible warm orange-pink, not green/grey/magenta; check all visible people; don't use blush/glare/deep shadow as reference (E-040).
   - Sky/foliage: blue sky cyan/blue (not purple/green); foliage green (not yellow/cyan).
   - Mixed light: window daylight vs tungsten lamps, neon vs streetlight, shade vs sun; note which zones need local correction in Pass 4.
   - Mood check: is the cast intentional (sunset, candlelight, twilight, tungsten)? Preserve or partially restore it (E-029, E-189, E-191).
3. **Decide strategy:** neutral accuracy (product/portrait/reproduction) vs atmosphere preservation (golden hour, blue hour, night). Note the reference neutral surface used.

### Step-by-Step Photograph Controls & Starting Ranges

1. **Global temperature (blue–yellow) — E-029:** `temp` [-100,100].
   - Telemetry hint (from `autoParams`, treat as clue only): `t = (log2(B) − log2(R)) / 1.2`, `conf = clamp((neutralFrac − 0.035)/0.12, 0.3, 1) × 0.85`, `T = round(clamp(t × 100 × conf, −40, 40))`. Ignore if `|T|` and tint hint are both tiny (< 2.5 combined) or if `neutralSky > 0.5` (sky-dominated neutrals mislead WB).
   - Manual: start ±3..±15 in small steps; look at known neutrals and skin; stop when plausible, not necessarily perfectly neutral.
2. **Global tint (green–magenta) — E-029:** `tint` [-100,100].
   - Telemetry hint: `ti = 2 × (log2(G) − log2(R) − 0.5 × t)`, `Ti = round(clamp(ti × 100 × conf, −25, 25))`.
   - Fix residual green (negative/positive as needed) or magenta; temperature cannot fix a green cast alone.
3. **Atmosphere check (E-189, E-191):** If the scene's warmth/coolness carries the mood (sunset, candlelight, blue hour), restore part of the original cast (roughly 30–50% back) instead of full neutralization. Don't neutralize all cool blue-hour sky or tungsten ambience.
4. **Tone-dependent cast correction (E-038):** Use `curve.r` / `curve.g` / `curve.b` only for casts confined to shadows/mids/highlights after global WB is right. Small anchored moves (e.g. +0.01..+0.03 in the affected input range); keep smooth, toggle with `--pair`/`--split` to compare.
5. **Neutral reference workflow (E-030):** If a grey-card/neutral frame exists, read its `inspect` neutral or compare rendered patch to neutral and transfer the same `temp`/`tint` to frames with identical light. Don't sample specular highlights, tinted walls, or brightened paper.
6. **Local corrections deferred to Pass 4:**
   - Mixed lighting by illumination zone (E-039): set global WB for the key light; plan masks for the second light with `MaskAdj.temp`/`tint` (±5..±25) feathered at overlap.
   - Local skin cast (E-040): plan a skin mask with small `MaskAdj.temp`/`tint`/`hue`/`saturation` (±3..±15); never use a universal skin hue/RGB value.
   - Skin hue validation: visual check against the orange skin line in OKLab (~52° hue; E-053 vectorscope is external-only; `inspect` chroma/mean are supporting clues only).
7. **Keep creative controls off:** `look: "none"`, `lookAmt` irrelevant, `vibrance`/`saturation` 0, `hsl` zero, `grade` zero. Don't stack a Look to "warm it up" — that belongs to Pass 6 after correction.
8. **JPEG caution (E-001):** Keep WB/curve moves conservative on JPEG; large channel curve shifts can amplify banding/artifacts.

### Key Database Techniques

- **E-029** — Temperature (blue–yellow) + Tint (green–magenta) separately; balance the dominant light; restore some warmth/coolness if it belongs to the scene.
- **E-030** — Grey card/known neutral under subject light; copy the balance to same-light frames; reshoot target when light changes.
- **E-031/E-032/E-052** — Camera input profiles and ColorChecker/DCP profiling are external-only; note that a raw input profile is not an export colour space and a neutral sample only sets WB.
- **E-038** — RGB channel curves correct tone-dependent casts with smooth transitions; small moves, anchors, check neutrals/clipping.
- **E-039** — Mixed lighting: global WB for main subject, local masked `temp`/`tint` for second illuminant; feather overlap; don't set a global compromise that leaves the subject wrong.
- **E-040** — Local skin colour: set profile/WB first, compare normally lit skin, mask skin excluding lips/brows, use local tint/colour range; preserve natural variation.
- **E-053** — Vectorscope skin-tone line is a hue reference, not a saturation/brightness target; Photograph has no vectorscope (external check).
- **E-189** — White balance for accuracy vs atmosphere: neutral reference for colour-critical work; preserve/selectively correct mood casts.
- **E-191** — Blue hour: keep the cool ambient sky while balancing warm practicals; don't neutralize all cool colour.
- **E-001** — RAW vs JPEG latitude; conservative corrections on JPEG.

### Common Mistakes to Guard Against

- "Trying to fix a green cast with Temperature alone." (E-029)
- "Neutralising intentional sunset or candlelight colour." (E-029)
- "Sampling a specular highlight, tinted wall or brightened paper." / "Assuming every grey exposure card is suitable for colour measurement." / "Using a target frame lit differently from the subject." (E-030)
- "Setting a global compromise that leaves the subject wrong." / "Drawing a sharp boundary through a gradual light transition." / "Expecting white balance to restore clipped channels or colour information the light never revealed." (E-039)
- "Using a universal RGB or hue value for all skin." / "Correcting genuine redness as if it were always a cast." / "Making a global orange adjustment to fix one face." (E-040)
- "Moving the composite curve and expecting a selective cast correction." / "Adding too many points and creating abrupt tonal changes." / "Neutralising shadows that are intentionally coloured." (E-038)
- "Reading the entire frame as if the trace were all skin." / "Using one target saturation for everyone." / "Treating the vectorscope as a measure of skin exposure." (E-053)
- "Sampling a clipped white highlight." / "Neutralizing a cast that carries the mood." / "Expecting one setting to fix mixed lighting everywhere." (E-189)
- "Neutralizing all the cool color in editing." (E-191)
- "Using a universal chart such as 'blue means calm'." / "Mistaking strong saturation for a clearer emotional message." (E-202, when tempted to grade instead of correct)
- "Sampling a clipped white patch." / "Using a chart shot under different light." (E-174, product colour work)
- "Expecting a camera-matching profile to be a measured calibration." / "Applying a profile built for another sensor." (E-031, if relying on external profiles)

### Sub-Iteration & Rollback Protocol

- Adjust `temp` first (1–2 attempts), then `tint` (1–2 attempts), checking neutrals and skin each time. If skin and neutrals conflict, decide which is the key subject (E-039) and plan a Pass 4 local mask for the other.
- If neutralizing the cast kills the scene's mood, roll back halfway and keep a deliberate residual cast (E-189).
- If a channel curve correction creates abrupt transitions or changes overall contrast, revert it and limit the correction to a smaller anchored move or to a Pass 4 mask.
- If JPEG banding/artifacts appear, reduce the move and note the limitation (E-001).
- Keep the Pass 3 checkpoint; Pass 4 masks add to these globals, so never leave a cast you intend a mask to fight without noting it.

### Exit Gate Criteria

- [ ] Known neutrals look believable (or deliberately toned for mood), with no obvious green/magenta cast on the main subject.
- [ ] Skin reads plausible for every person; no universal hue forced; intentional makeup/lighting colour preserved.
- [ ] Sky/foliage plausible; mixed-light zones noted for Pass 4 masks.
- [ ] Any channel-curve move is small, smooth, anchored, and doesn't introduce clipping/abrupt transitions.
- [ ] Creative controls remain neutral (`look: "none"`, vibrance/saturation 0, grade zero).
- [ ] Rendered preview inspected at fit + 100% on skin/neutrals; telemetry neutral/mean supports the read.

---
