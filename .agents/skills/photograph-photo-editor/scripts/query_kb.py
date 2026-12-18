#!/usr/bin/env python3
"""Query the Photograph photo-editing Knowledge Base (SQLite).

Pure Python 3 standard library. Opens the database read-only and adds a
built-in mapping of all 217 entries to the 10-pass iterative editing loop and
Photograph's actual capabilities.
"""

import argparse
import json
import re
import sqlite3
import sys
from pathlib import Path

DEFAULT_DB = (
    Path(__file__).resolve().parent.parent
    / "resources"
    / "photo-editing-database.sqlite"
)

PASS_NAMES = {
    0: "Triage, Intent, Ethics",
    1: "Geometry, Framing, Optics",
    2: "Foundation Lighting and Tone",
    3: "White Balance and Color Correction",
    4: "Masking, Local Lighting, Focus Separation",
    5: "Cleanup and Subject Retouching",
    6: "Color Grading, HSL, Looks",
    7: "Detail, Noise, Sharpness, Finishing",
    8: "Holistic Aesthetic QA, Series Sync",
    9: "Sidecar Save and Output Delivery",
}

SUPPORT_LEVELS = ("native", "partial", "principle", "external-only")

EXPECTED_COUNTS = {
    "topics": 8,
    "entries": 217,
    "methods": 101,
    "principles": 22,
    "workflows": 94,
    "steps": 1000,
    "mistakes": 589,
    "sources": 245,
    "gaps": 27,
}

# Entry ID -> (pass_num 0..9, support level, concise Photograph note)
# Passes:
#   0 Triage/Intent/Ethics
#   1 Geometry/Framing/Optics
#   2 Foundation Lighting/Tone
#   3 White Balance/Color Correction
#   4 Masking/Local Lighting/Focus Separation
#   5 Cleanup/Subject Retouching
#   6 Color Grading/HSL/Looks
#   7 Detail/Noise/Sharpness/Finishing
#   8 Holistic Aesthetic QA/Series Sync
#   9 Sidecar Save & Output Delivery
MAPPING = {
    "E-001": (0, "native", "Open RAW via FlashRaw scene-linear decode or JPEG/PNG/WebP; edit in recipe; original untouched."),
    "E-002": (2, "native", "Pro histogram with Shadows/Highlights clipping warnings; Compare (Space or \\) checks the original."),
    "E-003": (2, "native", "Light > Exposure (-5..+5 EV); per-mask exposure for local corrections."),
    "E-004": (2, "native", "Highlights slider; check histogram clipping warning; RAW has more headroom than JPEG."),
    "E-005": (2, "native", "Shadows slider; pair with Blacks/contrast to keep depth; check histogram."),
    "E-006": (2, "native", "Whites and Blacks sliders or RGB curve endpoints."),
    "E-007": (2, "partial", "No Levels dialog; emulate input/output remap with RGB curve points, Whites/Blacks and Exposure/Contrast."),
    "E-008": (2, "native", "Contrast slider (Light tab); refine with RGB curve or parametric splits."),
    "E-009": (2, "native", "Pro > Curve: RGB, Red, Green, Blue point curves with luminance histogram."),
    "E-010": (2, "native", "Pro > Curve > Parametric curve: Highlights/Lights/Darks/Shadows and Split 1-3."),
    "E-011": (2, "partial", "RGB and R/G/B curves only; no Luma curve or Luminosity blend mode."),
    "E-012": (2, "native", "RGB point curve S-shape or Contrast + parametric curve splits."),
    "E-013": (2, "partial", "Clarity/Texture/Dehaze globally or on masks; no multi-scale local contrast controls."),
    "E-014": (2, "native", "Clarity slider (Light) and per-mask clarity."),
    "E-015": (2, "native", "Texture slider (Light) and per-mask texture."),
    "E-016": (2, "native", "Dehaze slider (Color) and per-mask dehaze; Enhance can auto-dehaze."),
    "E-017": (4, "native", "Brush/radial/linear masks or Adjustment layers with exposure/highlights/shadows; Ruby/B&W/Edge overlay."),
    "E-018": (4, "native", "Luma range mask (From/To/smooth) selects tones; add local adjustments."),
    "E-019": (4, "native", "Linear gradient mask with feather and local MaskAdj."),
    "E-020": (4, "native", "Radial mask with center/size/rotation/feather and local adjustments."),
    "E-021": (2, "external-only", "No HDR bracket merge; merge/develop externally, then tone-map the merged image in Photograph."),
    "E-022": (4, "external-only", "No multi-image layers/compositing; blend exposures in an external editor."),
    "E-023": (2, "partial", "Global Highlights/Shadows/Exposure/curves and SDR export; no HDR output mastering."),
    "E-024": (2, "native", "Raise Exposure/Whites/Shadows and lift curve; high-key via local masks; avoid clipping."),
    "E-025": (2, "native", "Lower Exposure/Blacks, deepen Shadows/curve and vignette; masks for selective light."),
    "E-026": (7, "native", "Vignette in Finish (plus vigMid/vigRound/vigFeather in recipe); applied post-crop in fs-fin."),
    "E-027": (9, "native", "Non-destructive recipe, History, Snapshots, Virtual copies and Save sidecar (.vignette.json)."),
    "E-028": (8, "external-only", "Requires calibrated/profiled display; Photograph relies on OS color management and has no calibration tools."),
    "E-029": (3, "native", "Warmth (temp) and Tint sliders in Color tab; Pro eyedropper picks neutral."),
    "E-030": (3, "native", "Pro > Picker/eyedropper on a known neutral sets white balance; adjust Temp/Tint if needed."),
    "E-031": (3, "external-only", "No DCP/ICC camera input profile picker; FlashRaw RAW decode is fixed."),
    "E-032": (3, "external-only", "No chart profiling; build ColorChecker/DCP profiles in external software."),
    "E-033": (6, "native", "Pro > Colour > Colour mixer: 8 hue bands (Red..Magenta) with Hue/Saturation/Luminance."),
    "E-034": (3, "partial", "No Point Color sampler; approximate with Colour range mask (Lab+tolerance) + Hue/Saturation or HSL bands."),
    "E-035": (4, "native", "Layers: combine Colour range with Brush/Radial/Subject masks via Add/Intersect, then hue/saturation."),
    "E-036": (3, "partial", "No Selective Color CMYK sliders; approximate with 8-band HSL mixer and Colour range masks."),
    "E-037": (6, "native", "Vibrance and Saturation (Richness) sliders in Color tab."),
    "E-038": (3, "native", "Pro > Curve Red/Green/Blue channels correct tone-dependent casts."),
    "E-039": (3, "native", "Global Temp/Tint then local Brush/Radial masks with temp/tint per illumination zone."),
    "E-040": (3, "native", "Skin mask (Layers > Skin) with temp/tint/hue/saturation; refine with brush/edge controls."),
    "E-041": (6, "native", "Pro > Colour > Colour grading: Shadows/Midtones/Highlights wheels + Lum, Blending, Balance."),
    "E-042": (6, "external-only", "No .cube LUT import; use built-in Looks or apply a LUT externally after export."),
    "E-043": (6, "native", "HSL mixer + Colour grading + Teal Hour look; complementary warm/cool separation."),
    "E-044": (6, "native", "HSL mixer hue/saturation shifts and Looks unify neighboring hues."),
    "E-045": (8, "partial", "Copy & paste settings groups, Snapshots and Virtual copies; no multi-frame batch sync, paste per frame."),
    "E-046": (8, "partial", "Match a vibe reference matching adjusts light/color/grain statistically; no Photoshop Match Color."),
    "E-047": (9, "partial", "Internal high-precision pipeline but exports are 8-bit JPG/PNG/WebP; keep originals + sidecar as master."),
    "E-048": (9, "external-only", "No ICC profile selection/embedding; exports are untagged screen output. Convert externally for print/wide gamut."),
    "E-049": (3, "external-only", "No Assign/Convert Profile controls; Photograph assumes an sRGB-like display pipeline."),
    "E-050": (9, "external-only", "No printer/paper soft-proof; use an external color-managed app for print proofing."),
    "E-051": (6, "partial", "Mono Looks (Ashgrove/Cinder/Selenium/Noir) use fixed channel weights; no B&W filter mixer sliders."),
    "E-052": (3, "external-only", "No dual-illuminant DCP builder; external profiling required."),
    "E-053": (3, "external-only", "No vectorscope; use Pro histogram, eyedropper and Colour range mask to check skin hue."),
    "E-054": (3, "external-only", "No measured chromaticity/patch matching; external measurement or Match a vibe approximation."),
    "E-055": (6, "partial", "No RGB channel mixer; mono Looks approximate channel-weighted B&W conversion."),
    "E-056": (6, "native", "Luma range mask with saturation adjustment, or HSL mixer per band."),
    "E-057": (6, "partial", "No Gradient Map; emulate with RGB/R-G-B curves, Colour grading wheels or split-tone Looks."),
    "E-058": (5, "principle", "Decide what texture to keep before Heal/Clone (48-spot cap) and mask texture/clarity."),
    "E-059": (5, "native", "Pro > Heal tool: click a blemish to heal; spots stored in recipe (max 48)."),
    "E-060": (5, "partial", "Heal spots sample nearby texture with offset dx/dy and blend; click-based spots, not brush strokes."),
    "E-061": (5, "partial", "Pro > Clone tool places sampled spots (c:1 hard clone); click-based, no continuous clone strokes."),
    "E-062": (5, "partial", "No patch/selection-copy tool; combine Heal/Clone spots with local masks."),
    "E-063": (5, "native", "Small Brush masks with exposure/highlights/shadows; refine with texture/clarity; max 10 mask slots."),
    "E-064": (5, "native", "Broad feathered Radial/Brush masks with exposure and shadow/highlight adjustments."),
    "E-065": (5, "external-only", "No layer stack or frequency separation; use masked texture/clarity + Heal or an external editor."),
    "E-066": (5, "native", "Skin or Brush mask with temp/tint/hue/saturation and layer opacity."),
    "E-067": (5, "native", "Feathered Brush/Radial mask lifting shadows/exposure; reduce texture to soften."),
    "E-068": (5, "partial", "Heal spots plus reduced texture/clarity on brush masks; no partial-opacity healing blend."),
    "E-069": (5, "native", "Small Radial/Brush mask with clarity/texture/exposure/shadows on iris and catchlight."),
    "E-070": (5, "native", "Small Brush or Colour range mask with temp/tint/saturation on sclera."),
    "E-071": (5, "native", "Brush/Colour range mask with saturation, temp/tint and exposure on teeth."),
    "E-072": (5, "partial", "Heal/Clone spots and brush masks for pigment/edges; no fine texture brush replacement."),
    "E-073": (5, "partial", "Heal spots plus texture/clarity on a brush mask; no frequency separation."),
    "E-074": (5, "partial", "Clone/Heal spots for individual stray hairs; no brush-stroke removal."),
    "E-075": (5, "external-only", "No content-aware fill or hair synthesis; requires external retouching."),
    "E-076": (1, "external-only", "No Liquify/warp/body reshape; only crop, rotate/flip and perspective corrections."),
    "E-077": (8, "native", "Compare (Space or \\) and 100% zoom plus History check natural finish at delivery size."),
    "E-078": (5, "external-only", "Multi-layer high-end beauty pipeline unsupported; Photograph offers single-recipe masks + spots."),
    "E-079": (5, "external-only", "Photoshop Neural Filters not available; use Heal/Clone and masked texture/clarity."),
    "E-080": (5, "external-only", "PortraitPro not available; use skin/subject masks and Heal/Clone."),
    "E-081": (5, "external-only", "No scripting/panel automation; recipe JSON + CLI provide repeatable edits instead."),
    "E-082": (0, "principle", "Consent and approval are human decisions before editing; keep edits aligned with the brief."),
    "E-083": (0, "principle", "Check publication-market disclosure rules before retouching; not a software feature."),
    "E-084": (0, "principle", "Keep before/after truthful; do not misrepresent results with retouching or filters."),
    "E-085": (0, "principle", "Preserve documentary content; limit cleanup to dust/scratches and non-material corrections."),
    "E-086": (5, "external-only", "No Content-Aware Fill; use Heal/Clone spots or an external editor."),
    "E-087": (5, "external-only", "No Content-Aware Patch; use Clone spots with matching texture or an external editor."),
    "E-088": (5, "external-only", "No Remove tool; Heal/Clone spots handle small distractions only."),
    "E-089": (5, "external-only", "No generative fill; Photograph never invents pixels. Use an external tool only when allowed."),
    "E-090": (4, "native", "Layers > Subject or Object (click object) auto selection; refine edge and combine masks."),
    "E-091": (4, "native", "Layers > Sky auto mask with feather/refine edge."),
    "E-092": (4, "native", "Masks/adjustment layers live in recipe; invert, opacity, hide, bypass/solo, undoable History."),
    "E-093": (4, "native", "Mask edge shift/feather, Refine edge, and Ruby/B&W/Edge overlays for edge inspection."),
    "E-094": (4, "partial", "Subject mask + edge shift/feather/refine; no dedicated hair/fur matting algorithm."),
    "E-095": (4, "external-only", "No pen/vector paths; brush masks are 768x768 raster and edge-refined."),
    "E-096": (4, "partial", "No channels; approximate with Luma range or Colour range masks."),
    "E-097": (4, "native", "Luma range mask (From/To/smooth) acts as a Blend-If tonal selection."),
    "E-098": (4, "external-only", "No compositing/donor replacement; requires an external editor."),
    "E-099": (4, "external-only", "No sky replacement; use Sky mask for local adjustments only."),
    "E-100": (4, "external-only", "No compositing; match donor light/color externally."),
    "E-101": (4, "external-only", "No shadow reconstruction/compositing; external only."),
    "E-102": (4, "external-only", "No compositing/perspective matching of donors; external only."),
    "E-103": (4, "external-only", "No donor lens/texture matching; external compositing only."),
    "E-104": (4, "external-only", "No perspective-plane cloning; external only."),
    "E-105": (1, "partial", "Manual lensDist/lensVig and defringeP/defringeG fields in recipe/engine; no lens-profile database."),
    "E-106": (1, "partial", "Manual perspV/perspH sliders plus Straighten/auto-level; no guide-line Upright tool."),
    "E-107": (1, "native", "Crop/aspect, straighten angle, rotate/flip and perspective stored non-destructively in geo."),
    "E-108": (4, "external-only", "No focus stacking; external merge required."),
    "E-109": (1, "external-only", "No panorama stitching; external merge required."),
    "E-110": (4, "external-only", "No multi-exposure compositing; external editor required."),
    "E-111": (4, "external-only", "No window-pull compositing; external editor required."),
    "E-112": (4, "external-only", "No product lighting-pass compositing; external editor required."),
    "E-113": (7, "native", "Global Sharpen with Radius/Detail/Masking in Finish; apply early and modestly."),
    "E-114": (7, "native", "Subject mask with sharpen adjustment in Layers for selective creative sharpening."),
    "E-115": (9, "native", "Export Sharpness Off/Low/Standard/High applied at final export dimensions; separate exports per medium."),
    "E-116": (7, "native", "Noise reduction (nr) slider in Finish; per-mask noise reduction available."),
    "E-117": (7, "native", "Colour noise (nrColor) slider in Finish."),
    "E-118": (1, "partial", "Engine/recipe ca field shifts red/blue radially; no automatic lens-profile CA correction."),
    "E-119": (1, "partial", "Engine/recipe defringeP/defringeG purple/green defringe; no auto profile-driven correction."),
    "E-120": (9, "native", "Export size modes (full/MP/long edge) with high-quality resampling and tiled rendering."),
    "E-121": (9, "native", "Export sheet: JPG/PNG/WebP, quality, max file size/MP, Post/Story/Carousel presets, watermark, EXIF toggle."),
    "E-122": (9, "principle", "No PPI calculator; compute from export pixel dimensions and intended print size."),
    "E-123": (9, "external-only", "No ICC conversion/printer pipeline; handle print conversion externally."),
    "E-124": (9, "external-only", "No paper proofing; physical test prints are external."),
    "E-125": (9, "partial", "Export Keep EXIF switch and artist/copyright fields; no granular metadata field filtering."),
    "E-126": (9, "external-only", "Backups are outside the app; keep originals and .vignette.json sidecars in a 3-2-1 scheme."),
    "E-127": (9, "native", "Export JPG with quality and max file size; EXIF retained by default, GPS stripped in rebuild."),
    "E-128": (9, "external-only", "No TIFF export; PNG is the lossless option or use an external converter."),
    "E-129": (9, "external-only", "No PSD/layer export; recipe JSON + sidecar are the editable master."),
    "E-130": (9, "partial", "Opens HEIC/HEIF where the platform decoder supports it and exports JPG/PNG/WebP; original preserved."),
    "E-131": (9, "external-only", "No AVIF export; export WebP/JPEG or encode AVIF externally."),
    "E-132": (7, "partial", "Sharpen + Radius/Detail/Masking approximates unsharp mask; no threshold control."),
    "E-133": (7, "external-only", "No Smart Sharpen blur models; external editor required."),
    "E-134": (7, "external-only", "No high-pass layer/blend modes; external editor required."),
    "E-135": (7, "external-only", "No Richardson-Lucy deconvolution; external tool required."),
    "E-136": (7, "external-only", "No AI denoiser; use NR/nrColor or run AI denoise externally before importing."),
    "E-137": (9, "external-only", "No AI super-resolution; export resampling only, or upscale externally."),
    "E-138": (7, "partial", "No moire tool; local blur/texture masks can soften patterned areas."),
    "E-139": (9, "partial", "Internal pipeline is high precision; exports are 8-bit with no dither control."),
    "E-140": (4, "native", "Digital dodging via Brush/Radial mask exposure or highlights; darkroom printing is external."),
    "E-141": (4, "native", "Digital burning via masks with negative exposure or Vignette; darkroom printing is external."),
    "E-142": (2, "partial", "No darkroom; approximate split-grade contrast shaping with RGB curve/parametric splits."),
    "E-143": (6, "external-only", "Chemical toning is a darkroom process; Selenium look is only a digital stylistic analogue."),
    "E-144": (6, "native", "Mono Looks (Selenium etc.) plus Colour grading/Curve split tone for digital toning."),
    "E-145": (2, "principle", "Place tones with Exposure/curve/masks while reading the Pro histogram and clipping warnings."),
    "E-146": (6, "native", "28 built-in Looks (film stocks) with Look strength/Mood, grain, halation; Match a vibe reference."),
    "E-147": (7, "native", "Film grain + Grain size/roughness in Finish; inspect at export dimensions."),
    "E-148": (6, "native", "Cross Bath look plus RGB curves and Colour grading for cross-process color."),
    "E-149": (6, "native", "RGB curve lifted black point, Blacks slider and Faded looks (Paper Moon/Linen/Postcard)."),
    "E-150": (6, "native", "HSL mixer + three-way Colour grading + Cinematic looks (Teal Hour/Cyanite/Night)."),
    "E-151": (6, "partial", "Looks + Look strength/Mood as editable starting points; no profile/preset import-export."),
    "E-152": (4, "partial", "Blur BG adds subject mask + blur mask; no depth-map or bokeh-shape controls."),
    "E-153": (7, "partial", "Engine recipe motion/motionAngle directional blur exists (fs-fin); not exposed in the main UI."),
    "E-154": (6, "partial", "Engine recipe leak/leakType/leakRot/leakMode fields exist (fs-fin); not exposed in the main UI."),
    "E-155": (7, "native", "Halation and Bloom sliders in Finish; also baked into some Looks."),
    "E-156": (4, "external-only", "No layer compositing/double exposure; external editor required."),
    "E-157": (4, "native", "Sky/Subject/Skin/Object auto masks + Refine edge, brush add/subtract, overlay modes."),
    "E-158": (1, "external-only", "No generative expand; crop only within original pixels."),
    "E-159": (4, "external-only", "No depth-aware relighting; external AI tool required."),
    "E-160": (0, "partial", "No AI grouping/culling; use Filmstrip Pick/Reject/ratings and Compare/Survey views manually."),
    "E-161": (8, "principle", "Inspect with Compare and 100% zoom at output size; no AI-edit detection."),
    "E-162": (0, "principle", "Decide permitted edits and disclosure before editing; human/editorial policy."),
    "E-163": (9, "external-only", "No C2PA/Content Credentials signing; export preserves EXIF camera fields only."),
    "E-164": (0, "native", "Filmstrip Pick/Reject, 1-5 star ratings, Compare and Survey views for two-pass culling."),
    "E-165": (8, "partial", "Match a vibe reference + Snapshots + copy/paste settings; no saved custom preset library."),
    "E-166": (9, "native", "Library stores edits/ratings/thumbs by path; Save sidecar writes .vignette.json beside the original."),
    "E-167": (8, "partial", "Copy/paste crop/geometry groups + Virtual copies; no batch crop template sync."),
    "E-168": (5, "native", "Heal/Clone spots + Skin/Brush masks with texture/clarity and local tone."),
    "E-169": (5, "external-only", "No head swap/compositing from neighboring frames; external editor required."),
    "E-170": (8, "partial", "Per-folder library, Looks, copy/paste settings and Virtual copies; no multi-camera batch sync."),
    "E-171": (0, "partial", "Prioritize with Filmstrip Pick/Reject, Enhance/Three Versions and quick exports; no deadline tracker."),
    "E-172": (4, "native", "Develop RAW, global tone/color, then Sky mask + Linear/Brush masks for sky and foreground."),
    "E-173": (4, "external-only", "No background removal/replacement; Subject mask + Blur BG only."),
    "E-174": (3, "external-only", "No camera-profile/reference target workflow; approximate with Picker WB and Colour range masks."),
    "E-175": (9, "partial", "Export JPG/PNG/WebP with quality/max file size/MP and presets; marketplace specs checked manually."),
    "E-176": (6, "native", "Temp/Tint, HSL mixer, Vibrance, Texture/Clarity and Radial masks for food color/texture."),
    "E-177": (0, "external-only", "No tethering/layout/capture workflow; edit selects in Photograph after import."),
    "E-178": (4, "external-only", "Requires flash/ambient bracketing and compositing; external editor."),
    "E-179": (4, "external-only", "Requires multiple exposures/compositing; external editor."),
    "E-180": (7, "partial", "Filmstrip culling + NR/nrColor + Sharpen; no AI denoise."),
    "E-181": (9, "partial", "Pick/reject culling and fast export; no IPTC caption editor or FTP transmission."),
    "E-182": (4, "external-only", "No astronomical stacking/calibration; external tool required."),
    "E-183": (8, "partial", "Virtual copies, Snapshots, History and exports track revisions; no client proofing portal."),
    "E-184": (9, "native", "Export presets (Quick Save, Post, Story, Carousel, High-Res Print, Before/After, Replay) with format/size/quality/watermark/EXIF."),
    "E-185": (0, "principle", "Production planning metric; track timing externally using History steps as reference."),
    "E-186": (1, "principle", "Decide the focal point before cropping; guide the eye with crop and local masks."),
    "E-187": (8, "principle", "Capture-light quality judgment; respect existing shadow edges with contrast/clarity."),
    "E-188": (8, "principle", "Capture lighting direction; shape form with dodge/burn masks, not global contrast."),
    "E-189": (3, "native", "Use Temp/Tint and Picker for neutral accuracy, or keep a warm/cool cast intentionally for atmosphere."),
    "E-190": (6, "partial", "Golden Hour look plus Temp/Tint and HSL orange/blue shifts; capture timing external."),
    "E-191": (4, "partial", "Balance sky and practicals with Temp/Tint, shadows/highlights and linear/radial masks; bracketing external."),
    "E-192": (1, "principle", "Place subject with Crop/Aspect; no rule-of-thirds guide overlay in the current UI."),
    "E-193": (1, "principle", "Composition/crop guidance; use crop and perspective to strengthen existing lines."),
    "E-194": (1, "principle", "Composition/crop guidance; frame within frame comes from capture or crop."),
    "E-195": (1, "principle", "Use Crop/Aspect for symmetry; straighten and perspective sliders align axes."),
    "E-196": (1, "principle", "Composition judgment; crop and local masks balance visual weight."),
    "E-197": (1, "principle", "Use Crop/Aspect to preserve quiet space; no generative expansion."),
    "E-198": (1, "native", "Subject mask + Blur BG, local exposure/clarity and tone separation strengthen figure-ground."),
    "E-199": (1, "partial", "Crop + Heal/Clone spots remove distractions; no generative removal."),
    "E-200": (1, "partial", "Use masks with exposure/dehaze/blur to separate depth planes; depth originates at capture."),
    "E-201": (6, "principle", "Shape palette with HSL mixer, Colour grading, Vibrance/Saturation and Looks."),
    "E-202": (6, "principle", "Use colour deliberately for mood via Temp/Tint, HSL mixer and Looks; avoid fixed emotion claims."),
    "E-203": (2, "native", "Set global exposure/contrast then shape subject/background with masks and curves; read histogram."),
    "E-204": (0, "principle", "Capture-timing judgment; choose the best frame via Filmstrip Compare/Survey and ratings."),
    "E-205": (8, "principle", "Look for expression/posture in culling; edit to support emotion without inventing it."),
    "E-206": (8, "principle", "Evaluate story relationships in Survey/Compare; sequence/selection is human judgment."),
    "E-207": (8, "principle", "Capture/gaze choice; use crop and Compare to decide direct vs averted gaze presentation."),
    "E-208": (7, "native", "Sharpen/Radius/Detail/Masking plus Export Sharpness; inspect at output size."),
    "E-209": (8, "external-only", "Controlled preference tests/surveys happen outside Photograph; export variants and compare externally."),
    "E-210": (8, "external-only", "Eye-tracking hardware/software is not part of Photograph."),
    "E-211": (8, "principle", "Give viewers a readable focal path through crop, local light and restrained detail."),
    "E-212": (8, "principle", "Naturalness and preference are separate judgments; do not equate natural with better."),
    "E-213": (8, "principle", "Look for repetition across scales when cropping/composing; capture-dependent."),
    "E-214": (8, "principle", "Research context on the AVA dataset; not an editing control or universal beauty score."),
    "E-215": (8, "principle", "Research context on AADB attributes; not an editing control."),
    "E-216": (8, "principle", "Test composition/symbolism with the intended audience; cultural reading is context-dependent."),
    "E-217": (1, "principle", "Golden ratio is an optional crop guide, not a law; use Crop/Aspect and compare variants."),
}


def fail(message, code=2):
    print(f"error: {message}", file=sys.stderr)
    sys.exit(code)


def emit_json(data):
    print(json.dumps(data, ensure_ascii=False, indent=2))


def extract_global_flags(argv):
    json_mode = False
    db_override = None
    rest = []
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--":
            rest.append("--")
            rest.extend(argv[i + 1:])
            break
        if arg == "--json":
            json_mode = True
        elif arg == "--db":
            if i + 1 >= len(argv):
                fail("--db requires a path")
            db_override = argv[i + 1]
            i += 1
        elif arg.startswith("--db="):
            db_override = arg.split("=", 1)[1]
        else:
            rest.append(arg)
        i += 1
    return rest, json_mode, db_override


def open_db(db_path):
    path = Path(db_path).expanduser()
    if not path.is_file():
        fail(f"Knowledge base database not found: {path}")
    try:
        uri = path.resolve().as_uri() + "?mode=ro"
        conn = sqlite3.connect(uri, uri=True)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA query_only = ON")
        conn.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone()
        return conn
    except sqlite3.Error as exc:
        fail(f"Could not open database {path}: {exc}")


def normalize_entry_id(raw):
    text = raw.strip().upper()
    match = re.fullmatch(r"(?:E-?)?(\d{1,4})", text)
    if not match:
        return None
    number = int(match.group(1))
    return f"E-{number:03d}"


def normalize_topic_id(raw):
    text = raw.strip().upper()
    match = re.fullmatch(r"(?:T-?)?(\d{1,4})", text)
    if not match:
        return None
    number = int(match.group(1))
    return f"T-{number:03d}"


def topic_names(conn):
    return {row["id"]: row["name"] for row in conn.execute("SELECT id, name FROM topics ORDER BY id")}


def load_entry(conn, entry_id, names):
    row = conn.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()
    if row is None:
        return None
    topics = [{"id": tid, "name": names.get(tid, "")} for tid in json.loads(row["topics"])]
    steps = [
        {"step_no": step["step_no"], "text": step["text"]}
        for step in conn.execute(
            "SELECT step_no, text FROM steps WHERE entry_id = ? ORDER BY step_no",
            (entry_id,),
        )
    ]
    mistakes = [
        m["text"]
        for m in conn.execute(
            "SELECT text FROM mistakes WHERE entry_id = ? ORDER BY rowid", (entry_id,)
        )
    ]
    software = [
        {"program": s["program"], "tool": s["tool"]}
        for s in conn.execute(
            "SELECT program, tool FROM software WHERE entry_id = ? ORDER BY rowid",
            (entry_id,),
        )
    ]
    sources = [
        {
            "id": s["id"],
            "title": s["title"],
            "url": s["url"],
            "publisher": s["publisher"],
            "author": s["author"],
            "year": s["year"],
            "type": s["type"],
        }
        for s in conn.execute(
            """
            SELECT s.id, s.title, s.url, s.publisher, s.author, s.year, s.type
            FROM entry_sources es
            JOIN sources s ON s.id = es.source_id
            WHERE es.entry_id = ?
            ORDER BY s.id
            """,
            (entry_id,),
        )
    ]
    related = [
        r["text"]
        for r in conn.execute(
            "SELECT text FROM related WHERE entry_id = ? ORDER BY rowid", (entry_id,)
        )
    ]
    pass_num, support, note = MAPPING.get(
        entry_id, (9, "external-only", "No mapping recorded for this entry.")
    )
    return {
        "id": row["id"],
        "name": row["name"],
        "other_names": json.loads(row["other_names"]),
        "kind": row["kind"],
        "category": row["category"],
        "topics": topics,
        "level": row["level"],
        "evidence": row["evidence"],
        "evidence_note": row["evidence_note"],
        "pass_num": pass_num,
        "pass_name": PASS_NAMES[pass_num],
        "support": support,
        "photograph_note": note,
        "summary": row["summary"],
        "why_it_works": row["why_it_works"],
        "when_to_use": row["when_to_use"],
        "settings": row["settings"],
        "steps": steps,
        "common_mistakes": mistakes,
        "software": software,
        "sources": sources,
        "related": related,
    }


def cmd_stats(conn, as_json):
    counts = {
        "topics": conn.execute("SELECT COUNT(*) FROM topics").fetchone()[0],
        "entries": conn.execute("SELECT COUNT(*) FROM entries").fetchone()[0],
        "methods": conn.execute(
            "SELECT COUNT(*) FROM entries WHERE kind = 'method'"
        ).fetchone()[0],
        "principles": conn.execute(
            "SELECT COUNT(*) FROM entries WHERE kind = 'principle'"
        ).fetchone()[0],
        "workflows": conn.execute(
            "SELECT COUNT(*) FROM entries WHERE kind = 'workflow'"
        ).fetchone()[0],
        "steps": conn.execute("SELECT COUNT(*) FROM steps").fetchone()[0],
        "mistakes": conn.execute("SELECT COUNT(*) FROM mistakes").fetchone()[0],
        "sources": conn.execute("SELECT COUNT(*) FROM sources").fetchone()[0],
        "gaps": sum(
            len(json.loads(row["gaps"]))
            for row in conn.execute("SELECT gaps FROM topics")
        ),
    }
    db_ids = {
        row["id"] for row in conn.execute("SELECT id FROM entries ORDER BY id")
    }
    mapped_ids = set(MAPPING)
    unmapped = sorted(db_ids - mapped_ids)
    unknown = sorted(mapped_ids - db_ids)

    by_pass = {str(p): 0 for p in range(10)}
    by_support = {level: 0 for level in SUPPORT_LEVELS}
    for entry_id in sorted(db_ids):
        pass_num, support, _ = MAPPING[entry_id]
        by_pass[str(pass_num)] += 1
        by_support[support] += 1

    mismatches = {
        key: {"expected": expected, "actual": counts[key]}
        for key, expected in EXPECTED_COUNTS.items()
        if counts[key] != expected
    }
    verified = not mismatches and not unmapped and not unknown
    payload = {
        "verified": verified,
        "counts": counts,
        "expected": EXPECTED_COUNTS,
        "mismatches": mismatches,
        "by_pass": by_pass,
        "by_pass_names": {str(k): v for k, v in PASS_NAMES.items()},
        "by_support": by_support,
        "mapping": {
            "mapped": len(mapped_ids & db_ids),
            "unmapped": unmapped,
            "unknown": unknown,
        },
    }
    if as_json:
        emit_json(payload)
    else:
        print("Knowledge base verification")
        print(f"  Database: {conn.execute('PRAGMA database_list').fetchone()['file']}")
        print("  Table counts:")
        for key in (
            "topics",
            "entries",
            "methods",
            "principles",
            "workflows",
            "steps",
            "mistakes",
            "sources",
            "gaps",
        ):
            mark = "ok" if counts[key] == EXPECTED_COUNTS[key] else "MISMATCH"
            print(f"    {key:<11} {counts[key]:>5}  (expected {EXPECTED_COUNTS[key]})  [{mark}]")
        print("  Entries by pass:")
        for p in range(10):
            print(f"    Pass {p} — {PASS_NAMES[p]}: {by_pass[str(p)]}")
        print("  Entries by Photograph support:")
        for level in SUPPORT_LEVELS:
            print(f"    {level:<13} {by_support[level]}")
        print(
            f"  Mapping coverage: {len(mapped_ids & db_ids)}/{len(db_ids)} mapped, "
            f"{len(unmapped)} unmapped, {len(unknown)} unknown"
        )
        if unmapped:
            print(f"    Unmapped IDs: {', '.join(unmapped)}")
        if unknown:
            print(f"    Unknown mapped IDs: {', '.join(unknown)}")
        print(f"  Status: {'VERIFIED' if verified else 'FAILED'}")
    if not verified:
        sys.exit(1)


def cmd_topics(conn, as_json):
    rows = conn.execute("SELECT id, name, gaps FROM topics ORDER BY id").fetchall()
    entries = [
        json.loads(r["topics"]) for r in conn.execute("SELECT topics FROM entries")
    ]
    topics = []
    for row in rows:
        gaps = json.loads(row["gaps"])
        entry_count = sum(1 for tids in entries if row["id"] in tids)
        topics.append(
            {
                "id": row["id"],
                "name": row["name"],
                "entry_count": entry_count,
                "gap_count": len(gaps),
            }
        )
    if as_json:
        emit_json(topics)
    else:
        for topic in topics:
            print(
                f"{topic['id']}  {topic['name']} — "
                f"{topic['entry_count']} entries, {topic['gap_count']} gaps"
            )


def cmd_gaps(conn, topic_arg, as_json):
    rows = conn.execute("SELECT id, name, gaps FROM topics ORDER BY id").fetchall()
    if topic_arg:
        tid = normalize_topic_id(topic_arg)
        if tid is None:
            fail(f"Invalid topic ID: {topic_arg} (expected T-001..T-008)")
        rows = [r for r in rows if r["id"] == tid]
        if not rows:
            fail(f"Unknown topic ID: {topic_arg} (expected T-001..T-008)")
    payload = [
        {
            "topic_id": row["id"],
            "topic_name": row["name"],
            "gaps": json.loads(row["gaps"]),
        }
        for row in rows
    ]
    if as_json:
        emit_json(payload)
    else:
        for item in payload:
            print(f"{item['topic_id']} — {item['topic_name']}")
            for index, gap in enumerate(item["gaps"], 1):
                print(f"  {index}. {gap}")
            print()


def format_entry_text(entry):
    lines = []
    lines.append(f"{entry['id']} — {entry['name']}")
    lines.append(
        f"Kind: {entry['kind']} | Category: {entry['category']} | Level: {entry['level']}"
    )
    if entry["other_names"]:
        lines.append(f"Other names: {', '.join(entry['other_names'])}")
    topic_text = ", ".join(f"{t['id']} {t['name']}" for t in entry["topics"])
    lines.append(f"Topics: {topic_text}")
    evidence_line = f"Evidence: {entry['evidence']}"
    if entry["evidence_note"]:
        evidence_line += f" — {entry['evidence_note']}"
    lines.append(evidence_line)
    lines.append(f"Iterative pass: {entry['pass_num']} — {entry['pass_name']}")
    lines.append(f"Photograph support: {entry['support']} — {entry['photograph_note']}")
    lines.append("")
    lines.append(f"Summary: {entry['summary']}")
    lines.append(f"Why it works: {entry['why_it_works']}")
    lines.append(f"When to use: {entry['when_to_use']}")
    lines.append(f"Settings: {entry['settings']}")
    lines.append("")
    lines.append("Steps:")
    for step in entry["steps"]:
        lines.append(f"  {step['step_no']}. {step['text']}")
    lines.append("")
    lines.append("Common mistakes:")
    for mistake in entry["common_mistakes"]:
        lines.append(f"  - {mistake}")
    lines.append("")
    if entry["software"]:
        lines.append("Software references:")
        for item in entry["software"]:
            tool = f" — {item['tool']}" if item["tool"] else ""
            lines.append(f"  - {item['program']}{tool}")
        lines.append("")
    lines.append("Cited sources:")
    for source in entry["sources"]:
        bits = [source["title"]]
        meta = []
        if source["author"]:
            meta.append(source["author"])
        if source["publisher"]:
            meta.append(source["publisher"])
        if source["year"]:
            meta.append(source["year"])
        if source["type"]:
            meta.append(source["type"])
        if meta:
            bits.append("(" + ", ".join(meta) + ")")
        lines.append(f"  - [{source['id']}] " + " ".join(bits))
        lines.append(f"    {source['url']}")
    if entry["related"]:
        lines.append("")
        lines.append("Related:")
        for item in entry["related"]:
            lines.append(f"  - {item}")
    return "\n".join(lines)


def cmd_entry(conn, raw_ids, as_json):
    names = topic_names(conn)
    normalized = []
    invalid = []
    for raw in raw_ids:
        eid = normalize_entry_id(raw)
        if eid is None:
            invalid.append(raw)
        else:
            normalized.append((raw, eid))
    if invalid:
        fail(f"Invalid entry ID(s): {', '.join(invalid)} (expected E-001..E-217 or a number like 41)")
    entries = []
    missing = []
    for raw, eid in normalized:
        entry = load_entry(conn, eid, names)
        if entry is None:
            missing.append(f"{raw} (normalized {eid})")
        else:
            entries.append(entry)
    if missing:
        fail(f"Unknown entry ID(s): {', '.join(missing)}", code=1)
    if as_json:
        emit_json(entries)
    else:
        for index, entry in enumerate(entries):
            if index:
                print("\n" + "=" * 72 + "\n")
            print(format_entry_text(entry))


def cmd_search(conn, args, as_json):
    query = args.query.strip()
    if not query:
        fail("search query must not be empty")
    limit = args.limit
    if limit <= 0:
        fail("--limit must be a positive integer")
    tokens = [t for t in re.split(r"\s+", query.lower()) if t]
    topic_filter = None
    if args.topic:
        topic_filter = normalize_topic_id(args.topic)
        if topic_filter is None or topic_filter not in topic_names(conn):
            fail(f"Unknown topic: {args.topic} (expected T-001..T-008)")
    if args.support and args.support not in SUPPORT_LEVELS:
        fail(f"Invalid support level: {args.support}")
    names = topic_names(conn)
    rows = conn.execute("SELECT * FROM entries ORDER BY id").fetchall()
    steps_by_entry = {}
    for step in conn.execute("SELECT entry_id, text FROM steps ORDER BY entry_id, step_no"):
        steps_by_entry.setdefault(step["entry_id"], []).append(step["text"])
    mistakes_by_entry = {}
    for mistake in conn.execute("SELECT entry_id, text FROM mistakes ORDER BY entry_id, rowid"):
        mistakes_by_entry.setdefault(mistake["entry_id"], []).append(mistake["text"])

    results = []
    for row in rows:
        eid = row["id"]
        pass_num, support, note = MAPPING[eid]
        topics = json.loads(row["topics"])
        if args.kind and row["kind"] != args.kind:
            continue
        if topic_filter and topic_filter not in topics:
            continue
        if args.level and row["level"] != args.level:
            continue
        if args.support and support != args.support:
            continue
        other_names = json.loads(row["other_names"])
        name_text = row["name"].lower()
        other_text = " ".join(other_names).lower()
        category_text = row["category"].lower()
        summary_text = row["summary"].lower()
        fields = [
            (name_text, 10.0),
            (other_text, 8.0),
            (category_text, 4.0),
            (summary_text, 3.0),
            (row["why_it_works"].lower(), 2.0),
            (row["when_to_use"].lower(), 2.0),
            (row["settings"].lower(), 1.5),
            (" ".join(steps_by_entry.get(eid, [])).lower(), 1.5),
            (" ".join(mistakes_by_entry.get(eid, [])).lower(), 1.5),
        ]
        score = 0.0
        matched = 0
        for token in tokens:
            token_score = 0.0
            for text, weight in fields:
                count = text.count(token)
                if count:
                    token_score += weight * min(count, 3)
            if token_score > 0:
                matched += 1
                score += token_score
        if matched == 0:
            continue
        score *= (matched / len(tokens)) ** 2
        phrase = query.lower()
        if phrase in name_text:
            score += 30.0
        elif phrase in summary_text:
            score += 10.0
        elif phrase in other_text:
            score += 8.0
        results.append(
            {
                "score": round(score, 2),
                "id": eid,
                "name": row["name"],
                "kind": row["kind"],
                "category": row["category"],
                "level": row["level"],
                "pass_num": pass_num,
                "support": support,
                "photograph_note": note,
                "summary": row["summary"],
            }
        )
    results.sort(key=lambda item: (-item["score"], item["id"]))
    results = results[:limit]
    if as_json:
        emit_json({"query": query, "count": len(results), "results": results})
    else:
        if not results:
            print(f"No matches for '{query}'.")
            return
        print(f"Top {len(results)} match(es) for '{query}':\n")
        for index, item in enumerate(results, 1):
            print(
                f"{index:>2}. {item['id']} — {item['name']} "
                f"[{item['kind']} | {item['level']} | pass {item['pass_num']} | {item['support']}] "
                f"(score {item['score']})"
            )
            print(f"    {item['summary']}")


def entries_for_pass(conn, pass_num, support_filter=None):
    rows = conn.execute("SELECT id, name, kind, category, level FROM entries ORDER BY id").fetchall()
    selected = []
    for row in rows:
        mapped_pass, support, note = MAPPING[row["id"]]
        if mapped_pass != pass_num:
            continue
        if support_filter and support != support_filter:
            continue
        selected.append(
            {
                "id": row["id"],
                "name": row["name"],
                "kind": row["kind"],
                "category": row["category"],
                "level": row["level"],
                "support": support,
                "photograph_note": note,
            }
        )
    return selected


def cmd_pass(conn, args, as_json):
    if args.pass_num < 0 or args.pass_num > 9:
        fail("pass number must be between 0 and 9")
    if args.limit <= 0:
        fail("--limit must be a positive integer")
    if args.support and args.support not in SUPPORT_LEVELS:
        fail(f"Invalid support level: {args.support}")
    selected = entries_for_pass(conn, args.pass_num, args.support)
    total = len(selected)
    selected = selected[: args.limit]
    pass_name = PASS_NAMES[args.pass_num]

    if args.mistakes_only:
        seen = {}
        order = []
        for entry in selected:
            for row in conn.execute(
                "SELECT text FROM mistakes WHERE entry_id = ? ORDER BY rowid",
                (entry["id"],),
            ):
                key = re.sub(r"\s+", " ", row["text"].strip()).lower()
                if key not in seen:
                    seen[key] = {"text": row["text"].strip(), "entries": []}
                    order.append(key)
                seen[key]["entries"].append({"id": entry["id"], "name": entry["name"]})
        mistakes = [seen[key] for key in order]
        payload = {
            "pass_num": args.pass_num,
            "pass_name": pass_name,
            "support_filter": args.support,
            "mistakes_only": True,
            "entries_total": total,
            "entries_considered": len(selected),
            "unique_mistakes": len(mistakes),
            "mistakes": mistakes,
        }
        if as_json:
            emit_json(payload)
        else:
            print(
                f"Pass {args.pass_num} — {pass_name}: "
                f"{len(mistakes)} unique mistake(s) across {len(selected)} of {total} entries\n"
            )
            for item in mistakes:
                ids = ", ".join(e["id"] for e in item["entries"])
                print(f"  - {item['text']}  [{ids}]")
        return

    payload = {
        "pass_num": args.pass_num,
        "pass_name": pass_name,
        "support_filter": args.support,
        "total": total,
        "count": len(selected),
        "entries": selected,
    }
    if as_json:
        emit_json(payload)
    else:
        print(
            f"Pass {args.pass_num} — {pass_name} "
            f"({len(selected)} of {total} entries"
            + (f", support={args.support}" if args.support else "")
            + ")\n"
        )
        for entry in selected:
            print(
                f"{entry['id']} — {entry['name']} "
                f"[{entry['kind']} | {entry['category']} | {entry['level']} | {entry['support']}]"
            )
            print(f"    {entry['photograph_note']}")


def cmd_mistakes(conn, args, as_json):
    if args.limit <= 0:
        fail("--limit must be a positive integer")
    if args.pass_num is not None and (args.pass_num < 0 or args.pass_num > 9):
        fail("--pass must be between 0 and 9")
    topic_filter = None
    if args.topic:
        topic_filter = normalize_topic_id(args.topic)
        if topic_filter is None or topic_filter not in topic_names(conn):
            fail(f"Unknown topic: {args.topic} (expected T-001..T-008)")
    category_filter = args.category.strip().lower() if args.category else None
    rows = conn.execute("SELECT id, name, category, topics FROM entries ORDER BY id").fetchall()
    results = []
    for row in rows:
        pass_num, support, _ = MAPPING[row["id"]]
        topics = json.loads(row["topics"])
        if topic_filter and topic_filter not in topics:
            continue
        if category_filter and row["category"].lower() != category_filter:
            continue
        if args.pass_num is not None and pass_num != args.pass_num:
            continue
        for mistake in conn.execute(
            "SELECT text FROM mistakes WHERE entry_id = ? ORDER BY rowid", (row["id"],)
        ):
            results.append(
                {
                    "entry_id": row["id"],
                    "entry_name": row["name"],
                    "category": row["category"],
                    "pass_num": pass_num,
                    "support": support,
                    "text": mistake["text"],
                }
            )
            if len(results) >= args.limit:
                break
        if len(results) >= args.limit:
            break
    if as_json:
        emit_json(results)
    else:
        if not results:
            print("No common mistakes matched the given filters.")
            return
        for item in results:
            print(
                f"{item['entry_id']} {item['entry_name']} "
                f"[pass {item['pass_num']} | {item['support']}]: {item['text']}"
            )


def build_parser():
    parser = argparse.ArgumentParser(
        prog="query_kb.py",
        description=(
            "Query the Photograph photo-editing Knowledge Base (SQLite). "
            "Use --json anywhere for machine-readable output and --db <path> to override the database."
        ),
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_stats = sub.add_parser("stats", help="Verify table counts and show pass/support breakdown")
    p_stats.set_defaults(func=cmd_stats)

    p_topics = sub.add_parser("topics", help="List all 8 topics with entry and gap counts")
    p_topics.set_defaults(func=cmd_topics)

    p_gaps = sub.add_parser("gaps", help="Show research gaps for one or all topics")
    p_gaps.add_argument("--topic", metavar="T-001..T-008", help="Limit to one topic")
    p_gaps.set_defaults(func=cmd_gaps)

    p_entry = sub.add_parser("entry", help="Show full details for one or more entries")
    p_entry.add_argument("ids", nargs="+", metavar="E-xxx", help="Entry IDs (E-041, e-041 or 41)")
    p_entry.set_defaults(func=cmd_entry)

    p_search = sub.add_parser("search", help="Ranked full-text search across entries")
    p_search.add_argument("query", help="Search query")
    p_search.add_argument("--kind", choices=("method", "principle", "workflow"))
    p_search.add_argument("--topic", metavar="T-001..T-008")
    p_search.add_argument("--level", choices=("beginner", "intermediate", "advanced"))
    p_search.add_argument("--support", choices=SUPPORT_LEVELS)
    p_search.add_argument("--limit", type=int, default=15)
    p_search.set_defaults(func=cmd_search)

    p_pass = sub.add_parser("pass", help="List entries (or common mistakes) for iterative Pass N")
    p_pass.add_argument("pass_num", type=int, metavar="N", help="Pass number 0..9")
    p_pass.add_argument("--mistakes-only", action="store_true", help="Print deduplicated common mistakes checklist")
    p_pass.add_argument("--support", choices=SUPPORT_LEVELS)
    p_pass.add_argument("--limit", type=int, default=50)
    p_pass.set_defaults(func=cmd_pass)

    p_mistakes = sub.add_parser("mistakes", help="List common mistakes with entry IDs for QA auditing")
    p_mistakes.add_argument("--topic", metavar="T-001..T-008")
    p_mistakes.add_argument("--category", metavar='"<cat>"')
    p_mistakes.add_argument("--pass", dest="pass_num", type=int, metavar="0..9")
    p_mistakes.add_argument("--limit", type=int, default=25)
    p_mistakes.set_defaults(func=cmd_mistakes)

    return parser


def main():
    argv, as_json, db_override = extract_global_flags(sys.argv[1:])
    parser = build_parser()
    if not argv:
        parser.print_help()
        sys.exit(0)
    args = parser.parse_args(argv)
    db_path = db_override or DEFAULT_DB
    conn = open_db(db_path)
    try:
        if args.command == "stats":
            cmd_stats(conn, as_json)
        elif args.command == "topics":
            cmd_topics(conn, as_json)
        elif args.command == "gaps":
            cmd_gaps(conn, args.topic, as_json)
        elif args.command == "entry":
            cmd_entry(conn, args.ids, as_json)
        elif args.command == "search":
            cmd_search(conn, args, as_json)
        elif args.command == "pass":
            cmd_pass(conn, args, as_json)
        elif args.command == "mistakes":
            cmd_mistakes(conn, args, as_json)
        else:
            fail(f"Unknown command: {args.command}")
    except sqlite3.Error as exc:
        fail(f"Database error: {exc}")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
