// Pure-Node recipe validation and sidecar saving. Validation derives its
// warnings from Photograph's own sanitizeRecipe() so it can never drift from
// the engine's clamping/truncation rules.
import fs from 'node:fs'
import path from 'node:path'
import {
  CliError,
  LABELS,
  MAX_MASKS,
  MAX_SIDECAR_BYTES,
  MAX_SPOTS,
  MASK_BYTES,
  MASK_RES,
  OWNED_REPLACE_APPS,
  OWNED_SIDECAR_APPS,
  isRecord,
  isSupportedPhoto,
  readTextFileCapped,
} from './common.mjs'

const SIDECAR_KEYS = ['app', 'v', 'recipe', 'rating', 'flag', 'label', 'saved']
const MASK_TYPES = new Set(['brush', 'linear', 'radial', 'sky', 'subject', 'lum', 'color', 'layer'])
const MASK_OPS = new Set(['add', 'sub', 'int'])
const MASK_ADJ_KEYS = [
  'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint',
  'hue', 'saturation', 'texture', 'clarity', 'dehaze', 'sharpen', 'noise', 'blur',
]
const BASE64_RX = /^[A-Za-z0-9+/]+={0,2}$/
const MASK_B64_LEN = Math.ceil(MASK_BYTES / 3) * 4

function fmtValue(value) {
  if (value === undefined) return 'undefined'
  let text
  try {
    text = JSON.stringify(value)
  } catch {
    text = String(value)
  }
  if (text === undefined) text = String(value)
  return text.length > 48 ? `${text.slice(0, 45)}…` : text
}

function sameArray(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (Array.isArray(a[i]) && Array.isArray(b[i])) {
      if (!sameArray(a[i], b[i])) return false
    } else if (a[i] !== b[i]) {
      return false
    }
  }
  return true
}

// Warn on every field present in the input that sanitizeRecipe changed, dropped
// or defaulted. Used for masks, spots, frame and text layers.
function diffPresent(raw, clean, prefix, warnings, options = {}) {
  const { skipKeys = new Set(), quiet = () => false } = options
  if (!isRecord(raw) || !isRecord(clean)) return
  for (const key of Object.keys(raw)) {
    if (skipKeys.has(key)) continue
    const rawVal = raw[key]
    const cleanVal = clean[key]
    const keyPath = `${prefix}.${key}`
    if (!Object.prototype.hasOwnProperty.call(clean, key)) {
      warnings.push(`${keyPath} ${fmtValue(rawVal)} ignored (unknown or unsupported field)`)
      continue
    }
    if (quiet(keyPath, rawVal, cleanVal)) continue
    if (isRecord(rawVal) && isRecord(cleanVal)) {
      diffPresent(rawVal, cleanVal, keyPath, warnings, options)
    } else if (Array.isArray(rawVal) && Array.isArray(cleanVal)) {
      if (rawVal.length > cleanVal.length) {
        warnings.push(`${keyPath} has ${rawVal.length} values — truncated to ${cleanVal.length}`)
      }
      const count = Math.min(rawVal.length, cleanVal.length)
      for (let i = 0; i < count; i++) {
        const a = rawVal[i]
        const b = cleanVal[i]
        if (Array.isArray(a) && Array.isArray(b)) {
          if (!sameArray(a, b)) warnings.push(`${keyPath}[${i}] normalized from ${fmtValue(a)} to ${fmtValue(b)}`)
        } else if (isRecord(a) && isRecord(b)) {
          diffPresent(a, b, `${keyPath}[${i}]`, warnings, options)
        } else if (a !== b) {
          warnings.push(`${keyPath}[${i}] normalized from ${fmtValue(a)} to ${fmtValue(b)}`)
        }
      }
    } else if (rawVal !== cleanVal) {
      warnings.push(`${keyPath} normalized from ${fmtValue(rawVal)} to ${fmtValue(cleanVal)}`)
    }
  }
}

// A raster is exactly 768x768 bytes = 589,824 bytes. That is divisible by 3, so
// canonical base64 has exactly 786,432 characters and no padding; checking the
// length avoids allocating/decoding ~589 KB per raster.
export function decodeRasterValid(value) {
  return (
    typeof value === 'string' &&
    value.length === MASK_B64_LEN &&
    BASE64_RX.test(value) &&
    !value.endsWith('=')
  )
}

function recipeWarnings(rawRecipe, clean, mod, warnings, sample) {
  const recipeKeys = new Set(Object.keys(sample))
  for (const key of Object.keys(rawRecipe)) {
    if (!recipeKeys.has(key)) warnings.push(`unknown recipe key "${key}" dropped`)
  }

  // Sliders
  const sliderKeys = Object.keys(sample).filter((k) => typeof sample[k] === 'number')
  for (const key of sliderKeys) {
    if (!(key in rawRecipe)) continue
    const rawVal = rawRecipe[key]
    const cleanVal = clean[key]
    if (rawVal === cleanVal) continue
    const [lo, hi] = mod.rangeOf(key)
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) {
      warnings.push(`slider "${key}" has invalid value ${fmtValue(rawVal)} — reset to ${fmtValue(cleanVal)}`)
    } else {
      warnings.push(`slider "${key}" clamped from ${rawVal} to ${cleanVal} (range ${lo}..${hi})`)
    }
  }

  // Look
  if ('look' in rawRecipe && rawRecipe.look !== clean.look) {
    warnings.push(`unknown look ${fmtValue(rawRecipe.look)} — reset to ${fmtValue(clean.look)}`)
  }

  // Curves
  if ('curve' in rawRecipe) {
    const rawCurve = rawRecipe.curve
    if (!isRecord(rawCurve)) {
      warnings.push('curve must be an object — reset to identity')
    } else {
      for (const ch of ['rgb', 'r', 'g', 'b']) {
        if (!(ch in rawCurve)) continue
        const raw = rawCurve[ch]
        const cleaned = clean.curve[ch]
        if (sameArray(raw, cleaned)) continue
        if (!Array.isArray(raw) || raw.length < 2 || raw.length > 12) {
          warnings.push(`curve.${ch} must have 2..12 points — reset to identity`)
          continue
        }
        let bad = false
        let clamped = false
        for (const pt of raw) {
          if (!Array.isArray(pt) || pt.length < 2) {
            bad = true
            break
          }
          for (let j = 0; j < 2; j++) {
            if (typeof pt[j] !== 'number' || !Number.isFinite(pt[j])) {
              bad = true
              break
            }
            if (pt[j] < 0 || pt[j] > 1) clamped = true
          }
          if (bad) break
        }
        if (bad) warnings.push(`curve.${ch} has invalid points — reset to identity`)
        else if (clamped) warnings.push(`curve.${ch} points were clamped to 0..1`)
        else warnings.push(`curve.${ch} points were sorted/spaced to at least 0.004 apart`)
      }
    }
  }

  // HSL
  if ('hsl' in rawRecipe) {
    const hsl = rawRecipe.hsl
    if (!Array.isArray(hsl)) {
      warnings.push('hsl must be an array of 8 bands — reset to neutral')
    } else {
      if (hsl.length > 8) warnings.push(`hsl has ${hsl.length} bands — extra bands dropped (max 8)`)
      for (let i = 0; i < Math.min(8, hsl.length); i++) {
        const band = hsl[i]
        if (!Array.isArray(band) || band.length < 3) {
          warnings.push(`hsl[${i}] is invalid — reset to [0,0,0]`)
          continue
        }
        for (let j = 0; j < 3; j++) {
          const n = band[j]
          if (typeof n !== 'number' || !Number.isFinite(n) || n < -100 || n > 100) {
            warnings.push(`hsl[${i}] values clamped to -100..100`)
            break
          }
        }
      }
    }
  }

  // Grade
  if ('grade' in rawRecipe) {
    const grade = rawRecipe.grade
    if (!isRecord(grade)) {
      warnings.push('grade must be an object — reset to neutral')
    } else {
      for (const zone of ['sh', 'mid', 'hi']) {
        if (!(zone in grade)) continue
        const arr = grade[zone]
        if (!Array.isArray(arr) || arr.length < 3 || arr.slice(0, 3).some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
          warnings.push(`grade.${zone} is invalid — reset/clamped`)
          continue
        }
        if (arr[0] !== clean.grade[zone][0]) {
          warnings.push(`grade.${zone} hue normalized to 0..360 (${arr[0]} → ${clean.grade[zone][0]})`)
        }
        if (arr[1] !== clean.grade[zone][1] || arr[2] !== clean.grade[zone][2]) {
          warnings.push(`grade.${zone} saturation/luminance clamped to range`)
        }
      }
      if ('blend' in grade && grade.blend !== clean.grade.blend) {
        warnings.push(`grade.blend clamped to 0..100 (${fmtValue(grade.blend)} → ${clean.grade.blend})`)
      }
      if ('balance' in grade && grade.balance !== clean.grade.balance) {
        warnings.push(`grade.balance clamped to -100..100 (${fmtValue(grade.balance)} → ${clean.grade.balance})`)
      }
    }
  }

  // Geometry
  if ('geo' in rawRecipe) {
    const geo = rawRecipe.geo
    if (!isRecord(geo)) {
      warnings.push('geo must be an object — reset to defaults')
    } else {
      if ('crop' in geo && !sameArray(geo.crop, clean.geo.crop)) {
        const crop = geo.crop
        if (!Array.isArray(crop) || crop.length !== 4 || crop.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
          warnings.push('geo.crop must be [x,y,w,h] — reset/clamped')
        } else {
          warnings.push('geo.crop was clamped to a valid crop rectangle')
        }
      }
      if ('angle' in geo && geo.angle !== clean.geo.angle) warnings.push('geo.angle clamped to -45..45')
      if ('rot' in geo && geo.rot !== clean.geo.rot) {
        warnings.push(`geo.rot normalized to 0..3 quarter turns (${fmtValue(geo.rot)} → ${clean.geo.rot})`)
      }
      if ('perspV' in geo && geo.perspV !== clean.geo.perspV) warnings.push('geo.perspV clamped to -100..100')
      if ('perspH' in geo && geo.perspH !== clean.geo.perspH) warnings.push('geo.perspH clamped to -100..100')
      if ('aspect' in geo && geo.aspect !== clean.geo.aspect) {
        warnings.push(`unknown geo.aspect ${fmtValue(geo.aspect)} — reset to ${fmtValue(clean.geo.aspect)}`)
      }
      for (const key of ['flipH', 'flipV']) {
        if (key in geo && geo[key] !== clean.geo[key]) {
          warnings.push(`geo.${key} coerced to ${clean.geo[key]}`)
        }
      }
    }
  }

  // Masks
  if ('masks' in rawRecipe) {
    const masks = rawRecipe.masks
    if (!Array.isArray(masks)) {
      warnings.push('masks must be an array — reset to no masks')
    } else {
      if (masks.length > MAX_MASKS) warnings.push(`masks has ${masks.length} entries — truncated to ${MAX_MASKS} (MAX_MASKS)`)
      let cleanIndex = 0
      for (let i = 0; i < Math.min(masks.length, MAX_MASKS); i++) {
        const m = masks[i]
        if (!isRecord(m) || typeof m.type !== 'string' || !MASK_TYPES.has(m.type)) {
          warnings.push(`mask[${i}] is invalid and was dropped`)
          continue
        }
        const c = clean.masks[cleanIndex++]
        if (!c) continue
        for (const field of ['raster', 'base']) {
          if (!(field in m)) continue
          if (!decodeRasterValid(m[field])) {
            warnings.push(
              `mask[${i}].${field} is invalid (expected base64 of ${MASK_RES}x${MASK_RES} = ${MASK_BYTES} bytes) — ${field} dropped`,
            )
          }
        }
        if ('op' in m && !MASK_OPS.has(m.op)) {
          warnings.push(`mask[${i}].op ${fmtValue(m.op)} is invalid — ignored`)
        }
        if (isRecord(m.adj)) {
          for (const key of Object.keys(m.adj)) {
            if (!MASK_ADJ_KEYS.includes(key)) {
              warnings.push(`mask[${i}].adj.${key} ignored (unknown or unsupported field)`)
            }
          }
        }
        diffPresent(m, c, `mask[${i}]`, warnings, {
          skipKeys: new Set(['raster', 'base', 'op']),
        })
      }
    }
  }

  // Spots
  if ('spots' in rawRecipe) {
    const spots = rawRecipe.spots
    if (!Array.isArray(spots)) {
      warnings.push('spots must be an array — reset to none')
    } else {
      if (spots.length > MAX_SPOTS) warnings.push(`spots has ${spots.length} entries — truncated to ${MAX_SPOTS} (MAX_SPOTS)`)
      let cleanIndex = 0
      for (let i = 0; i < Math.min(spots.length, MAX_SPOTS); i++) {
        const s = spots[i]
        if (!isRecord(s)) {
          warnings.push(`spots[${i}] is invalid and was dropped`)
          continue
        }
        const c = clean.spots[cleanIndex++]
        if (!c) continue
        diffPresent(s, c, `spots[${i}]`, warnings)
      }
    }
  }

  // Frame
  if ('frame' in rawRecipe) {
    const frame = rawRecipe.frame
    if (!isRecord(frame)) {
      warnings.push('frame must be an object — reset to defaults')
    } else {
      diffPresent(frame, clean.frame, 'frame', warnings, {
        quiet: (keyPath, rawVal, cleanVal) =>
          keyPath === 'frame.color' && typeof rawVal === 'string' && rawVal.toLowerCase() === cleanVal,
      })
    }
  }

  // Text layers
  if ('text' in rawRecipe) {
    const layers = rawRecipe.text
    if (!Array.isArray(layers)) {
      warnings.push('text must be an array — reset to none')
    } else {
      if (layers.length > 4) warnings.push(`text has ${layers.length} layers — truncated to 4`)
      let cleanIndex = 0
      for (let i = 0; i < Math.min(layers.length, 4); i++) {
        const layer = layers[i]
        if (!isRecord(layer) || typeof layer.t !== 'string') {
          warnings.push(`text[${i}] is invalid and was dropped`)
          continue
        }
        const c = clean.text[cleanIndex++]
        if (!c) continue
        diffPresent(layer, c, `text[${i}]`, warnings, {
          quiet: (keyPath, rawVal, cleanVal) =>
            keyPath.endsWith('.color') && typeof rawVal === 'string' && rawVal.toLowerCase() === cleanVal,
        })
      }
    }
  }
}

export function validateRecipeText(text, mod) {
  const warnings = []
  const errors = []
  if (typeof text !== 'string') {
    return { valid: false, format: null, errors: ['File could not be read as text.'], warnings, summary: null }
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_SIDECAR_BYTES) {
    return { valid: false, format: null, errors: ['Sidecar data exceeds the 24 MB limit.'], warnings, summary: null }
  }
  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return { valid: false, format: null, errors: [`Invalid JSON: ${error.message}`], warnings, summary: null }
  }
  if (!isRecord(raw)) {
    return { valid: false, format: null, errors: ['Top-level JSON value must be an object.'], warnings, summary: null }
  }

  let format
  let rawRecipe = null
  let parsed = null
  if ('recipe' in raw) {
    format = raw.v === 1 ? 'sidecar-v1' : 'sidecar-v2'
    for (const key of Object.keys(raw)) {
      if (!SIDECAR_KEYS.includes(key)) warnings.push(`unknown sidecar key "${key}" dropped`)
    }
    if (!('app' in raw)) warnings.push('sidecar is missing its "app" ownership marker')
    else if (typeof raw.app !== 'string' || !OWNED_SIDECAR_APPS.has(raw.app.toLowerCase())) {
      errors.push(`sidecar app ${JSON.stringify(raw.app)} is not owned by Photograph`)
    }
    if (!('v' in raw)) warnings.push('sidecar is missing its "v" version (expected 2)')
    else if (raw.v !== 1 && raw.v !== 2) errors.push(`sidecar v must be 1 or 2 (got ${JSON.stringify(raw.v)})`)
    if (!isRecord(raw.recipe)) errors.push('sidecar "recipe" must be an object')
    else rawRecipe = raw.recipe
    if (errors.length === 0) {
      parsed = mod.tryParseSidecar(text)
      if (!parsed) errors.push('Sidecar could not be parsed by Photograph (invalid wrapper or recipe).')
    }
  } else {
    format = 'bare-recipe'
    rawRecipe = raw
    parsed = { recipe: mod.sanitizeRecipe(raw), rating: 0, flag: 0, label: '' }
  }

  const sample = mod.newRecipe()
  if (rawRecipe && isRecord(rawRecipe)) {
    const clean = mod.sanitizeRecipe(rawRecipe)
    recipeWarnings(rawRecipe, clean, mod, warnings, sample)
  }

  if (format !== 'bare-recipe') {
    if ('rating' in raw && (typeof raw.rating !== 'number' || !Number.isFinite(raw.rating) || raw.rating < 0 || raw.rating > 5)) {
      warnings.push('rating clamped/reset to 0..5')
    }
    if ('flag' in raw && raw.flag !== 1 && raw.flag !== -1 && raw.flag !== 0) warnings.push('flag must be 1, -1, or 0 — reset to 0')
    if ('label' in raw && !LABELS.includes(raw.label)) warnings.push('label invalid — reset to ""')
  }

  let summary = null
  if (parsed) {
    const recipe = parsed.recipe
    const activeSliders = {}
    for (const key of Object.keys(sample)) {
      if (typeof sample[key] !== 'number') continue
      if (recipe[key] !== sample[key]) activeSliders[key] = recipe[key]
    }
    summary = {
      activeSliders,
      look: recipe.look,
      lookAmt: recipe.lookAmt,
      masks: recipe.masks.length,
      spots: recipe.spots.length,
      crop: recipe.geo.crop,
      geo: {
        angle: recipe.geo.angle,
        rot: recipe.geo.rot,
        flipH: recipe.geo.flipH,
        flipV: recipe.geo.flipV,
        aspect: recipe.geo.aspect,
      },
      frame: recipe.frame.style,
      text: recipe.text.length,
      maskDetails: recipe.masks.map((m, i) => ({
        index: i,
        type: m.type,
        name: m.name ?? null,
        hasRaster: !!m.raster,
        hasBase: !!m.base,
        refined: !!m.refined,
        ...(m.op ? { op: m.op } : {}),
      })),
      ...(format !== 'bare-recipe' ? { rating: parsed.rating, flag: parsed.flag, label: parsed.label } : {}),
    }
  }

  return { valid: errors.length === 0, format, errors, warnings, summary }
}

// ---------------------------------------------------------------------------
// save-sidecar (mirrors src-tauri/src/library.rs)
// ---------------------------------------------------------------------------

function normalizeRecipeForSave(raw, mod) {
  if (!isRecord(raw)) throw new CliError('Recipe file must contain a JSON object.')
  if ('recipe' in raw) {
    const parsed = mod.tryParseSidecar(JSON.stringify(raw))
    if (!parsed) {
      throw new CliError('Recipe file is not a valid Photograph sidecar (expected owned app, v 1 or 2, and a recipe object).')
    }
    return parsed
  }
  return {
    recipe: mod.sanitizeRecipe(raw),
    rating: typeof raw.rating === 'number' && Number.isFinite(raw.rating) ? Math.min(5, Math.max(0, Math.round(raw.rating))) : 0,
    flag: raw.flag === 1 ? 1 : raw.flag === -1 ? -1 : 0,
    label: typeof raw.label === 'string' && LABELS.includes(raw.label) ? raw.label : '',
  }
}

function existingOwnedSidecarText(target) {
  let st
  try {
    st = fs.lstatSync(target)
  } catch {
    throw new CliError('Could not inspect the existing sidecar.')
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new CliError('Refusing to replace an existing sidecar that is not a regular file.')
  }
  if (st.size > MAX_SIDECAR_BYTES) {
    throw new CliError('Refusing to replace an existing sidecar that exceeds the 24 MB limit.')
  }
  let text
  try {
    const fd = fs.openSync(target, 'r')
    try {
      const fst = fs.fstatSync(fd)
      if (!fst.isFile()) throw new CliError('Refusing to replace an existing sidecar that is not a regular file.')
      if (fst.size > MAX_SIDECAR_BYTES) throw new CliError('Refusing to replace an existing sidecar that exceeds the 24 MB limit.')
      const buf = Buffer.allocUnsafe(fst.size)
      let offset = 0
      while (offset < fst.size) {
        const n = fs.readSync(fd, buf, offset, fst.size - offset, offset)
        if (n <= 0) break
        offset += n
      }
      text = buf.subarray(0, offset).toString('utf8')
    } finally {
      fs.closeSync(fd)
    }
  } catch (error) {
    if (error instanceof CliError) throw error
    throw new CliError(`Refusing to replace the existing sidecar: ${error.message}`)
  }
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw new CliError('Refusing to replace an unrecognized sidecar: Sidecar data is not valid JSON.')
  }
  if (!isRecord(value)) throw new CliError('Refusing to replace an unrecognized sidecar: Sidecar data must be a JSON object.')
  if (typeof value.app !== 'string') throw new CliError('Refusing to replace an unrecognized sidecar: Sidecar data is missing its app identifier.')
  if (!OWNED_REPLACE_APPS.has(value.app.toLowerCase())) {
    throw new CliError('Refusing to replace an unrecognized sidecar: Sidecar data is not owned by Photograph.')
  }
  if (!(value.v === 1 || value.v === 2) || !isRecord(value.recipe)) {
    throw new CliError('Refusing to replace an unrecognized sidecar: Unknown or incomplete sidecar. Existing data was not changed.')
  }
  return text
}

function writeTempSidecar(target, sidecarText) {
  const dir = path.dirname(target)
  const base = path.basename(target)
  let tmpPath = null
  let fd = null
  for (let i = 0; i < 64; i++) {
    const candidate = path.join(dir, `.${base}.tmp-${process.pid}-${i}-${Date.now()}`)
    try {
      fd = fs.openSync(candidate, 'wx', 0o644)
      tmpPath = candidate
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw new CliError(`Could not create a temporary sidecar: ${error.message}`)
    }
  }
  if (!tmpPath || fd == null) throw new CliError('Could not create a unique temporary sidecar.')
  try {
    fs.writeFileSync(fd, sidecarText, 'utf8')
    fs.fsyncSync(fd)
  } catch (error) {
    try {
      fs.unlinkSync(tmpPath)
    } catch {
      // Best-effort cleanup.
    }
    throw new CliError(`Could not write temporary sidecar: ${error.message}`)
  } finally {
    fs.closeSync(fd)
  }
  return tmpPath
}

export function saveSidecar(photoArg, recipeFile, force, mod) {
  if (!photoArg) throw new CliError('save-sidecar requires a <photo> path.', 2)
  if (!recipeFile) throw new CliError('save-sidecar requires --recipe <file>.', 2)
  const rawPhoto = path.resolve(photoArg)
  if (!isSupportedPhoto(rawPhoto)) throw new CliError('Sidecars are only available for supported photo files.')
  let st
  try {
    st = fs.lstatSync(rawPhoto)
  } catch {
    throw new CliError(`Sidecars require an accessible regular photo, not a link or folder: ${rawPhoto}`)
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new CliError('Sidecars require an accessible regular photo, not a link or folder.')
  }
  let canonical
  try {
    canonical = fs.realpathSync(rawPhoto)
  } catch (error) {
    throw new CliError(`Could not resolve photo path: ${error.message}`)
  }
  if (!isSupportedPhoto(canonical)) throw new CliError('Sidecars are only available for supported photo files.')
  const cst = fs.lstatSync(canonical)
  if (cst.isSymbolicLink() || !cst.isFile()) {
    throw new CliError('Sidecars require an accessible regular photo, not a link or folder.')
  }
  const target = canonical + '.vignette.json'

  const text = readTextFileCapped(path.resolve(recipeFile), 'recipe file')
  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new CliError(`Recipe file is not valid JSON: ${error.message}`)
  }
  const edits = normalizeRecipeForSave(raw, mod)
  const sidecarText = mod.serializeSidecar(edits)
  const bytes = Buffer.byteLength(sidecarText, 'utf8')
  if (bytes > MAX_SIDECAR_BYTES) throw new CliError('Sidecar data exceeds the 24 MB limit.')

  let exists = true
  try {
    fs.lstatSync(target)
  } catch (error) {
    if (error.code === 'ENOENT') exists = false
    else throw new CliError(`Could not inspect sidecar: ${error.message}`)
  }
  let replaced = false
  let created = false
  if (!exists) {
    // Atomic create: write and fsync a temp file, then hard-link it into place.
    // link() fails with EEXIST if a concurrent writer won, so we never overwrite.
    let tmpPath = null
    try {
      tmpPath = writeTempSidecar(target, sidecarText)
      try {
        fs.linkSync(tmpPath, target)
        created = true
      } catch (error) {
        if (error.code === 'EEXIST') {
          exists = true
        } else if (error.code === 'EPERM' || error.code === 'ENOTSUP' || error.code === 'EXDEV') {
          let fd
          try {
            fd = fs.openSync(target, 'wx', 0o644)
          } catch (openError) {
            if (openError.code === 'EEXIST') {
              exists = true
            } else {
              throw new CliError(`Could not create sidecar: ${openError.message}`)
            }
          }
          if (fd != null) {
            try {
              fs.writeFileSync(fd, sidecarText, 'utf8')
              fs.fsyncSync(fd)
            } finally {
              fs.closeSync(fd)
            }
            created = true
          }
        } else {
          throw new CliError(`Could not create sidecar: ${error.message}`)
        }
      }
    } catch (error) {
      if (error instanceof CliError) throw error
      throw new CliError(`Could not create sidecar: ${error.message}`)
    } finally {
      if (tmpPath) {
        try {
          fs.unlinkSync(tmpPath)
        } catch {
          // Best-effort cleanup.
        }
      }
    }
  }
  if (!created && exists) {
    const previous = existingOwnedSidecarText(target)
    if (!force) {
      throw new CliError(`Sidecar already exists at ${target}. Re-run with --force to replace it.`)
    }
    const tmpPath = writeTempSidecar(target, sidecarText)
    try {
      const current = existingOwnedSidecarText(target)
      if (current !== previous) {
        throw new CliError('The sidecar changed while saving. Review the file before retrying.')
      }
      fs.renameSync(tmpPath, target)
      replaced = true
    } finally {
      try {
        fs.unlinkSync(tmpPath)
      } catch {
        // Renamed successfully or best-effort cleanup.
      }
    }
  }
  return { photo: canonical, sidecar: target, bytes, replaced }
}
