// Shared constants, path resolution, caching and filesystem helpers for the
// Photograph headless CLI.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const SCRIPTS_DIR = (() => {
  const raw = path.dirname(fileURLToPath(import.meta.url))
  try {
    return fs.realpathSync(path.resolve(raw, '..'))
  } catch {
    return path.resolve(raw, '..')
  }
})()
export const SCRIPT_FILE = path.join(SCRIPTS_DIR, 'photograph_cli.mjs')
export const SKILL_DIR = path.resolve(SCRIPTS_DIR, '..')
export const CACHE_DIR = path.join(os.tmpdir(), 'photograph-skill-cache')

export const MAX_SIDECAR_BYTES = 24 * 1024 * 1024
export const MAX_MASKS = 10
export const MAX_SPOTS = 48
export const MASK_RES = 768
export const MASK_BYTES = MASK_RES * MASK_RES
export const LABELS = ['', 'red', 'amber', 'green', 'blue', 'purple']
export const OWNED_SIDECAR_APPS = new Set(['photograph', 'vignette', 'com.photograph.app', 'brightloom', 'safelight', 'lumens'])
export const OWNED_REPLACE_APPS = new Set(['photograph', 'vignette', 'com.photograph.app'])
export const PHOTO_EXTENSIONS = [
  'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'arq', 'dng', 'raf', 'orf', 'ori',
  'rw2', 'rwl', 'pef', 'srw', 'x3f', '3fr', 'fff', 'iiq', 'mos', 'erf', 'kdc', 'dcr', 'dcs',
  'mrw', 'mef', 'gpr', 'raw', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'heic', 'heif',
]
export const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
}

export class CliError extends Error {
  constructor(message, exitCode = 1) {
    super(message)
    this.exitCode = exitCode
  }
}

export function isRecord(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function isSupportedPhoto(p) {
  return PHOTO_EXTENSIONS.includes(path.extname(p).slice(1).toLowerCase())
}

export function mimeForPath(file) {
  return MIME_BY_EXT[path.extname(file).toLowerCase()] || 'application/octet-stream'
}

export function resolvePhotographDir(flagValue) {
  const looksLikePhoto = (dir) => {
    try {
      return fs.statSync(path.join(dir, 'src/engine/gl/engine.ts')).isFile()
    } catch {
      return false
    }
  }
  if (flagValue) {
    const dir = path.resolve(flagValue)
    if (!looksLikePhoto(dir)) {
      throw new CliError(`--photograph-dir is not a Photograph repository (missing src/engine/gl/engine.ts): ${dir}`)
    }
    return dir
  }
  if (process.env.PHOTOGRAPH_DIR) {
    const dir = path.resolve(process.env.PHOTOGRAPH_DIR)
    if (!looksLikePhoto(dir)) {
      throw new CliError(`PHOTOGRAPH_DIR is not a Photograph repository (missing src/engine/gl/engine.ts): ${dir}`)
    }
    return dir
  }
  const pointerFile = path.join(SKILL_DIR, '.photograph-dir')
  if (fs.existsSync(pointerFile)) {
    let line = ''
    try {
      line = fs.readFileSync(pointerFile, 'utf8').split(/\r?\n/)[0].trim()
    } catch (error) {
      throw new CliError(`Could not read ${pointerFile}: ${error.message}`)
    }
    if (line) {
      const dir = path.resolve(SKILL_DIR, line)
      if (!looksLikePhoto(dir)) {
        throw new CliError(`${pointerFile} does not point to a Photograph repository (missing src/engine/gl/engine.ts): ${dir}`)
      }
      return dir
    }
  }
  let dir = SKILL_DIR
  while (true) {
    if (looksLikePhoto(dir)) return dir
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new CliError(
    'Could not locate the Photograph repository. Pass --photograph-dir <dir>, set PHOTOGRAPH_DIR, or create .photograph-dir in the skill folder.',
  )
}

export function parseNumber(value, name, fallback) {
  if (value === undefined) return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) throw new CliError(`${name} must be a number (got "${value}").`, 2)
  return n
}

export function parseInteger(value, name, fallback) {
  if (value === undefined) return fallback
  const n = Number(value)
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new CliError(`${name} must be an integer (got "${value}").`, 2)
  return n
}

export function requirePhotoFile(photo, label = 'photo') {
  if (!photo) throw new CliError(`Missing ${label} path.`, 2)
  const abs = path.resolve(photo)
  let st
  try {
    st = fs.statSync(abs)
  } catch {
    throw new CliError(`${label} not found: ${abs}`)
  }
  if (!st.isFile()) throw new CliError(`${label} is not a regular file: ${abs}`)
  return abs
}

export function requireFile(file, label) {
  if (!file) throw new CliError(`Missing ${label} path.`, 2)
  const abs = path.resolve(file)
  let st
  try {
    st = fs.statSync(abs)
  } catch {
    throw new CliError(`${label} not found: ${abs}`)
  }
  if (!st.isFile()) throw new CliError(`${label} is not a regular file: ${abs}`)
  return abs
}

export function requireRecipeFile(file, label = 'recipe') {
  const abs = requireFile(file, label)
  const st = fs.statSync(abs)
  if (st.size > MAX_SIDECAR_BYTES) {
    throw new CliError(`${label} exceeds the 24 MB limit (${st.size} bytes): ${abs}`)
  }
  return abs
}

export function readTextFileCapped(file, label, maxBytes = MAX_SIDECAR_BYTES) {
  let st
  try {
    st = fs.statSync(file)
  } catch (error) {
    throw new CliError(`Could not read ${label}: ${error.message}`)
  }
  if (!st.isFile()) throw new CliError(`${label} is not a regular file: ${file}`)
  if (st.size > maxBytes) throw new CliError(`${label} exceeds the 24 MB limit (${st.size} bytes).`)
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (error) {
    throw new CliError(`Could not read ${label}: ${error.message}`)
  }
}

export function writeUpload(uploads, key, destPath) {
  const buf = uploads.get(key)
  if (!buf) throw new CliError(`Internal error: missing output "${key}".`)
  const abs = path.resolve(destPath)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, buf)
  return abs
}

// Keep only the newest `keep` files with a cache prefix so temp bundles do not
// accumulate forever across engine revisions.
export function pruneCache(prefix, keep = 2) {
  let names
  try {
    names = fs.readdirSync(CACHE_DIR)
  } catch {
    return
  }
  const matches = []
  for (const name of names) {
    if (!name.startsWith(prefix) || name.endsWith('.tmp')) continue
    const file = path.join(CACHE_DIR, name)
    try {
      matches.push({ file, mtime: fs.statSync(file).mtimeMs })
    } catch {
      // Ignore files removed concurrently.
    }
  }
  matches.sort((a, b) => b.mtime - a.mtime)
  for (const item of matches.slice(keep)) {
    try {
      fs.unlinkSync(item.file)
    } catch {
      // Best-effort cleanup.
    }
  }
}

const viteCache = new Map()
async function getVite(photographDir) {
  if (viteCache.has(photographDir)) return viteCache.get(photographDir)
  const req = createRequire(path.join(photographDir, 'package.json'))
  let resolved
  try {
    resolved = req.resolve('vite')
  } catch (error) {
    throw new CliError(`Could not resolve "vite" from ${photographDir}/node_modules. Run pnpm install in the Photograph repo. (${error.message})`)
  }
  const mod = await import(pathToFileURL(resolved).href)
  const entry = { vite: mod, req }
  viteCache.set(photographDir, entry)
  return entry
}

export function hashHarness(entryFile, photographDir) {
  const hash = crypto.createHash('sha256')
  hash.update('photograph-harness-v2\0')
  hash.update(fs.readFileSync(entryFile))
  const files = []
  const walk = (dir) => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(p)
      else if (entry.isFile()) files.push(p)
    }
  }
  walk(path.join(photographDir, 'src/engine'))
  const sidecar = path.join(photographDir, 'src/storage/sidecar.ts')
  if (fs.existsSync(sidecar)) files.push(sidecar)
  for (const file of files) {
    try {
      const st = fs.statSync(file)
      hash.update(path.relative(photographDir, file))
      hash.update(String(st.mtimeMs))
      hash.update(String(st.size))
    } catch {
      // Ignore files removed during hashing.
    }
  }
  return hash.digest('hex').slice(0, 16)
}

export async function ensureHarnessBundle(photographDir) {
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  const entry = path.join(SCRIPTS_DIR, 'harness-entry.ts')
  if (!fs.existsSync(entry)) throw new CliError(`Missing harness entry: ${entry}`)
  const hash = hashHarness(entry, photographDir)
  const outFile = path.join(CACHE_DIR, `harness-${hash}.js`)
  if (fs.existsSync(outFile) && fs.statSync(outFile).size > 0) {
    return { file: outFile, cached: true, hash }
  }
  const { vite } = await getVite(photographDir)
  const result = await vite.build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    root: photographDir,
    resolve: { alias: { '@photograph': path.join(photographDir, 'src') } },
    build: {
      write: false,
      target: 'safari16.4',
      minify: false,
      lib: { entry, name: 'photographSkill', formats: ['iife'] },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  const chunk = bundle?.output?.find?.((o) => o.type === 'chunk') ?? bundle?.output?.[0]
  if (!chunk?.code) throw new CliError('Vite did not produce a harness bundle.')
  const tmp = `${outFile}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tmp, chunk.code)
  fs.renameSync(tmp, outFile)
  pruneCache('harness-', 2)
  return { file: outFile, cached: false, hash }
}

export async function loadNodeSidecar(photographDir) {
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  const files = [
    path.join(photographDir, 'src/storage/sidecar.ts'),
    path.join(photographDir, 'src/engine/model/recipe.ts'),
    path.join(photographDir, 'src/engine/model/looks.ts'),
    path.join(photographDir, 'src/engine/math/color.ts'),
  ]
  const hash = crypto.createHash('sha256')
  hash.update('photograph-sidecar-node-v2\0')
  for (const file of files) {
    hash.update(file)
    hash.update(fs.readFileSync(file))
  }
  const key = hash.digest('hex').slice(0, 16)
  const outFile = path.join(CACHE_DIR, `sidecar-node-${key}.mjs`)
  if (!fs.existsSync(outFile) || fs.statSync(outFile).size === 0) {
    const { vite } = await getVite(photographDir)
    const entryFile = path.join(CACHE_DIR, `sidecar-entry-${key}-${process.pid}.ts`)
    const q = (rel) => JSON.stringify(path.join(photographDir, rel))
    fs.writeFileSync(
      entryFile,
      [
        `export { tryParseSidecar, sanitizeRecipe, serializeSidecar } from ${q('src/storage/sidecar.ts')};`,
        `export { newRecipe, rangeOf, MAX_MASKS, MAX_SPOTS, MASK_RES, FRAME_STYLES, FRAME_ASPECTS, TEXT_FONTS } from ${q('src/engine/model/recipe.ts')};`,
        `export { lookIds } from ${q('src/engine/model/looks.ts')};`,
      ].join('\n'),
    )
    try {
      const result = await vite.build({
        configFile: false,
        publicDir: false,
        logLevel: 'error',
        root: photographDir,
        build: {
          write: false,
          target: 'node20',
          minify: false,
          lib: { entry: entryFile, formats: ['es'], fileName: 'sidecar-node' },
        },
      })
      const bundle = Array.isArray(result) ? result[0] : result
      const chunk = bundle?.output?.find?.((o) => o.type === 'chunk') ?? bundle?.output?.[0]
      if (!chunk?.code) throw new CliError('Failed to bundle Photograph sidecar validation module.')
      const tmp = `${outFile}.tmp-${process.pid}-${Date.now()}`
      fs.writeFileSync(tmp, chunk.code)
      fs.renameSync(tmp, outFile)
      pruneCache('sidecar-node-', 2)
    } finally {
      try {
        fs.unlinkSync(entryFile)
      } catch {
        // Entry file may not exist on early failure.
      }
    }
  }
  return import(pathToFileURL(outFile).href)
}

export function resolveFlashrawDir(photographDir) {
  const candidates = [
    path.join(photographDir, 'public/lib/flashraw'),
    path.join(photographDir, 'lib/flashraw'),
  ]
  for (const dir of candidates) {
    try {
      if (fs.statSync(path.join(dir, 'worker.browser.js')).isFile()) return dir
    } catch {
      // Try the next location.
    }
  }
  for (const dir of candidates) {
    try {
      if (fs.statSync(dir).isDirectory()) return dir
    } catch {
      // Try the next location.
    }
  }
  return candidates[0]
}

// Hash of the CLI source + harness entry so updated script versions never talk
// to an older running session daemon.
export function computeScriptVersion() {
  const hash = crypto.createHash('sha256')
  hash.update('photograph-skill-session-v1\0')
  const files = [
    SCRIPT_FILE,
    path.join(SCRIPTS_DIR, 'harness-entry.ts'),
    ...fs.readdirSync(path.join(SCRIPTS_DIR, 'lib')).sort().map((n) => path.join(SCRIPTS_DIR, 'lib', n)),
  ]
  for (const file of files) {
    try {
      hash.update(path.basename(file))
      hash.update(fs.readFileSync(file))
    } catch {
      // Ignore missing optional files.
    }
  }
  return hash.digest('hex').slice(0, 12)
}

export function photoVersionKey(absPath) {
  const st = fs.statSync(absPath)
  return `${absPath}|${st.mtimeMs}|${st.size}`
}
