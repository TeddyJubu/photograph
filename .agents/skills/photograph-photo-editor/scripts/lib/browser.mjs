// Headless browser bridge: loopback harness server, one-shot runner and the
// persistent session daemon (auto-started, token-authenticated, idle-exiting).
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

import {
  CACHE_DIR,
  CliError,
  SCRIPT_FILE,
  computeScriptVersion,
  ensureHarnessBundle,
  mimeForPath,
  resolveFlashrawDir,
  writeUpload,
} from './common.mjs'

const SESSION_IDLE_MS = Number(process.env.PHOTOGRAPH_SESSION_IDLE_MS) || 300000
const MAX_UPLOAD_BYTES = 512 * 1024 * 1024
const MAX_UPLOAD_KEYS = 16
const MAX_REQUEST_BYTES = 16 * 1024 * 1024

let sessionEnabled = true

export function configureSession(enabled) {
  sessionEnabled = !!enabled
}

function readRequestBody(req, limit = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let done = false
    req.on('data', (chunk) => {
      if (done) return
      size += chunk.length
      if (size > limit) {
        done = true
        reject(new Error(`Upload exceeds ${Math.round(limit / (1024 * 1024))} MB limit.`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      resolve(Buffer.concat(chunks))
    })
    req.on('error', (error) => {
      if (done) return
      done = true
      reject(error)
    })
  })
}

function tokenOk(url, token) {
  return url.searchParams.get('token') === token
}

export function createHarnessServer(state, token) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        res.end(
          '<!doctype html><html><head><meta charset="utf-8"><title>Photograph CLI</title></head>' +
            '<body><script src="/harness.js"></script></body></html>',
        )
        return
      }
      if (req.method === 'GET' && url.pathname === '/harness.js') {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(state.bundleCode)
        return
      }
      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        res.writeHead(204)
        res.end()
        return
      }
      if (
        req.method === 'GET' &&
        (url.pathname === '/photo' || url.pathname === '/ref-photo' || url.pathname === '/recipe')
      ) {
        if (!tokenOk(url, token)) {
          res.writeHead(403)
          res.end('forbidden')
          return
        }
        const file =
          url.pathname === '/photo'
            ? state.photoPath
            : url.pathname === '/ref-photo'
              ? state.refPhotoPath
              : state.recipePath
        if (!file) {
          res.writeHead(404)
          res.end('not found')
          return
        }
        let st
        try {
          st = fs.statSync(file)
        } catch {
          res.writeHead(404)
          res.end('not found')
          return
        }
        res.writeHead(200, {
          'content-type':
            url.pathname === '/recipe' ? 'application/json; charset=utf-8' : mimeForPath(file),
          'content-length': st.size,
          'cache-control': 'no-store',
        })
        fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
        return
      }
      if (req.method === 'GET' && url.pathname.startsWith('/lib/flashraw/')) {
        // Static public decoder assets: the FlashRaw worker fetches these
        // internally, so this path stays token-free and is traversal-checked.
        const rel = decodeURIComponent(url.pathname.slice('/lib/flashraw/'.length))
        const root = path.resolve(state.flashrawDir)
        const file = path.resolve(root, rel)
        if (!file.startsWith(root + path.sep)) {
          res.writeHead(400)
          res.end('bad path')
          return
        }
        let st
        try {
          st = fs.statSync(file)
        } catch {
          res.writeHead(404)
          res.end('not found')
          return
        }
        if (!st.isFile()) {
          res.writeHead(404)
          res.end('not found')
          return
        }
        res.writeHead(200, {
          'content-type': mimeForPath(file),
          'content-length': st.size,
          'cache-control': 'no-store',
        })
        fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
        return
      }
      if (req.method === 'POST' && url.pathname === '/__upload') {
        if (!tokenOk(url, token)) {
          res.writeHead(403)
          res.end('forbidden')
          return
        }
        const key = url.searchParams.get('key')
        if (!key) {
          res.writeHead(400)
          res.end('missing key')
          return
        }
        if (!state.uploads.has(key) && state.uploads.size >= MAX_UPLOAD_KEYS) {
          res.writeHead(413)
          res.end('too many uploads')
          return
        }
        const body = await readRequestBody(req)
        state.uploads.set(key, body)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, bytes: body.length }))
        return
      }
      res.writeHead(404)
      res.end('not found')
    } catch (error) {
      try {
        res.writeHead(500)
        res.end(String(error?.message || error))
      } catch {
        // Response already started.
      }
    }
  })
  return server
}

async function loadPlaywright(photographDir) {
  const req = createRequire(path.join(photographDir, 'package.json'))
  let lastError = null
  for (const spec of ['@playwright/test', 'playwright', 'playwright-core']) {
    try {
      return req(spec)
    } catch (error) {
      lastError = error
    }
  }
  throw new CliError(
    `Could not resolve Playwright from ${photographDir}/node_modules. Run pnpm install in the Photograph repo. (${lastError?.message || 'not found'})`,
  )
}

async function launchHarnessPage(photographDir, port) {
  const pw = await loadPlaywright(photographDir)
  const launchErrors = []
  let browser = null
  for (const name of ['webkit', 'chromium', 'firefox']) {
    if (!pw[name]) continue
    try {
      browser = await pw[name].launch({ headless: true })
      break
    } catch (error) {
      launchErrors.push(`${name}: ${String(error?.message || error).split('\n')[0]}`)
    }
  }
  if (!browser) {
    throw new CliError(`Could not launch a Playwright browser (tried webkit, chromium, firefox): ${launchErrors.join('; ')}`)
  }
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(180000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(String(error?.message || error)))
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push(msg.text())
  })
  try {
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load', timeout: 60000 })
    try {
      await page.waitForFunction(() => !!window.photographSkill, null, { timeout: 30000 })
    } catch {
      throw new CliError(
        'The Photograph harness bundle failed to initialize.' +
          (pageErrors.length ? `\nPage errors:\n${pageErrors.join('\n')}` : ''),
      )
    }
  } catch (error) {
    await browser.close().catch(() => {})
    throw error
  }
  return { browser, page, pageErrors }
}

async function evaluateOp(page, pageErrors, fnName, args) {
  pageErrors.length = 0
  try {
    return await page.evaluate(
      async ({ fnName: fn, args: a }) => {
        const target = window.photographSkill?.[fn]
        if (typeof target !== 'function') throw new Error('Harness function not found: ' + fn)
        return await target(a)
      },
      { fnName, args },
    )
  } catch (error) {
    let message = String(error?.message || error)
    message = message.replace(/^page\.evaluate:\s*/, '').replace(/^Error:\s*/, '')
    if (pageErrors.length) message += `\nPage errors:\n${pageErrors.join('\n')}`
    throw new CliError(message)
  }
}

function writeOutputs(uploads, uploadTargets) {
  const written = {}
  for (const [key, dest] of Object.entries(uploadTargets || {})) {
    written[key] = writeUpload(uploads, key, dest)
  }
  return written
}

async function runLocal({ photographDir, statePaths, fnName, args, uploadTargets }) {
  const bundleInfo = await ensureHarnessBundle(photographDir)
  const token = crypto.randomBytes(24).toString('hex')
  const state = {
    bundleCode: fs.readFileSync(bundleInfo.file, 'utf8'),
    photoPath: statePaths.photoPath ?? null,
    refPhotoPath: statePaths.refPhotoPath ?? null,
    recipePath: statePaths.recipePath ?? null,
    flashrawDir: resolveFlashrawDir(photographDir),
    uploads: new Map(),
  }
  const server = createHarnessServer(state, token)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  let browser = null
  try {
    const launched = await launchHarnessPage(photographDir, port)
    browser = launched.browser
    const result = await evaluateOp(launched.page, launched.pageErrors, fnName, { ...args, token })
    const written = writeOutputs(state.uploads, uploadTargets)
    return { result, written }
  } finally {
    if (browser) await browser.close().catch(() => {})
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(() => resolve()))
  }
}

// ---------------------------------------------------------------------------
// Persistent session daemon
// ---------------------------------------------------------------------------

function pruneStaleSessions() {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
  try {
    for (const name of fs.readdirSync(CACHE_DIR)) {
      if (!/^session-.*\.(token|lock)$/.test(name)) continue
      const file = path.join(CACHE_DIR, name)
      try {
        if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file)
      } catch {
        // Best-effort cleanup.
      }
    }
  } catch {
    // Cache directory may not exist yet.
  }
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (!/^pg-s-.*\.sock$/.test(name)) continue
      const file = path.join(os.tmpdir(), name)
      try {
        if (fs.statSync(file).mtimeMs < cutoff) fs.unlinkSync(file)
      } catch {
        // Best-effort cleanup.
      }
    }
  } catch {
    // Ignore temp-directory scan errors.
  }
}

function sessionPaths(photographDir) {
  pruneStaleSessions()
  const real = (() => {
    try {
      return fs.realpathSync(photographDir)
    } catch {
      return path.resolve(photographDir)
    }
  })()
  const key = crypto
    .createHash('sha256')
    .update(`${computeScriptVersion()}|${real}`)
    .digest('hex')
    .slice(0, 12)
  fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 })
  return {
    key,
    socketPath: path.join(os.tmpdir(), `pg-s-${key}.sock`),
    tokenFile: path.join(CACHE_DIR, `session-${key}.token`),
    lockFile: path.join(CACHE_DIR, `session-${key}.lock`),
  }
}

function readToken(tokenFile) {
  try {
    const existing = fs.readFileSync(tokenFile, 'utf8').trim()
    return existing.length >= 32 ? existing : null
  } catch {
    return null
  }
}

function ensureToken(tokenFile) {
  const existing = readToken(tokenFile)
  if (existing) return existing
  const token = crypto.randomBytes(24).toString('hex')
  try {
    fs.writeFileSync(tokenFile, token + '\n', { flag: 'wx', mode: 0o600 })
    return token
  } catch (error) {
    if (error.code === 'EEXIST') {
      const raced = readToken(tokenFile)
      if (raced) return raced
    }
    throw error
  }
}

function sendSocketRequest(socketPath, payload, timeoutMs = 600000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath)
    let buffer = ''
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      socket.destroy()
      fn(value)
    }
    socket.setTimeout(timeoutMs)
    socket.setEncoding('utf8')
    socket.on('connect', () => {
      socket.write(JSON.stringify(payload) + '\n')
    })
    socket.on('data', (chunk) => {
      buffer += chunk
      const idx = buffer.indexOf('\n')
      if (idx >= 0) {
        try {
          finish(resolve, JSON.parse(buffer.slice(0, idx)))
        } catch (error) {
          finish(reject, error)
        }
      }
    })
    socket.on('timeout', () => finish(reject, new Error('Session daemon timed out.')))
    socket.on('error', (error) => finish(reject, error))
    socket.on('close', () => {
      if (!settled) finish(reject, new Error('Session daemon closed the connection.'))
    })
  })
}

async function ensureDaemon(photographDir) {
  const paths = sessionPaths(photographDir)
  const token = ensureToken(paths.tokenFile)
  try {
    const pong = await sendSocketRequest(paths.socketPath, { token, op: '__ping' }, 2000)
    if (pong?.ok) return { ...paths, token }
  } catch {
    // Not running yet; spawn below.
  }
  try {
    fs.unlinkSync(paths.socketPath)
  } catch {
    // No stale socket.
  }
  const child = spawn(
    process.execPath,
    [
      SCRIPT_FILE,
      '__serve',
      '--socket',
      paths.socketPath,
      '--token-file',
      paths.tokenFile,
      '--photograph-dir',
      photographDir,
    ],
    {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, PHOTOGRAPH_NO_SESSION: '1' },
    },
  )
  child.unref()
  const deadline = Date.now() + 6000
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    try {
      const pong = await sendSocketRequest(paths.socketPath, { token, op: '__ping' }, 2000)
      if (pong?.ok) return { ...paths, token }
    } catch {
      // Keep waiting for the daemon socket.
    }
  }
  throw new Error('Session daemon did not start in time.')
}

function acquireLock(lockFile) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx', mode: 0o600 })
      return true
    } catch (error) {
      if (error.code !== 'EEXIST') return false
      let pid = 0
      try {
        pid = Number(fs.readFileSync(lockFile, 'utf8').trim())
      } catch {
        // Treat unreadable lock as stale.
      }
      if (pid > 0) {
        try {
          process.kill(pid, 0)
          return false
        } catch {
          // Stale lock: remove and retry once.
        }
      }
      try {
        fs.unlinkSync(lockFile)
      } catch {
        return false
      }
    }
  }
  return false
}

export async function runDaemon({ socketPath, tokenFile, photographDir }) {
  const lockKey = path.basename(socketPath, '.sock').replace(/^pg-s-/, '')
  const lockFile = path.join(CACHE_DIR, `session-${lockKey}.lock`)
  if (!acquireLock(lockFile)) return
  const token = ensureToken(tokenFile)

  let browser = null
  let server = null
  let page = null
  let pageErrors = []
  let daemonState = null
  let engineDir = null
  let engineHash = null
  let idleTimer = null
  let shuttingDown = false
  let queue = Promise.resolve()

  const closeEngine = async () => {
    if (browser) await browser.close().catch(() => {})
    browser = null
    page = null
    pageErrors = []
    if (server) {
      server.closeAllConnections?.()
      await new Promise((resolve) => server.close(() => resolve()))
    }
    server = null
    daemonState = null
    engineDir = null
    engineHash = null
  }

  const shutdown = async () => {
    if (shuttingDown) return
    shuttingDown = true
    if (idleTimer) clearTimeout(idleTimer)
    await closeEngine()
    try {
      fs.unlinkSync(socketPath)
    } catch {
      // Socket already removed.
    }
    try {
      fs.unlinkSync(lockFile)
    } catch {
      // Lock already removed.
    }
    process.exit(0)
  }

  const disarmIdle = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = null
  }

  const armIdle = () => {
    disarmIdle()
    idleTimer = setTimeout(() => {
      void shutdown()
    }, SESSION_IDLE_MS)
    idleTimer.unref?.()
  }

  const ensureEngine = async (dir) => {
    const bundleInfo = await ensureHarnessBundle(dir)
    if (browser && page && engineDir === dir && engineHash === bundleInfo.hash) return
    await closeEngine()
    daemonState = {
      bundleCode: fs.readFileSync(bundleInfo.file, 'utf8'),
      photoPath: null,
      refPhotoPath: null,
      recipePath: null,
      flashrawDir: resolveFlashrawDir(dir),
      uploads: new Map(),
    }
    server = createHarnessServer(daemonState, token)
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const launched = await launchHarnessPage(dir, server.address().port)
    browser = launched.browser
    page = launched.page
    pageErrors = launched.pageErrors
    engineDir = dir
    engineHash = bundleInfo.hash
  }

  const handle = async (req) => {
    if (!req || req.token !== token) {
      return { ok: false, error: { message: 'Unauthorized session request.', exitCode: 1 } }
    }
    if (req.op === '__ping') return { ok: true, pong: true }
    if (req.op === '__shutdown') {
      setImmediate(() => void shutdown())
      return { ok: true, stopped: true }
    }
    disarmIdle()
    try {
      await ensureEngine(req.photographDir)
      daemonState.photoPath = req.statePaths?.photoPath ?? null
      daemonState.refPhotoPath = req.statePaths?.refPhotoPath ?? null
      daemonState.recipePath = req.statePaths?.recipePath ?? null
      daemonState.uploads.clear()
      const result = await evaluateOp(page, pageErrors, req.op, { ...req.args, token })
      const written = writeOutputs(daemonState.uploads, req.uploadTargets)
      daemonState.uploads.clear()
      return { ok: true, result, written }
    } catch (error) {
      // A crashed/closed page cannot serve later requests; drop the engine so the
      // next request starts a fresh browser.
      try {
        if ((page && page.isClosed?.()) || (browser && browser.isConnected?.() === false)) {
          await closeEngine()
        }
      } catch {
        // Best-effort reset.
      }
      if (error instanceof CliError) {
        return { ok: false, error: { message: error.message, exitCode: error.exitCode } }
      }
      return { ok: false, error: { message: String(error?.message || error), exitCode: 1 } }
    } finally {
      if (daemonState) daemonState.uploads.clear()
      if (!shuttingDown) armIdle()
    }
  }

  const netServer = net.createServer((socket) => {
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      buffer += chunk
      if (buffer.length > MAX_REQUEST_BYTES) {
        socket.destroy()
        return
      }
      let idx
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx)
        buffer = buffer.slice(idx + 1)
        if (!line.trim()) continue
        queue = queue
          .then(async () => {
            let req
            try {
              req = JSON.parse(line)
            } catch {
              if (!socket.destroyed) {
                socket.write(JSON.stringify({ ok: false, error: { message: 'Invalid JSON request.', exitCode: 1 } }) + '\n')
              }
              return
            }
            const response = await handle(req)
            if (!socket.destroyed) socket.write(JSON.stringify(response) + '\n')
          })
          .catch((error) => {
            if (!socket.destroyed) {
              socket.write(JSON.stringify({ ok: false, error: { message: String(error?.message || error), exitCode: 1 } }) + '\n')
            }
          })
      }
    })
  })

  try {
    await new Promise((resolve, reject) => {
      netServer.once('error', reject)
      netServer.listen(socketPath, resolve)
    })
  } catch (error) {
    try {
      fs.unlinkSync(socketPath)
    } catch {
      // No socket created.
    }
    try {
      fs.unlinkSync(lockFile)
    } catch {
      // Lock already removed.
    }
    throw error
  }
  try {
    fs.chmodSync(socketPath, 0o600)
  } catch {
    // Best-effort permissions.
  }
  armIdle()
  process.on('SIGTERM', () => void shutdown())
  process.on('SIGINT', () => void shutdown())
  await new Promise(() => {})
}

// ---------------------------------------------------------------------------
// Client entry used by command handlers
// ---------------------------------------------------------------------------

export async function runInBrowser({ photographDir, statePaths, fnName, args, uploadTargets = {} }) {
  if (sessionEnabled && process.env.PHOTOGRAPH_NO_SESSION !== '1') {
    try {
      const session = await ensureDaemon(photographDir)
      const response = await sendSocketRequest(session.socketPath, {
        token: session.token,
        op: fnName,
        args,
        photographDir,
        statePaths,
        uploadTargets,
      })
      if (response?.ok) return { result: response.result, written: response.written || {} }
      if (response?.error) throw new CliError(response.error.message, response.error.exitCode ?? 1)
      throw new Error('Empty response from session daemon.')
    } catch (error) {
      if (error instanceof CliError) throw error
      // Daemon unavailable or crashed: fall back to a one-shot local run.
    }
  }
  return runLocal({ photographDir, statePaths, fnName, args, uploadTargets })
}

export async function sessionCommand(sub, photographDir) {
  const paths = sessionPaths(photographDir)
  if (sub === 'start') {
    const session = await ensureDaemon(photographDir)
    return { running: true, socket: session.socketPath, photographDir }
  }
  const token = readToken(paths.tokenFile)
  if (!token) return sub === 'stop' ? { stopped: false, running: false } : { running: false, socket: paths.socketPath }
  if (sub === 'stop') {
    try {
      const response = await sendSocketRequest(paths.socketPath, { token, op: '__shutdown' }, 5000)
      if (!response?.stopped) return { stopped: false, running: false }
      const deadline = Date.now() + 2000
      while (Date.now() < deadline && fs.existsSync(paths.socketPath)) {
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
      return { stopped: true, running: fs.existsSync(paths.socketPath) }
    } catch {
      return { stopped: false, running: false }
    }
  }
  if (sub === 'status') {
    try {
      const response = await sendSocketRequest(paths.socketPath, { token, op: '__ping' }, 2000)
      return { running: !!response?.ok, socket: paths.socketPath }
    } catch {
      return { running: false, socket: paths.socketPath }
    }
  }
  throw new CliError(`Unknown session subcommand "${sub}" (use start, stop, or status).`, 2)
}
