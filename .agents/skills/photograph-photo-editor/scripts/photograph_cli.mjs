#!/usr/bin/env node
// Photograph headless WebGL2 CLI: render, inspect, mask, match, validate, export & sidecars.
// Drives Photograph's real TypeScript WebGL2 engine via Vite + Playwright (WebKit first).
import fs from 'node:fs'
import path from 'node:path'

import {
  CliError,
  MAX_SIDECAR_BYTES,
  parseInteger,
  parseNumber,
  photoVersionKey,
  requirePhotoFile,
  requireRecipeFile,
  resolvePhotographDir,
  loadNodeSidecar,
} from './lib/common.mjs'
import {
  configureSession,
  runDaemon,
  runInBrowser,
  sessionCommand,
} from './lib/browser.mjs'
import { saveSidecar, validateRecipeText } from './lib/sidecar.mjs'

const VALUE_FLAGS = new Set([
  '--recipe', '--out-dir', '--long', '--photograph-dir', '--out', '--mask-overlay', '--crop-100',
  '--kind', '--point', '--edge-shift', '--edge-feather', '--op', '--group', '--name', '--out-recipe',
  '--overlay-out', '--fmt', '--q', '--sharp', '--target', '--layout', '--socket', '--token-file',
])
const BOOL_FLAGS = new Set([
  '--clip', '--pair', '--split', '--refine', '--masks', '--no-exif', '--no-frame', '--force',
  '--no-session', '--help', '-h',
])

const HELP = `Photograph Headless WebGL2 CLI — render, analyze, mask, validate, export & sidecars

Usage:
  photograph_cli.mjs <command> [arguments] [options]
  photograph_cli.mjs --help
  photograph_cli.mjs <command> --help

Global options:
  --photograph-dir <dir>   Photograph repository root (default: PHOTOGRAPH_DIR env, <skill>/.photograph-dir,
                           or walk up from this script looking for src/engine/gl/engine.ts)
  --no-session             Disable the auto-started persistent browser session for this command
  -h, --help               Show this help (or help for one command)

Session (automatic speed-up):
  Browser commands reuse an auto-started, token-authenticated, idle-exiting session daemon that keeps
  one Playwright browser/page and up to 3 decoded photos warm. The first call pays browser startup;
  later calls skip browser launch and re-decode (~0.2s per render instead of ~1.5s).
  photograph_cli.mjs session status|start|stop

Commands:
  1) inspect <photo> [--recipe <file>] [--out-dir <dir>] [--long 1280] [--masks]
       Decode RAW or bitmap through Photograph's engine. Reports original/preview size, computeStats,
       sceneGuess, autoLevel, focusScore, autoParams, exact per-channel RGB/luma clipping %, and
       (only with --masks) sky/subject/skin mask coverages. With --out-dir writes original.png
       (current render if --recipe given) and clipping.png.

  2) render <photo> --recipe <file> --out <preview.jpg> [--long 1280] [--clip]
       [--mask-overlay <idx:ruby|bw|outline>] [--pair] [--split] [--crop-100 <u,v[,size]>]
       Renders through EngineSession.renderGL (CPU fallback if WebGL2 unavailable). Writes PNG, JPEG
       or WebP (WebP only when the browser can encode it; WebKit returns a clear error). Prefer .jpg
       (q92) for iterative previews: ~5x faster and ~6x smaller than PNG. --clip overlays red
       highlights (any RGB >=253) and cyan shadows (any RGB <=2). --pair/--split compares against the
       neutral render keeping geo & spots. --crop-100 renders a true 1:1 native-pixel crop centered
       at normalized (u,v), default size 512. Prints JSON telemetry: width, height, glMode, rawActive,
       percentiles, meanLuma, clip, focusScore.

  3) auto-mask <photo> --recipe <file> --kind <sky|subject|skin|background|object>
       [--point <u,v>] [--refine] [--edge-shift <-50..50>] [--edge-feather <0..100>]
       [--op <add|sub|int>] [--group <headIdx>] [--name <label>]
       --out-recipe <file> [--overlay-out <mask.png>]
       Runs detectMask / selectObject(u,v) / refineMask / setMaskEdge. With --op and --group inserts the
       mask as a boolean layer component; otherwise appends a new layer head (max 10 masks).
       Writes a full Photograph v2 sidecar (base64 768x768 raster & base) and optional ruby overlay.

  4) match-vibe <ref-photo> <target-photo> [--recipe <file>] --out-recipe <file>
       Decodes both analysis grids, runs matchVibe(refGrid, targetGrid, currentRecipe) and writes a v2 sidecar.

  5) validate <recipe.json>
       Validates a sidecar (v1/v2) or bare recipe object in pure Node. Reports valid, format
       (sidecar-v1 | sidecar-v2 | bare-recipe), warnings (unknown keys, clamped/normalized values,
       truncated masks/spots, invalid mask rasters) and summary. Exits non-zero when unparseable or an
       invalid sidecar wrapper.

  6) export <photo> --recipe <file> --out <file> [--fmt jpg|png|webp] [--q 92] [--long <px>]
       [--sharp 0|1|2|3] [--target post|story] [--layout pair|split] [--no-exif] [--no-frame]
       Decodes full-resolution original and runs renderExport (tiled 1536px WebGL2, output sharpening,
       frames/text, social targets, privacy-safe EXIF). WebP requires a browser that can encode it
       (WebKit cannot; the command fails clearly instead of writing mislabeled bytes). Prints JSON:
       out, fmt, width, height, bytes.

  7) save-sidecar <photo> --recipe <file> [--force]
       Mirrors Photograph's library.rs safety rules: verifies <photo> is a regular non-symlink supported
       photo, validates/serializes a Photograph v2 sidecar to <photo>.vignette.json, refuses to follow
       symlinks or replace non-Photograph-owned files. New sidecars are created atomically. Requires
       --force to replace an existing valid Photograph sidecar. Never modifies <photo>.

Notes:
  * --recipe accepts either a full Photograph sidecar ({ app, v, recipe, ... }) or a bare recipe object.
  * All commands print pretty JSON to stdout; errors and diagnostics go to stderr.
`

function commandHelp(cmd) {
  const map = {
    inspect: `Usage: photograph_cli.mjs inspect <photo> [--recipe <file>] [--out-dir <dir>] [--long 1280] [--masks] [--photograph-dir <dir>]`,
    render: `Usage: photograph_cli.mjs render <photo> --recipe <file> --out <preview.jpg> [--long 1280] [--clip] [--mask-overlay <idx:ruby|bw|outline>] [--pair] [--split] [--crop-100 <u,v[,size]>] [--photograph-dir <dir>]`,
    'auto-mask': `Usage: photograph_cli.mjs auto-mask <photo> --recipe <file> --kind <sky|subject|skin|background|object> [--point <u,v>] [--refine] [--edge-shift <-50..50>] [--edge-feather <0..100>] [--op <add|sub|int>] [--group <headIdx>] [--name <label>] --out-recipe <file> [--overlay-out <mask.png>] [--photograph-dir <dir>]`,
    'match-vibe': `Usage: photograph_cli.mjs match-vibe <ref-photo> <target-photo> [--recipe <file>] --out-recipe <file> [--photograph-dir <dir>]`,
    validate: `Usage: photograph_cli.mjs validate <recipe.json> [--photograph-dir <dir>]`,
    export: `Usage: photograph_cli.mjs export <photo> --recipe <file> --out <file> [--fmt jpg|png|webp] [--q 92] [--long <px>] [--sharp 0|1|2|3] [--target post|story] [--layout pair|split] [--no-exif] [--no-frame] [--photograph-dir <dir>]`,
    'save-sidecar': `Usage: photograph_cli.mjs save-sidecar <photo> --recipe <file> [--force] [--photograph-dir <dir>]`,
    session: `Usage: photograph_cli.mjs session <status|start|stop> [--photograph-dir <dir>]`,
  }
  return map[cmd] || HELP
}

function parseArgs(argv) {
  const flags = {}
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      positional.push(...argv.slice(i + 1))
      break
    }
    if (arg.startsWith('-') && arg !== '-') {
      let name = arg
      let value
      const eq = arg.indexOf('=')
      if (eq > 0 && arg.startsWith('--')) {
        name = arg.slice(0, eq)
        value = arg.slice(eq + 1)
      }
      if (BOOL_FLAGS.has(name)) {
        if (value !== undefined) throw new CliError(`Flag ${name} does not take a value.`, 2)
        flags[name] = true
      } else if (VALUE_FLAGS.has(name)) {
        if (value === undefined) {
          if (i + 1 >= argv.length) throw new CliError(`Flag ${name} requires a value.`, 2)
          value = argv[++i]
        }
        flags[name] = value
      } else {
        throw new CliError(`Unknown flag: ${name}`, 2)
      }
    } else {
      positional.push(arg)
    }
  }
  return { flags, positional }
}

function printJson(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + '\n')
}

// ---------------------------------------------------------------------------
// command handlers
// ---------------------------------------------------------------------------

async function cmdInspect(flags, positional, photographDir) {
  const photo = requirePhotoFile(positional[0], 'photo')
  const recipe = flags['--recipe'] ? requireRecipeFile(flags['--recipe'], 'recipe') : null
  const outDir = flags['--out-dir'] ? path.resolve(flags['--out-dir']) : null
  if (outDir) fs.mkdirSync(outDir, { recursive: true })
  const long = parseNumber(flags['--long'], '--long', 1280)
  const args = {
    photoExt: path.extname(photo).slice(1),
    hasRecipe: !!recipe,
    long,
    masks: !!flags['--masks'],
    photoKey: photoVersionKey(photo),
    originalKey: outDir ? 'original' : null,
    clippingKey: outDir ? 'clipping' : null,
  }
  const uploadTargets = outDir
    ? { original: path.join(outDir, 'original.png'), clipping: path.join(outDir, 'clipping.png') }
    : {}
  const { result, written } = await runInBrowser({
    photographDir,
    statePaths: { photoPath: photo, recipePath: recipe },
    fnName: 'inspectPhoto',
    args,
    uploadTargets,
  })
  return {
    output: {
      photo,
      ...result,
      ...(outDir ? { outDir, outputs: written } : {}),
    },
  }
}

async function cmdRender(flags, positional, photographDir) {
  const photo = requirePhotoFile(positional[0], 'photo')
  const recipe = requireRecipeFile(flags['--recipe'], 'recipe')
  if (!flags['--out']) throw new CliError('render requires --out <preview.jpg>.', 2)
  if (flags['--pair'] && flags['--split']) throw new CliError('Choose either --pair or --split, not both.', 2)
  const outPath = path.resolve(flags['--out'])
  const ext = path.extname(outPath).toLowerCase()
  const outFormat = ext === '.jpg' || ext === '.jpeg' ? 'jpg' : ext === '.webp' ? 'webp' : 'png'
  let maskOverlay = null
  if (flags['--mask-overlay'] !== undefined) {
    const parts = String(flags['--mask-overlay']).split(':')
    if (parts.length !== 2) throw new CliError('--mask-overlay must be <idx:ruby|bw|outline>.', 2)
    const index = Number(parts[0])
    const mode = parts[1]
    if (!Number.isInteger(index) || index < 0) throw new CliError(`--mask-overlay index must be a non-negative integer (got "${parts[0]}").`, 2)
    if (!['ruby', 'bw', 'outline'].includes(mode)) throw new CliError(`--mask-overlay mode must be ruby, bw, or outline (got "${mode}").`, 2)
    maskOverlay = { index, mode }
  }
  let crop100 = null
  if (flags['--crop-100'] !== undefined) {
    const parts = String(flags['--crop-100']).split(',')
    if (parts.length < 2 || parts.length > 3) throw new CliError('--crop-100 must be <u,v[,size]>.', 2)
    const u = Number(parts[0])
    const v = Number(parts[1])
    const size = parts.length === 3 ? Number(parts[2]) : 512
    if (![u, v, size].every(Number.isFinite)) throw new CliError('--crop-100 values must be numbers.', 2)
    if (size <= 0) throw new CliError('--crop-100 size must be positive.', 2)
    crop100 = { u, v, size }
  }
  const pair = flags['--pair'] ? 'pair' : flags['--split'] ? 'split' : null
  const args = {
    photoExt: path.extname(photo).slice(1),
    hasRecipe: true,
    long: parseNumber(flags['--long'], '--long', 1280),
    clip: !!flags['--clip'],
    maskOverlay,
    pair,
    crop100,
    photoKey: crop100 ? null : photoVersionKey(photo),
    uploadKey: 'render',
    outFormat,
  }
  const { result, written } = await runInBrowser({
    photographDir,
    statePaths: { photoPath: photo, recipePath: recipe },
    fnName: 'renderPhoto',
    args,
    uploadTargets: { render: outPath },
  })
  return { output: { out: written.render, ...result } }
}

async function cmdAutoMask(flags, positional, photographDir) {
  const photo = requirePhotoFile(positional[0], 'photo')
  const recipe = requireRecipeFile(flags['--recipe'], 'recipe')
  if (!flags['--kind']) throw new CliError('auto-mask requires --kind <sky|subject|skin|background|object>.', 2)
  const kind = flags['--kind']
  if (!['sky', 'subject', 'skin', 'background', 'object'].includes(kind)) {
    throw new CliError('--kind must be one of sky, subject, skin, background, object.', 2)
  }
  if (!flags['--out-recipe']) throw new CliError('auto-mask requires --out-recipe <file>.', 2)
  const outRecipe = path.resolve(flags['--out-recipe'])
  const overlayOut = flags['--overlay-out'] ? path.resolve(flags['--overlay-out']) : null
  let point = null
  if (flags['--point'] !== undefined) {
    const parts = String(flags['--point']).split(',')
    if (parts.length !== 2) throw new CliError('--point must be <u,v>.', 2)
    const u = Number(parts[0])
    const v = Number(parts[1])
    if (!Number.isFinite(u) || !Number.isFinite(v)) throw new CliError('--point values must be numbers.', 2)
    point = [u, v]
  }
  const edgeShift = flags['--edge-shift'] !== undefined ? parseNumber(flags['--edge-shift'], '--edge-shift', 0) : null
  const edgeFeather = flags['--edge-feather'] !== undefined ? parseNumber(flags['--edge-feather'], '--edge-feather', 0) : null
  if (edgeShift != null && (edgeShift < -50 || edgeShift > 50)) throw new CliError('--edge-shift must be within -50..50.', 2)
  if (edgeFeather != null && (edgeFeather < 0 || edgeFeather > 100)) throw new CliError('--edge-feather must be within 0..100.', 2)
  let op = null
  let group = null
  if (flags['--op'] !== undefined || flags['--group'] !== undefined) {
    if (flags['--op'] === undefined || flags['--group'] === undefined) {
      throw new CliError('--op and --group must be provided together.', 2)
    }
    op = flags['--op']
    if (!['add', 'sub', 'int'].includes(op)) throw new CliError('--op must be add, sub, or int.', 2)
    group = parseInteger(flags['--group'], '--group', 0)
    if (group < 0) throw new CliError('--group must be a non-negative mask index.', 2)
  }
  if (kind === 'object' && !point) throw new CliError('--point <u,v> is required for --kind object.', 2)
  const args = {
    photoExt: path.extname(photo).slice(1),
    hasRecipe: true,
    kind,
    point,
    refine: !!flags['--refine'],
    edgeShift,
    edgeFeather,
    op,
    group,
    name: flags['--name'] ?? null,
    photoKey: photoVersionKey(photo),
    recipeUploadKey: 'recipe',
    overlayKey: overlayOut ? 'overlay' : null,
  }
  const uploadTargets = { recipe: outRecipe, ...(overlayOut ? { overlay: overlayOut } : {}) }
  const { result, written } = await runInBrowser({
    photographDir,
    statePaths: { photoPath: photo, recipePath: recipe },
    fnName: 'autoMask',
    args,
    uploadTargets,
  })
  return {
    output: {
      photo,
      maskIndex: result.maskIndex,
      kind: result.kind,
      cover: result.cover,
      totalMasks: result.totalMasks,
      mask: result.mask,
      outRecipe: written.recipe,
      overlayOut: written.overlay ?? null,
    },
  }
}

async function cmdMatchVibe(flags, positional, photographDir) {
  if (positional.length < 2) throw new CliError('match-vibe requires <ref-photo> <target-photo>.', 2)
  const refPhoto = requirePhotoFile(positional[0], 'reference photo')
  const targetPhoto = requirePhotoFile(positional[1], 'target photo')
  const recipe = flags['--recipe'] ? requireRecipeFile(flags['--recipe'], 'recipe') : null
  if (!flags['--out-recipe']) throw new CliError('match-vibe requires --out-recipe <file>.', 2)
  const outRecipe = path.resolve(flags['--out-recipe'])
  const args = {
    refExt: path.extname(refPhoto).slice(1),
    targetExt: path.extname(targetPhoto).slice(1),
    hasRecipe: !!recipe,
    photoKey: photoVersionKey(targetPhoto),
    refKey: photoVersionKey(refPhoto),
    recipeUploadKey: 'recipe',
  }
  const { result, written } = await runInBrowser({
    photographDir,
    statePaths: { photoPath: targetPhoto, refPhotoPath: refPhoto, recipePath: recipe },
    fnName: 'matchVibePhoto',
    args,
    uploadTargets: { recipe: outRecipe },
  })
  return {
    output: {
      refPhoto,
      targetPhoto,
      outRecipe: written.recipe,
      ...result,
    },
  }
}

async function cmdValidate(flags, positional, photographDir) {
  if (!positional[0]) throw new CliError('validate requires <recipe.json>.', 2)
  const file = path.resolve(positional[0])
  let text = null
  let readError = null
  try {
    const st = fs.statSync(file)
    if (!st.isFile()) readError = 'Not a regular file.'
    else if (st.size > MAX_SIDECAR_BYTES) readError = 'Sidecar data exceeds the 24 MB limit.'
    else text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    readError = `Could not read file: ${error.message}`
  }
  if (readError) {
    return {
      output: { file, valid: false, format: null, errors: [readError], warnings: [], summary: null },
      exitCode: 1,
    }
  }
  const mod = await loadNodeSidecar(photographDir)
  const report = validateRecipeText(text, mod)
  return { output: { file, ...report }, exitCode: report.valid ? 0 : 1 }
}

async function cmdExport(flags, positional, photographDir) {
  const photo = requirePhotoFile(positional[0], 'photo')
  const recipe = requireRecipeFile(flags['--recipe'], 'recipe')
  if (!flags['--out']) throw new CliError('export requires --out <file>.', 2)
  const outPath = path.resolve(flags['--out'])
  const ext = path.extname(outPath).toLowerCase()
  let fmt = flags['--fmt'] ? String(flags['--fmt']).toLowerCase() : ext === '.png' ? 'png' : ext === '.webp' ? 'webp' : 'jpg'
  if (fmt === 'jpeg') fmt = 'jpg'
  if (!['jpg', 'png', 'webp'].includes(fmt)) throw new CliError('--fmt must be jpg, png, or webp.', 2)
  const q = parseNumber(flags['--q'], '--q', 92)
  const sharp = parseInteger(flags['--sharp'], '--sharp', 0)
  if (sharp < 0 || sharp > 3) throw new CliError('--sharp must be 0, 1, 2, or 3.', 2)
  let long = null
  if (flags['--long'] !== undefined) {
    long = parseInteger(flags['--long'], '--long', 0)
    if (long <= 0 || long > 16384) throw new CliError('--long must be within 1..16384.', 2)
  }
  let target = null
  if (flags['--target'] !== undefined) {
    target = flags['--target']
    if (!['post', 'story'].includes(target)) throw new CliError('--target must be post or story.', 2)
  }
  let layout = null
  if (flags['--layout'] !== undefined) {
    layout = flags['--layout']
    if (!['pair', 'split'].includes(layout)) throw new CliError('--layout must be pair or split.', 2)
  }
  if (layout && target) throw new CliError('Choose a comparison layout or a social target, not both.', 2)
  const args = {
    photoExt: path.extname(photo).slice(1),
    hasRecipe: true,
    fmt,
    q,
    long,
    sharp,
    target,
    layout,
    exif: !flags['--no-exif'],
    frame: !flags['--no-frame'],
    uploadKey: 'export',
  }
  const { result, written } = await runInBrowser({
    photographDir,
    statePaths: { photoPath: photo, recipePath: recipe },
    fnName: 'exportPhoto',
    args,
    uploadTargets: { export: outPath },
  })
  if (result.fmt !== fmt) {
    throw new CliError(`Requested ${fmt} export but the browser engine produced ${result.fmt}.`)
  }
  return {
    output: {
      out: written.export,
      fmt: result.fmt,
      width: result.width,
      height: result.height,
      bytes: result.bytes,
      rawActive: result.rawActive,
      cpu: result.cpu,
      source: result.source,
    },
  }
}

async function cmdSaveSidecar(flags, positional, photographDir) {
  const photo = positional[0]
  if (!photo) throw new CliError('save-sidecar requires a <photo> path.', 2)
  const recipe = requireRecipeFile(flags['--recipe'], 'recipe')
  const mod = await loadNodeSidecar(photographDir)
  const result = saveSidecar(photo, recipe, !!flags['--force'], mod)
  return { output: result }
}

async function cmdSession(flags, positional, photographDir) {
  const sub = positional[0] || 'status'
  if (!['start', 'stop', 'status'].includes(sub)) {
    throw new CliError('session requires one of: start, stop, status.', 2)
  }
  const output = await sessionCommand(sub, photographDir)
  return { output }
}

async function cmdServe(flags) {
  const socketPath = flags['--socket']
  const tokenFile = flags['--token-file']
  if (!socketPath || !tokenFile || !flags['--photograph-dir']) {
    throw new CliError('__serve requires --socket, --token-file, and --photograph-dir.', 2)
  }
  await runDaemon({
    socketPath,
    tokenFile,
    photographDir: path.resolve(flags['--photograph-dir']),
  })
  return { output: {} }
}

const COMMANDS = {
  inspect: cmdInspect,
  render: cmdRender,
  'auto-mask': cmdAutoMask,
  'match-vibe': cmdMatchVibe,
  validate: cmdValidate,
  export: cmdExport,
  'save-sidecar': cmdSaveSidecar,
  session: cmdSession,
  __serve: cmdServe,
}

async function main() {
  const start = Date.now()
  let parsed
  try {
    parsed = parseArgs(process.argv.slice(2))
  } catch (error) {
    if (error instanceof CliError) {
      process.stderr.write(`Error: ${error.message}\n`)
      process.exitCode = error.exitCode
      return
    }
    throw error
  }
  const { flags, positional } = parsed
  const wantsHelp = !!flags['--help'] || !!flags['-h']
  const cmd = positional[0]
  if (wantsHelp) {
    process.stdout.write((cmd && COMMANDS[cmd] ? commandHelp(cmd) : HELP) + '\n')
    process.exitCode = 0
    return
  }
  if (!cmd) {
    process.stdout.write(HELP + '\n')
    process.exitCode = 1
    return
  }
  const handler = COMMANDS[cmd]
  if (!handler) {
    process.stderr.write(`Error: unknown command "${cmd}". Run with --help for usage.\n`)
    process.exitCode = 2
    return
  }
  try {
    configureSession(!flags['--no-session'])
    if (cmd === '__serve') {
      await handler(flags, positional.slice(1), flags['--photograph-dir'])
      return
    }
    const photographDir = resolvePhotographDir(flags['--photograph-dir'])
    const { output, exitCode } = await handler(flags, positional.slice(1), photographDir)
    const finalOutput = { ...output, elapsedMs: Date.now() - start }
    printJson(finalOutput)
    process.exitCode = exitCode ?? 0
  } catch (error) {
    if (error instanceof CliError) {
      process.stderr.write(`Error: ${error.message}\n`)
      process.exitCode = error.exitCode
    } else {
      process.stderr.write(`Error: ${error?.stack || error}\n`)
      process.exitCode = 1
    }
  }
}

main().catch((error) => {
  process.stderr.write(`Error: ${error?.stack || error}\n`)
  process.exitCode = 1
})
