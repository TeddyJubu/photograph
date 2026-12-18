# Photograph Knowledge Base — Complete Database Index

Generated from `resources/photo-editing-database.sqlite` and synchronized 1:1 with `scripts/query_kb.py`. Every one of the **217 entries (`E-001`–`E-217`)** is listed with its database metadata, assigned iterative pass (0–9), and Photograph Recipe v2 / CLI mapping.

Regenerate after changing the mapping or database:

```bash
python3 scripts/build_database_index.py
```

Query full steps, settings, mistakes, and source citations on demand with:

```bash
python3 scripts/query_kb.py entry E-041
python3 scripts/query_kb.py pass 2 --mistakes-only
python3 scripts/query_kb.py search "skin tone"
```

> Context tip: this full table is a human/offline reference. Agents should prefer `query_kb.py pass/search/entry` and load [pass-playbook.md](./pass-playbook.md) plus only the current pass file under [passes/](./passes/).

## Database totals

| Table | Count |
| --- | ---: |
| Entries | 217 |
| Topics | 8 |
| Steps | 1000 |
| Mistakes | 589 |
| Sources | 245 |
| Research gaps | 27 |

## Entries by Pass (0–9)

| Pass | Name | Entries | native | partial | principle | external-only |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0 | Triage, Intent, Ethics | 12 | 2 | 2 | 7 | 1 |
| 1 | Geometry, Framing, Optics | 19 | 2 | 6 | 8 | 3 |
| 2 | Foundation Lighting and Tone | 22 | 15 | 5 | 1 | 1 |
| 3 | White Balance and Color Correction | 15 | 6 | 2 | 0 | 7 |
| 4 | Masking, Local Lighting, Focus Separation | 37 | 14 | 4 | 0 | 19 |
| 5 | Cleanup and Subject Retouching | 28 | 9 | 7 | 1 | 11 |
| 6 | Color Grading, HSL, Looks | 22 | 12 | 6 | 2 | 2 |
| 7 | Detail, Noise, Sharpness, Finishing | 16 | 8 | 4 | 0 | 4 |
| 8 | Holistic Aesthetic QA, Series Sync | 22 | 1 | 6 | 12 | 3 |
| 9 | Sidecar Save and Output Delivery | 24 | 7 | 6 | 1 | 10 |
| **Total** | **All passes** | **217** | **76** | **48** | **32** | **61** |

## Photograph support levels

| Level | Count | Meaning |
| --- | ---: | --- |
| `native` | 76 | Directly controllable in Photograph Recipe v2 / CLI (within stated caps such as 10 mask slots or 48 spots). |
| `partial` | 48 | Approximated with Photograph controls; a named tool, mode, or profile database is missing. |
| `principle` | 32 | Editorial, aesthetic, or judgment principle governing how Photograph is used rather than a dedicated slider. |
| `external-only` | 61 | Outside Photograph's single-frame engine (HDR merge, focus stacking, panorama stitch, compositing, Liquify, Generative Fill, ICC/CMYK print proofing, hardware calibration). |

## Entries by Topic

| Topic | Name | Entries |
| --- | --- | ---: |
| T-001 | Exposure, contrast and tone | 28 |
| T-002 | Colour correction and colour grading | 30 |
| T-003 | Portrait, skin and beauty retouching | 28 |
| T-004 | Cleanup, masking, selections and compositing | 30 |
| T-005 | Sharpening, noise, detail and preparing for output | 30 |
| T-006 | Film, darkroom, black and white, creative looks and AI editing | 28 |
| T-007 | Professional editing workflows by type of photography | 28 |
| T-008 | What makes a photograph beautiful | 32 |

## Complete entry table (E-001 – E-217)

| ID | Name | Kind | Level | Topics | Pass | Photograph Support | Photograph Mapping / Note |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| E-001 | Develop RAW files and edit JPEGs within their limits | workflow | beginner | T-001 | 0 | `native` | Open RAW via FlashRaw scene-linear decode or JPEG/PNG/WebP; edit in recipe; original untouched. |
| E-002 | Read the histogram and locate clipping | principle | beginner | T-001 | 2 | `native` | Pro histogram with Shadows/Highlights clipping warnings; Compare (Space or \) checks the original. |
| E-003 | Correct overall exposure | method | beginner | T-001 | 2 | `native` | Light > Exposure (-5..+5 EV); per-mask exposure for local corrections. |
| E-004 | Recover highlights and diagnose unrecoverable detail | method | intermediate | T-001 | 2 | `native` | Highlights slider; check histogram clipping warning; RAW has more headroom than JPEG. |
| E-005 | Open shadows without losing depth | method | beginner | T-001 | 2 | `native` | Shadows slider; pair with Blacks/contrast to keep depth; check histogram. |
| E-006 | Set white and black points for the image | method | beginner | T-001 | 2 | `native` | Whites and Blacks sliders or RGB curve endpoints. |
| E-007 | Remap input and output tones with Levels | method | beginner | T-001 | 2 | `partial` | No Levels dialog; emulate input/output remap with RGB curve points, Whites/Blacks and Exposure/Contrast. |
| E-008 | Adjust global contrast | method | beginner | T-001 | 2 | `native` | Contrast slider (Light tab); refine with RGB curve or parametric splits. |
| E-009 | Shape specific tones with a point curve | method | intermediate | T-001 | 2 | `native` | Pro > Curve: RGB, Red, Green, Blue point curves with luminance histogram. |
| E-010 | Shape broad tonal regions with a parametric curve | method | intermediate | T-001 | 2 | `native` | Pro > Curve > Parametric curve: Highlights/Lights/Darks/Shadows and Split 1-3. |
| E-011 | Apply curves to luminosity rather than composite RGB | method | intermediate | T-001 | 2 | `partial` | RGB and R/G/B curves only; no Luma curve or Luminosity blend mode. |
| E-012 | Increase midtone contrast with a restrained S-curve | method | intermediate | T-001 | 2 | `native` | RGB point curve S-shape or Contrast + parametric curve splits. |
| E-013 | Tune local contrast by detail scale | method | intermediate | T-001 | 2 | `partial` | Clarity/Texture/Dehaze globally or on masks; no multi-scale local contrast controls. |
| E-014 | Use Clarity for stronger or softer edge definition | method | beginner | T-001 | 2 | `native` | Clarity slider (Light) and per-mask clarity. |
| E-015 | Adjust surface detail with Texture | method | beginner | T-001 | 2 | `native` | Texture slider (Light) and per-mask texture. |
| E-016 | Use Dehaze to control atmospheric veiling | method | intermediate | T-001 | 2 | `native` | Dehaze slider (Color) and per-mask dehaze; Enhance can auto-dehaze. |
| E-017 | Dodge and burn to direct attention and shape form | method | intermediate | T-001 | 4 | `native` | Brush/radial/linear masks or Adjustment layers with exposure/highlights/shadows; Ruby/B&W/Edge overlay. |
| E-018 | Target brightness with luminosity masks | method | advanced | T-001 | 4 | `native` | Luma range mask (From/To/smooth) selects tones; add local adjustments. |
| E-019 | Blend a tonal correction with a linear gradient | method | intermediate | T-001 | 4 | `native` | Linear gradient mask with feather and local MaskAdj. |
| E-020 | Shape an off-center pool of light with a radial gradient | method | intermediate | T-001 | 4 | `native` | Radial mask with center/size/rotation/feather and local adjustments. |
| E-021 | Create a wider-range master with HDR merge | workflow | intermediate | T-001, T-007 | 2 | `external-only` | No HDR bracket merge; merge/develop externally, then tone-map the merged image in Photograph. |
| E-022 | Blend bracketed exposures manually with layer masks | workflow | advanced | T-001 | 4 | `external-only` | No multi-image layers/compositing; blend exposures in an external editor. |
| E-023 | Tone-map a wide-range image for a specific output | workflow | advanced | T-001 | 2 | `partial` | Global Highlights/Shadows/Exposure/curves and SDR export; no HDR output mastering. |
| E-024 | Build a high-key tonal rendition | workflow | intermediate | T-001 | 2 | `native` | Raise Exposure/Whites/Shadows and lift curve; high-key via local masks; avoid clipping. |
| E-025 | Build a low-key tonal rendition | workflow | intermediate | T-001 | 2 | `native` | Lower Exposure/Blacks, deepen Shadows/curve and vignette; masks for selective light. |
| E-026 | Add a vignette after setting the crop | method | beginner | T-001 | 7 | `native` | Vignette in Finish (plus vigMid/vigRound/vigFeather in recipe); applied post-crop in fs-fin. |
| E-027 | Keep tonal edits reversible and work from broad to local | workflow | intermediate | T-001 | 9 | `native` | Non-destructive recipe, History, Snapshots, Virtual copies and Save sidecar (.vignette.json). |
| E-028 | Judge tone on a calibrated and profiled display | workflow | intermediate | T-001, T-002 | 8 | `external-only` | Requires calibrated/profiled display; Photograph relies on OS color management and has no calibration tools. |
| E-029 | Global white balance with Temperature and Tint | method | beginner | T-002 | 3 | `native` | Warmth (temp) and Tint sliders in Color tab; Pro eyedropper picks neutral. |
| E-030 | White balance from a grey card or known neutral | workflow | beginner | T-002 | 3 | `native` | Pro > Picker/eyedropper on a known neutral sets white balance; adjust Temp/Tint if needed. |
| E-031 | Choose a camera input profile before grading | workflow | intermediate | T-002 | 3 | `external-only` | No DCP/ICC camera input profile picker; FlashRaw RAW decode is fixed. |
| E-032 | Build a single-illuminant ColorChecker profile | workflow | advanced | T-002 | 3 | `external-only` | No chart profiling; build ColorChecker/DCP profiles in external software. |
| E-033 | Adjust colour families with the HSL mixer | method | beginner | T-002 | 6 | `native` | Pro > Colour > Colour mixer: 8 hue bands (Red..Magenta) with Hue/Saturation/Luminance. |
| E-034 | Refine a sampled colour with Point Color | method | intermediate | T-002 | 3 | `partial` | No Point Color sampler; approximate with Colour range mask (Lab+tolerance) + Hue/Saturation or HSL bands. |
| E-035 | Recolour one object with a spatial mask and colour range | method | intermediate | T-002 | 4 | `native` | Layers: combine Colour range with Brush/Radial/Subject masks via Add/Intersect, then hue/saturation. |
| E-036 | Selective Color with CMYK component sliders | method | intermediate | T-002 | 3 | `partial` | No Selective Color CMYK sliders; approximate with 8-band HSL mixer and Colour range masks. |
| E-037 | Choose between Vibrance and Saturation | principle | beginner | T-002 | 6 | `native` | Vibrance and Saturation (Richness) sliders in Color tab. |
| E-038 | Remove tone-dependent casts with RGB Curves | method | intermediate | T-002 | 3 | `native` | Pro > Curve Red/Green/Blue channels correct tone-dependent casts. |
| E-039 | Correct mixed lighting by illumination zone | workflow | intermediate | T-002 | 3 | `native` | Global Temp/Tint then local Brush/Radial masks with temp/tint per illumination zone. |
| E-040 | Correct skin colour locally without flattening it | workflow | intermediate | T-002 | 3 | `native` | Skin mask (Layers > Skin) with temp/tint/hue/saturation; refine with brush/edge controls. |
| E-041 | Three-way colour grading and legacy split toning | method | intermediate | T-002 | 6 | `native` | Pro > Colour > Colour grading: Shadows/Midtones/Highlights wheels + Lum, Blending, Balance. |
| E-042 | Apply a creative 3D LUT in its intended colour space | workflow | intermediate | T-002 | 6 | `external-only` | No .cube LUT import; use built-in Looks or apply a LUT externally after export. |
| E-043 | Complementary palette grading, including teal and orange | principle | intermediate | T-002 | 6 | `native` | HSL mixer + Colour grading + Teal Hour look; complementary warm/cool separation. |
| E-044 | Analogous palette editing | principle | intermediate | T-002 | 6 | `native` | HSL mixer hue/saturation shifts and Looks unify neighboring hues. |
| E-045 | Match a series with anchor frames and selective synchronisation | workflow | intermediate | T-002, T-007 | 8 | `partial` | Copy & paste settings groups, Snapshots and Virtual copies; no multi-frame batch sync, paste per frame. |
| E-046 | Match rendered images with colour statistics | method | intermediate | T-002 | 8 | `partial` | Match a vibe reference matching adjusts light/color/grain statistically; no Photoshop Match Color. |
| E-047 | Keep a wide-gamut master while editing | principle | intermediate | T-002 | 9 | `partial` | Internal high-precision pipeline but exports are 8-bit JPG/PNG/WebP; keep originals + sidecar as master. |
| E-048 | Choose and embed the delivery RGB colour space | workflow | intermediate | T-002, T-005 | 9 | `external-only` | No ICC profile selection/embedding; exports are untagged screen output. Convert externally for print/wide gamut. |
| E-049 | Assign a missing profile; convert for a new destination | principle | intermediate | T-002 | 3 | `external-only` | No Assign/Convert Profile controls; Photograph assumes an sRGB-like display pipeline. |
| E-050 | Soft-proof to the printer and paper profile | workflow | intermediate | T-002, T-005 | 9 | `external-only` | No printer/paper soft-proof; use an external color-managed app for print proofing. |
| E-051 | Black-and-white conversion with digital colour filters | method | beginner | T-002, T-006 | 6 | `partial` | Mono Looks (Ashgrove/Cinder/Selenium/Noir) use fixed channel weights; no B&W filter mixer sliders. |
| E-052 | Build a dual-illuminant DCP | workflow | advanced | T-002 | 3 | `external-only` | No dual-illuminant DCP builder; external profiling required. |
| E-053 | Check skin hue with a vectorscope | method | advanced | T-002 | 3 | `external-only` | No vectorscope; use Pro histogram, eyedropper and Colour range mask to check skin hue. |
| E-054 | Match a known patch using measured chromaticity | workflow | advanced | T-002 | 3 | `external-only` | No measured chromaticity/patch matching; external measurement or Match a vibe approximation. |
| E-055 | Black-and-white conversion with an RGB channel mixer | method | advanced | T-002, T-006 | 6 | `partial` | No RGB channel mixer; mono Looks approximate channel-weighted B&W conversion. |
| E-056 | Control saturation by luminance | method | advanced | T-002 | 6 | `native` | Luma range mask with saturation adjustment, or HSL mixer per band. |
| E-057 | Map tonal values to a custom colour gradient | method | intermediate | T-002 | 6 | `partial` | No Gradient Map; emulate with RGB/R-G-B curves, Colour grading wheels or split-tone Looks. |
| E-058 | Blemish triage and texture preservation | principle | beginner | T-003 | 5 | `principle` | Decide what texture to keep before Heal/Clone (48-spot cap) and mask texture/clarity. |
| E-059 | Automatic spot healing | method | beginner | T-003, T-004 | 5 | `native` | Pro > Heal tool: click a blemish to heal; spots stored in recipe (max 48). |
| E-060 | Sampled Healing Brush | method | beginner | T-003, T-004 | 5 | `partial` | Heal spots sample nearby texture with offset dx/dy and blend; click-based spots, not brush strokes. |
| E-061 | Clone Stamp for exact pixel replacement | method | beginner | T-003, T-004 | 5 | `partial` | Pro > Clone tool places sampled spots (c:1 hard clone); click-based, no continuous clone strokes. |
| E-062 | Selection-based patch repair | method | intermediate | T-003 | 5 | `partial` | No patch/selection-copy tool; combine Heal/Clone spots with local masks. |
| E-063 | Micro dodge and burn | method | advanced | T-003 | 5 | `native` | Small Brush masks with exposure/highlights/shadows; refine with texture/clarity; max 10 mask slots. |
| E-064 | Broad dodge and burn for facial form | method | intermediate | T-003 | 5 | `native` | Broad feathered Radial/Brush masks with exposure and shadow/highlight adjustments. |
| E-065 | Two-layer frequency separation | method | advanced | T-003 | 5 | `external-only` | No layer stack or frequency separation; use masked texture/clarity + Heal or an external editor. |
| E-066 | Masked skin-tone uniformity | method | intermediate | T-003 | 5 | `native` | Skin or Brush mask with temp/tint/hue/saturation and layer opacity. |
| E-067 | Under-eye shadow softening | method | intermediate | T-003 | 5 | `native` | Feathered Brush/Radial mask lifting shadows/exposure; reduce texture to soften. |
| E-068 | Partial healing of wrinkles and expression lines | method | intermediate | T-003 | 5 | `partial` | Heal spots plus reduced texture/clarity on brush masks; no partial-opacity healing blend. |
| E-069 | Iris and catchlight enhancement | method | intermediate | T-003 | 5 | `native` | Small Radial/Brush mask with clarity/texture/exposure/shadows on iris and catchlight. |
| E-070 | Selective eye-white color correction | method | beginner | T-003 | 5 | `native` | Small Brush or Colour range mask with temp/tint/saturation on sclera. |
| E-071 | Natural teeth whitening | method | beginner | T-003 | 5 | `native` | Brush/Colour range mask with saturation, temp/tint and exposure on teeth. |
| E-072 | Makeup edge and pigment cleanup | method | advanced | T-003 | 5 | `partial` | Heal/Clone spots and brush masks for pigment/edges; no fine texture brush replacement. |
| E-073 | Lip texture repair | method | advanced | T-003 | 5 | `partial` | Heal spots plus texture/clarity on a brush mask; no frequency separation. |
| E-074 | Selective flyaway removal | method | intermediate | T-003 | 5 | `partial` | Clone/Heal spots for individual stray hairs; no brush-stroke removal. |
| E-075 | Hair gap repair and shape finishing | method | advanced | T-003 | 5 | `external-only` | No content-aware fill or hair synthesis; requires external retouching. |
| E-076 | Reversible Liquify and body-reshape review | workflow | intermediate | T-003 | 1 | `external-only` | No Liquify/warp/body reshape; only crop, rotate/flip and perspective corrections. |
| E-077 | Natural-finish quality control | workflow | intermediate | T-003 | 8 | `native` | Compare (Space or \) and 100% zoom plus History check natural finish at delivery size. |
| E-078 | Layered high-end beauty workflow | workflow | advanced | T-003 | 5 | `external-only` | Multi-layer high-end beauty pipeline unsupported; Photograph offers single-recipe masks + spots. |
| E-079 | Photoshop Neural Filters skin-smoothing pass | workflow | intermediate | T-003 | 5 | `external-only` | Photoshop Neural Filters not available; use Heal/Clone and masked texture/clarity. |
| E-080 | PortraitPro face-aware retouching | workflow | intermediate | T-003 | 5 | `external-only` | PortraitPro not available; use skin/subject masks and Heal/Clone. |
| E-081 | Scripted retouch panel setup | workflow | intermediate | T-003 | 5 | `external-only` | No scripting/panel automation; recipe JSON + CLI provide repeatable edits instead. |
| E-082 | Consent, likeness and retouch approval | workflow | intermediate | T-003 | 0 | `principle` | Consent and approval are human decisions before editing; keep edits aligned with the brief. |
| E-083 | Market-specific retouch disclosure | workflow | intermediate | T-003 | 0 | `principle` | Check publication-market disclosure rules before retouching; not a software feature. |
| E-084 | Truthful cosmetic claims and before-and-after sets | principle | intermediate | T-003 | 0 | `principle` | Keep before/after truthful; do not misrepresent results with retouching or filters. |
| E-085 | Documentary portrait editing limits | principle | intermediate | T-003 | 0 | `principle` | Preserve documentary content; limit cleanup to dust/scratches and non-material corrections. |
| E-086 | Content-Aware Fill with controlled sampling | method | intermediate | T-004 | 5 | `external-only` | No Content-Aware Fill; use Heal/Clone spots or an external editor. |
| E-087 | Content-Aware Patch with a chosen donor | method | intermediate | T-004 | 5 | `external-only` | No Content-Aware Patch; use Clone spots with matching texture or an external editor. |
| E-088 | Brush-and-loop distraction removal | method | beginner | T-004 | 5 | `external-only` | No Remove tool; Heal/Clone spots handle small distractions only. |
| E-089 | Generative Fill for missing or unwanted content | method | intermediate | T-004 | 5 | `external-only` | No generative fill; Photograph never invents pixels. Use an external tool only when allowed. |
| E-090 | Automatic subject and object selection | method | beginner | T-004 | 4 | `native` | Layers > Subject or Object (click object) auto selection; refine edge and combine masks. |
| E-091 | Sky selection for local adjustments | method | beginner | T-004 | 4 | `native` | Layers > Sky auto mask with feather/refine edge. |
| E-092 | Nondestructive layer masking | principle | beginner | T-004 | 4 | `native` | Masks/adjustment layers live in recipe; invert, opacity, hide, bypass/solo, undoable History. |
| E-093 | General edge refinement in Select and Mask | workflow | intermediate | T-004 | 4 | `native` | Mask edge shift/feather, Refine edge, and Ruby/B&W/Edge overlays for edge inspection. |
| E-094 | Hair and fur edge refinement | method | advanced | T-004 | 4 | `partial` | Subject mask + edge shift/feather/refine; no dedicated hair/fur matting algorithm. |
| E-095 | Pen paths for hard-edged cutouts | method | intermediate | T-004 | 4 | `external-only` | No pen/vector paths; brush masks are 768x768 raster and edge-refined. |
| E-096 | Channel-derived alpha mask | method | advanced | T-004 | 4 | `partial` | No channels; approximate with Luma range or Colour range masks. |
| E-097 | Blend If tonal masking | method | intermediate | T-004 | 4 | `native` | Luma range mask (From/To/smooth) acts as a Blend-If tonal selection. |
| E-098 | Object replacement with a photographed donor | workflow | advanced | T-004 | 4 | `external-only` | No compositing/donor replacement; requires an external editor. |
| E-099 | Sky replacement with a photographic plate | workflow | intermediate | T-004, T-006 | 4 | `external-only` | No sky replacement; use Sky mask for local adjustments only. |
| E-100 | Composite light-level and color matching | workflow | advanced | T-004 | 4 | `external-only` | No compositing; match donor light/color externally. |
| E-101 | Contact and cast shadow reconstruction | method | advanced | T-004 | 4 | `external-only` | No shadow reconstruction/compositing; external only. |
| E-102 | Horizon, scale, and perspective matching | principle | advanced | T-004 | 4 | `external-only` | No compositing/perspective matching of donors; external only. |
| E-103 | Lens rendering and image texture matching | workflow | advanced | T-004 | 4 | `external-only` | No donor lens/texture matching; external compositing only. |
| E-104 | Perspective-plane cloning and placement | method | advanced | T-004 | 4 | `external-only` | No perspective-plane cloning; external only. |
| E-105 | Lens-profile correction | method | beginner | T-004, T-005 | 1 | `partial` | Manual lensDist/lensVig and defringeP/defringeG fields in recipe/engine; no lens-profile database. |
| E-106 | Guided perspective correction | method | intermediate | T-004, T-007 | 1 | `partial` | Manual perspV/perspH sliders plus Straighten/auto-level; no guide-line Upright tool. |
| E-107 | Nondestructive crop and straighten | method | beginner | T-004 | 1 | `native` | Crop/aspect, straighten angle, rotate/flip and perspective stored non-destructively in geo. |
| E-108 | Focus stacking with overlap between focus planes | workflow | advanced | T-004, T-007 | 4 | `external-only` | No focus stacking; external merge required. |
| E-109 | Panorama stitching and projection selection | workflow | advanced | T-004, T-007 | 1 | `external-only` | No panorama stitching; external merge required. |
| E-110 | Real-estate flash and ambient blending | workflow | advanced | T-004 | 4 | `external-only` | No multi-exposure compositing; external editor required. |
| E-111 | Real-estate window pull from a matched exposure | workflow | advanced | T-004 | 4 | `external-only` | No window-pull compositing; external editor required. |
| E-112 | Multi-pass lighting composite for products | workflow | advanced | T-004 | 4 | `external-only` | No product lighting-pass compositing; external editor required. |
| E-113 | Capture sharpening | workflow | intermediate | T-005 | 7 | `native` | Global Sharpen with Radius/Detail/Masking in Finish; apply early and modestly. |
| E-114 | Creative sharpening with a subject mask | workflow | intermediate | T-005 | 7 | `native` | Subject mask with sharpen adjustment in Layers for selective creative sharpening. |
| E-115 | Output sharpening at final size | workflow | beginner | T-005 | 9 | `native` | Export Sharpness Off/Low/Standard/High applied at final export dimensions; separate exports per medium. |
| E-116 | Luminance noise reduction | method | beginner | T-005 | 7 | `native` | Noise reduction (nr) slider in Finish; per-mask noise reduction available. |
| E-117 | Color noise reduction | method | beginner | T-005 | 7 | `native` | Colour noise (nrColor) slider in Finish. |
| E-118 | Lateral chromatic aberration correction | method | intermediate | T-005 | 1 | `partial` | Engine/recipe ca field shifts red/blue radially; no automatic lens-profile CA correction. |
| E-119 | Targeted purple and green defringing | method | intermediate | T-005 | 1 | `partial` | Engine/recipe defringeP/defringeG purple/green defringe; no auto profile-driven correction. |
| E-120 | Conventional resizing and resampling | method | beginner | T-005 | 9 | `native` | Export size modes (full/MP/long edge) with high-quality resampling and tiled rendering. |
| E-121 | SDR export for web and social | workflow | beginner | T-005 | 9 | `native` | Export sheet: JPG/PNG/WebP, quality, max file size/MP, Post/Story/Carousel presets, watermark, EXIF toggle. |
| E-122 | Print sizing from effective PPI | principle | beginner | T-005 | 9 | `principle` | No PPI calculator; compute from export pixel dimensions and intended print size. |
| E-123 | Single ICC conversion for printing | workflow | intermediate | T-005 | 9 | `external-only` | No ICC conversion/printer pipeline; handle print conversion externally. |
| E-124 | Paper selection and physical proofing | workflow | intermediate | T-005 | 9 | `external-only` | No paper proofing; physical test prints are external. |
| E-125 | Metadata retention and privacy filtering | workflow | beginner | T-005 | 9 | `partial` | Export Keep EXIF switch and artist/copyright fields; no granular metadata field filtering. |
| E-126 | Verified 3-2-1 backup and restore | workflow | beginner | T-005, T-007 | 9 | `external-only` | Backups are outside the app; keep originals and .vignette.json sidecars in a 3-2-1 scheme. |
| E-127 | JPEG delivery from a master | workflow | beginner | T-005 | 9 | `native` | Export JPG with quality and max file size; EXIF retained by default, GPS stripped in rebuild. |
| E-128 | Lossless TIFF for interchange or a rendered master | workflow | beginner | T-005 | 9 | `external-only` | No TIFF export; PNG is the lossless option or use an external converter. |
| E-129 | PSD as an editable Photoshop master | workflow | beginner | T-005 | 9 | `external-only` | No PSD/layer export; recipe JSON + sidecar are the editable master. |
| E-130 | Preserve HEIF captures and convert for compatibility | workflow | beginner | T-005 | 9 | `partial` | Opens HEIC/HEIF where the platform decoder supports it and exports JPG/PNG/WebP; original preserved. |
| E-131 | AVIF web derivatives with a fallback | workflow | intermediate | T-005 | 9 | `external-only` | No AVIF export; export WebP/JPEG or encode AVIF externally. |
| E-132 | Unsharp mask | method | intermediate | T-005 | 7 | `partial` | Sharpen + Radius/Detail/Masking approximates unsharp mask; no threshold control. |
| E-133 | Photoshop Smart Sharpen | method | intermediate | T-005 | 7 | `external-only` | No Smart Sharpen blur models; external editor required. |
| E-134 | High-pass layer sharpening | method | intermediate | T-005 | 7 | `external-only` | No high-pass layer/blend modes; external editor required. |
| E-135 | Richardson–Lucy deconvolution | method | advanced | T-005 | 7 | `external-only` | No Richardson-Lucy deconvolution; external tool required. |
| E-136 | AI denoise before detailed retouching | workflow | intermediate | T-005, T-006 | 7 | `external-only` | No AI denoiser; use NR/nrColor or run AI denoise externally before importing. |
| E-137 | Super Resolution for large enlargements | workflow | intermediate | T-005 | 9 | `external-only` | No AI super-resolution; export resampling only, or upscale externally. |
| E-138 | Moiré diagnosis and targeted suppression | workflow | advanced | T-005 | 7 | `partial` | No moire tool; local blur/texture masks can soften patterned areas. |
| E-139 | Gradient banding prevention and dithering | workflow | advanced | T-005 | 9 | `partial` | Internal pipeline is high precision; exports are 8-bit with no dither control. |
| E-140 | Dodging: selectively lighten a print or photo | method | beginner | T-006 | 4 | `native` | Digital dodging via Brush/Radial mask exposure or highlights; darkroom printing is external. |
| E-141 | Burning: selectively darken a print or photo | method | beginner | T-006 | 4 | `native` | Digital burning via masks with negative exposure or Vignette; darkroom printing is external. |
| E-142 | Split-grade printing and digital contrast shaping | workflow | advanced | T-006 | 2 | `partial` | No darkroom; approximate split-grade contrast shaping with RGB curve/parametric splits. |
| E-143 | Chemical toning of a silver-gelatin print | workflow | advanced | T-006 | 6 | `external-only` | Chemical toning is a darkroom process; Selenium look is only a digital stylistic analogue. |
| E-144 | Digital monochrome toning | method | beginner | T-006 | 6 | `native` | Mono Looks (Selenium etc.) plus Colour grading/Curve split tone for digital toning. |
| E-145 | Zone System thinking in digital editing | principle | intermediate | T-006 | 2 | `principle` | Place tones with Exposure/curve/masks while reading the Pro histogram and clipping warnings. |
| E-146 | Film-stock and print emulation | workflow | intermediate | T-006 | 6 | `native` | 28 built-in Looks (film stocks) with Look strength/Mood, grain, halation; Match a vibe reference. |
| E-147 | Output-aware film grain | method | beginner | T-006 | 7 | `native` | Film grain + Grain size/roughness in Finish; inspect at export dimensions. |
| E-148 | Cross-processing and its digital analogue | method | intermediate | T-006 | 6 | `native` | Cross Bath look plus RGB curves and Colour grading for cross-process color. |
| E-149 | Matte blacks and faded tone curves | method | beginner | T-006 | 6 | `native` | RGB curve lifted black point, Blacks slider and Faded looks (Paper Moon/Linen/Postcard). |
| E-150 | Cinematic grading with a restrained palette | workflow | intermediate | T-006 | 6 | `native` | HSL mixer + three-way Colour grading + Cinematic looks (Teal Hour/Cyanite/Night). |
| E-151 | Profiles and presets as editable starting points | workflow | beginner | T-006 | 6 | `partial` | Looks + Look strength/Mood as editable starting points; no profile/preset import-export. |
| E-152 | Synthetic depth of field and lens bokeh | method | intermediate | T-006 | 4 | `partial` | Blur BG adds subject mask + blur mask; no depth-map or bokeh-shape controls. |
| E-153 | Directional motion blur | method | intermediate | T-006 | 7 | `partial` | Engine recipe motion/motionAngle directional blur exists (fs-fin); not exposed in the main UI. |
| E-154 | Light-leak simulation | method | beginner | T-006 | 6 | `partial` | Engine recipe leak/leakType/leakRot/leakMode fields exist (fs-fin); not exposed in the main UI. |
| E-155 | Highlight-driven halation | method | intermediate | T-006 | 7 | `native` | Halation and Bloom sliders in Finish; also baked into some Looks. |
| E-156 | Layered double exposure | method | intermediate | T-006 | 4 | `external-only` | No layer compositing/double exposure; external editor required. |
| E-157 | AI-assisted masking with manual refinement | workflow | beginner | T-006 | 4 | `native` | Sky/Subject/Skin/Object auto masks + Refine edge, brush add/subtract, overlay modes. |
| E-158 | Generative Expand for a larger canvas | workflow | intermediate | T-006 | 1 | `external-only` | No generative expand; crop only within original pixels. |
| E-159 | Depth-aware AI relighting | method | intermediate | T-006 | 4 | `external-only` | No depth-aware relighting; external AI tool required. |
| E-160 | AI-assisted culling with a human veto | workflow | beginner | T-006 | 0 | `partial` | No AI grouping/culling; use Filmstrip Pick/Reject/ratings and Compare/Survey views manually. |
| E-161 | Naturalness review for AI edits and composites | workflow | intermediate | T-006 | 8 | `principle` | Inspect with Compare and 100% zoom at output size; no AI-edit detection. |
| E-162 | Authenticity and material-edit disclosure | workflow | intermediate | T-006 | 0 | `principle` | Decide permitted edits and disclosure before editing; human/editorial policy. |
| E-163 | Content Credentials and post-export verification | workflow | intermediate | T-006 | 9 | `external-only` | No C2PA/Content Credentials signing; export preserves EXIF camera fields only. |
| E-164 | Two-pass culling with flags and ratings | workflow | beginner | T-007 | 0 | `native` | Filmstrip Pick/Reject, 1-5 star ratings, Compare and Survey views for two-pass culling. |
| E-165 | Reusable look presets with reference-frame matching | workflow | intermediate | T-007 | 8 | `partial` | Match a vibe reference + Snapshots + copy/paste settings; no saved custom preset library. |
| E-166 | Non-destructive catalog and file organization | workflow | beginner | T-007 | 9 | `native` | Library stores edits/ratings/thumbs by path; Save sidecar writes .vignette.json beside the original. |
| E-167 | Consistent team headshots with a crop template | workflow | intermediate | T-007 | 8 | `partial` | Copy/paste crop/geometry groups + Virtual copies; no batch crop template sync. |
| E-168 | Texture-preserving portrait retouch | method | intermediate | T-007 | 5 | `native` | Heal/Clone spots + Skin/Brush masks with texture/clarity and local tone. |
| E-169 | Blink repair in posed group portraits | method | intermediate | T-007 | 5 | `external-only` | No head swap/compositing from neighboring frames; external editor required. |
| E-170 | Chronological wedding gallery edit | workflow | intermediate | T-007 | 8 | `partial` | Per-folder library, Looks, copy/paste settings and Virtual copies; no multi-camera batch sync. |
| E-171 | Deadline-first event editing | workflow | intermediate | T-007 | 0 | `partial` | Prioritize with Filmstrip Pick/Reject, Enhance/Three Versions and quick exports; no deadline tracker. |
| E-172 | Single-RAW landscape edit with local tonal control | workflow | intermediate | T-007 | 4 | `native` | Develop RAW, global tone/color, then Sky mask + Linear/Brush masks for sky and foreground. |
| E-173 | White-background product isolation | method | intermediate | T-007 | 4 | `external-only` | No background removal/replacement; Subject mask + Blur BG only. |
| E-174 | Reference-target color matching for products | workflow | advanced | T-007 | 3 | `external-only` | No camera-profile/reference target workflow; approximate with Picker WB and Colour range masks. |
| E-175 | Marketplace-specific export and listing QA | workflow | intermediate | T-007 | 9 | `partial` | Export JPG/PNG/WebP with quality/max file size/MP and presets; marketplace specs checked manually. |
| E-176 | Food edits that preserve ingredient color and texture | workflow | intermediate | T-007 | 6 | `native` | Temp/Tint, HSL mixer, Vibrance, Texture/Clarity and Radial masks for food color/texture. |
| E-177 | Tether-to-layout fashion and editorial workflow | workflow | advanced | T-007 | 0 | `external-only` | No tethering/layout/capture workflow; edit selects in Photograph after import. |
| E-178 | Window pull with flash–ambient blending | method | advanced | T-007 | 4 | `external-only` | Requires flash/ambient bracketing and compositing; external editor. |
| E-179 | Twilight exterior blending and virtual-twilight disclosure | workflow | advanced | T-007 | 4 | `external-only` | Requires multiple exposures/compositing; external editor. |
| E-180 | Wildlife burst selection and detail-preserving denoise | workflow | intermediate | T-007 | 7 | `partial` | Filmstrip culling + NR/nrColor + Sharpen; no AI denoise. |
| E-181 | Sports selects, IPTC captions and deadline transmission | workflow | intermediate | T-007 | 9 | `partial` | Pick/reject culling and fast export; no IPTC caption editor or FTP transmission. |
| E-182 | Calibrated deep-sky image stacking | workflow | advanced | T-007 | 4 | `external-only` | No astronomical stacking/calibration; external tool required. |
| E-183 | Client proofing and versioned revisions | workflow | beginner | T-007 | 8 | `partial` | Virtual copies, Snapshots, History and exports track revisions; no client proofing portal. |
| E-184 | Destination-specific final delivery and verification | workflow | beginner | T-007 | 9 | `native` | Export presets (Quick Save, Post, Story, Carousel, High-Res Print, Before/After, Replay) with format/size/quality/watermark/EXIF. |
| E-185 | Per-image editing benchmarks from timed samples | principle | intermediate | T-007 | 0 | `principle` | Production planning metric; track timing externally using History steps as reference. |
| E-186 | Give the frame a point of interest | method | beginner | T-008 | 1 | `principle` | Decide the focal point before cropping; guide the eye with crop and local masks. |
| E-187 | Choose hard or soft light by its shadow edges | method | beginner | T-008 | 8 | `principle` | Capture-light quality judgment; respect existing shadow edges with contrast/clarity. |
| E-188 | Use light direction to reveal form | method | beginner | T-008 | 8 | `principle` | Capture lighting direction; shape form with dodge/burn masks, not global contrast. |
| E-189 | Set white balance for accuracy or atmosphere | workflow | beginner | T-008 | 3 | `native` | Use Temp/Tint and Picker for neutral accuracy, or keep a warm/cool cast intentionally for atmosphere. |
| E-190 | Work the low sun at golden hour | workflow | beginner | T-008 | 6 | `partial` | Golden Hour look plus Temp/Tint and HSL orange/blue shifts; capture timing external. |
| E-191 | Balance blue-hour sky with practical lights | workflow | intermediate | T-008 | 4 | `partial` | Balance sky and practicals with Temp/Tint, shadows/highlights and linear/radial masks; bracketing external. |
| E-192 | Try the rule of thirds as a placement option | method | beginner | T-008 | 1 | `principle` | Place subject with Crop/Aspect; no rule-of-thirds guide overlay in the current UI. |
| E-193 | Use leading lines to connect parts of the frame | method | beginner | T-008 | 1 | `principle` | Composition/crop guidance; use crop and perspective to strengthen existing lines. |
| E-194 | Frame within the frame | method | beginner | T-008 | 1 | `principle` | Composition/crop guidance; frame within frame comes from capture or crop. |
| E-195 | Center deliberately for symmetry | method | beginner | T-008 | 1 | `principle` | Use Crop/Aspect for symmetry; straighten and perspective sliders align axes. |
| E-196 | Balance visual weight without matching shapes | method | intermediate | T-008 | 1 | `principle` | Composition judgment; crop and local masks balance visual weight. |
| E-197 | Give negative space a job | method | beginner | T-008 | 1 | `principle` | Use Crop/Aspect to preserve quiet space; no generative expansion. |
| E-198 | Separate figure from ground | method | intermediate | T-008 | 1 | `native` | Subject mask + Blur BG, local exposure/clarity and tone separation strengthen figure-ground. |
| E-199 | Simplify without removing meaning | workflow | beginner | T-008 | 1 | `partial` | Crop + Heal/Clone spots remove distractions; no generative removal. |
| E-200 | Build depth with distinct planes | method | intermediate | T-008 | 1 | `partial` | Use masks with exposure/dehaze/blur to separate depth planes; depth originates at capture. |
| E-201 | Distinguish palette harmony from accent contrast | principle | intermediate | T-008 | 6 | `principle` | Shape palette with HSL mixer, Colour grading, Vibrance/Saturation and Looks. |
| E-202 | Use color-emotion associations in context | principle | intermediate | T-008 | 6 | `principle` | Use colour deliberately for mood via Temp/Tint, HSL mixer and Looks; avoid fixed emotion claims. |
| E-203 | Shape tonal range around the subject | workflow | intermediate | T-008 | 2 | `native` | Set global exposure/contrast then shape subject/background with masks and curves; read histogram. |
| E-204 | Anticipate the decisive moment | workflow | intermediate | T-008 | 0 | `principle` | Capture-timing judgment; choose the best frame via Filmstrip Compare/Survey and ratings. |
| E-205 | Elicit and edit for visible emotion | workflow | intermediate | T-008 | 8 | `principle` | Look for expression/posture in culling; edit to support emotion without inventing it. |
| E-206 | Make the story legible through relationships | workflow | intermediate | T-008 | 8 | `principle` | Evaluate story relationships in Survey/Compare; sequence/selection is human judgment. |
| E-207 | Choose direct or averted gaze deliberately | method | beginner | T-008 | 8 | `principle` | Capture/gaze choice; use crop and Compare to decide direct vs averted gaze presentation. |
| E-208 | Sharpen for perceived detail and output size | workflow | intermediate | T-008 | 7 | `native` | Sharpen/Radius/Detail/Masking plus Export Sharpness; inspect at output size. |
| E-209 | Test aesthetic judgments instead of assuming consensus | workflow | advanced | T-008 | 8 | `external-only` | Controlled preference tests/surveys happen outside Photograph; export variants and compare externally. |
| E-210 | Use eye tracking to audit attention, not beauty | workflow | advanced | T-008 | 8 | `external-only` | Eye-tracking hardware/software is not part of Photograph. |
| E-211 | Use processing fluency without eliminating complexity | principle | advanced | T-008 | 8 | `principle` | Give viewers a readable focal path through crop, local light and restrained detail. |
| E-212 | Separate natural-scene preference from what the scene contains | principle | advanced | T-008 | 8 | `principle` | Naturalness and preference are separate judgments; do not equate natural with better. |
| E-213 | Explore fractal-like repetition across scales | principle | advanced | T-008 | 8 | `principle` | Look for repetition across scales when cropping/composing; capture-dependent. |
| E-214 | Read AVA as a distribution of contest judgments | principle | advanced | T-008 | 8 | `principle` | Research context on the AVA dataset; not an editing control or universal beauty score. |
| E-215 | Use AADB to study attributes and within-rater preferences | principle | advanced | T-008 | 8 | `principle` | Research context on AADB attributes; not an editing control. |
| E-216 | Validate composition and symbolism with the intended audience | workflow | advanced | T-008 | 8 | `principle` | Test composition/symbolism with the intended audience; cultural reading is context-dependent. |
| E-217 | Test the golden ratio as a crop, not a law | principle | intermediate | T-008 | 1 | `principle` | Golden ratio is an optional crop guide, not a law; use Crop/Aspect and compare variants. |

## Recorded Research Gaps (27 across 8 topics)

### T-001 — Exposure, contrast and tone (4 gaps)

- The opened documentation does not establish equivalent strengths across editors for Clarity, Texture, Dehaze, or local contrast; numeric settings for these controls are not interchangeable.
- Highlight and shadow recovery limits were not quantified by camera model, ISO, or RAW converter. The entries describe how to judge the available detail rather than promising a fixed number of stops.
- Output tone mapping focuses on standard displays and print. Mastering and verification for specific HDR delivery formats are not covered.
- The high-key and low-key entries cover tonal editing, not studio lighting setups or fixed lighting ratios.

### T-002 — Colour correction and colour grading (3 gaps)

- The sources did not establish universal slider values for creative grading, skin correction or mixed-light adjustments; those values are left image-dependent.
- Display P3 support and profile retention were not verified for individual browsers, social platforms or print labs.
- No single chart profile was verified to maintain measured colour accuracy across arbitrary LED spectra or mixed illuminants.

### T-003 — Portrait, skin and beauty retouching (3 gaps)

- Disclosure coverage is limited to Norway, France and UK advertising guidance. It is not a worldwide legal survey or a review of every platform’s AI-label policy.
- France’s scope was checked against ARPP’s explanation; the underlying decree page could not be opened directly.
- No controlled comparison was used to rank manual and AI-assisted retouching or to establish universal thresholds for a natural-looking result.

### T-004 — Cleanup, masking, selections and compositing (3 gaps)

- No independent benchmarks were verified for generative models, scene-selection accuracy, or repair quality. Vendor documentation establishes controls and workflows, not comparative performance.
- Settings for mask feather, shadow blur, focus step size, and window exposure depend on the scene and output. The sources did not establish universal numeric presets.
- Listing-service disclosure rules, marketplace rules, and client restrictions on composites and generated pixels were not reviewed.

### T-005 — Sharpening, noise, detail and preparing for output (3 gaps)

- Exact social-placement pixel limits, upload recompression behavior and metadata retention were not confirmed from readable platform documentation. Verify the current placement requirements and inspect a test upload.
- The output workflows cover ordinary SDR screen delivery and color-managed photo printing; HDR platform delivery and press-specific CMYK separations were not evaluated.
- No cross-application benchmarks were used to rank denoise models, enlargement algorithms or codec quality settings. Compare matched exports for the actual image and destination.

### T-006 — Film, darkroom, black and white, creative looks and AI editing (3 gaps)

- Ilford's public pages could not be read directly. Split-grade printing is supported by practitioner sources, and the chemical toning entry uses ADOX's formulation-specific guidance rather than claiming transferable times or dilutions.
- No independent comparative benchmark was verified for AI selection accuracy, denoise fidelity, relighting realism or culling speed. The entries describe workflows and review checks, not performance rankings.
- Content Credentials retention was not tested on individual publishing platforms. Verify the delivered copy in the actual distribution channel.

### T-007 — Professional editing workflows by type of photography (4 gaps)

- No representative cross-genre dataset was confirmed for active minutes per delivered image. Published examples cover event, wedding and headshot editing, but do not establish typical times for other genres or for detailed composites.
- Marketplace rules are illustrated with Amazon and Google Merchant Center; category, country, and seller-account exceptions were not exhaustively verified.
- Local listing-service rules on virtual twilight, disclosure and other property alterations were not verified market by market.
- Astrophotography coverage focuses on calibrated deep-sky stacking, not planetary lucky imaging or separate foreground and sky stacking for untracked nightscapes.

### T-008 — What makes a photograph beautiful (4 gaps)

- The original 2012 AVA paper's full text was not accessible. AVA dataset details and findings here rely on opened follow-up papers rather than unverified numbers from the original.
- The original rule-of-thirds and selfie studies were not accessible from their publisher. The limitations described here rely on the opened cropping paper's account of those studies.
- The color-emotion and processing-fluency papers were accessible through indexed abstracts. Claims about them are limited to what those abstracts establish.
- No universal best crop, gaze path, tonal range, or editing preset was established. The cited studies use different tasks, stimuli, and populations, so their results do not combine into a single beauty score.
