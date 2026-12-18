import { clamp, wbGain } from '../math/color'
import { geoMatrix, m3gl, m3mul, outSize } from '../math/geometry'
import { effective, I3, lookTone } from '../model/looks'
import { MAX_MASKS, MAX_SPOTS, type GradeZone, type MaskOp, type Recipe } from '../model/recipe'
import type { Source } from './engine'

export type RenderOptions = {
  scale: number
  full?: boolean
  sel?: number | null
  tile?: [number, number, number, number] | null
  srcScale?: number
  longPx?: number
  outSharp?: number
  seed?: number
  noRaster?: boolean
}

type MaskOps = Record<MaskOp, number>

type UniformsData = {
  H: Float32Array
  fullW: number
  fullH: number
  srcW: number
  srcH: number
  scale: number
  srcAspect: number
  ca: number
  nr: [number, number]
  light: [number, number, number, number]
  wb: number[]
  detail: [number, number, number, number]
  sharpRadius: number
  sharpMask: number
  sharpDetail: number
  sharpSig: number
  sharpOn: boolean
  lens: [number, number, number, number]
  tile: [number, number, number, number] | null
  longPx: number
  hasTrans: boolean
  air: readonly number[]
  sat: number
  vib: number
  hsl: Float32Array
  grS: [number, number, number]
  grM: [number, number, number]
  grH: [number, number, number]
  grBlend: number
  grBal: number
  lookM: Float32Array
  lookAmt: number
  lookMono: [number, number, number, number]
  lookSat: number
  lookTS: [number, number, number]
  lookTH: [number, number, number]
  lookTM: [number, number, number]
  vig: [number, number, number, number]
  grain: [number, number, number]
  halation: number
  bloom: number
  dust: [number, number, number, number]
  leak: [number, number, number, number]
  fxSeed: number
  diffuse: number
  glowFx: number
  tilt: [number, number, number, number]
  motion: [number, number]
  outSharp: number
  seed: number
  MA: Float32Array
  MB: Float32Array
  MC: Float32Array
  M1: Float32Array
  M2: Float32Array
  M3: Float32Array
  M4: Float32Array
  nm: number
  sel: number
  ns: number
  SP: Float32Array
  SS: Float32Array
  _e: ReturnType<typeof effective>
}

// Legacy index.html:2523-2581. No GPU context or decoded bitmap needed.
export function buildUniforms(img: Omit<Source, 'bitmap'>, P: Recipe, o: RenderOptions) {
  const e = effective(P), L = e._look, a = e._a
  const u = {} as UniformsData
  const geo = P.geo

  let GM = geoMatrix(img, geo, o.full)
  if (o.tile) GM = m3mul(GM, [o.tile[2], 0, o.tile[0], 0, o.tile[3], o.tile[1], 0, 0, 1])
  u.H = m3gl(GM)

  const [ow, oh] = outSize(img, geo, o.full)
  u.fullW = ow; u.fullH = oh; u.scale = o.scale
  u.srcW = img.w; u.srcH = img.h
  u.srcAspect = img.w / img.h
  u.ca = e.ca / 100 * 0.014
  u.nr = [e.nr / 100, e.nrColor / 100]
  u.light = [e.exposure, e.contrast / 100, e.highlights / 100, e.shadows / 100]
  u.wb = wbGain(e.temp / 100, e.tint / 100)
  u.detail = [e.texture / 100 * 0.9, e.clarity / 100 * 0.8, e.dehaze / 100, e.sharpen / 100 * 1.5]
  u.sharpRadius = e.sharpRadius
  u.sharpMask = e.sharpMask / 100 * 0.5
  u.sharpDetail = (e.sharpDetail == null ? 25 : e.sharpDetail) / 100
  // the radius is in pixels of the original photo, so it has its true size in a full-resolution export
  u.sharpSig = Math.max(0.5, e.sharpRadius * o.scale * (img.w / Math.max(1, img.origW || img.w)) * (o.srcScale || 1))
  u.sharpOn = e.sharpen > 0 || P.masks.some(m => m.on !== false && !!m.adj && !!m.adj.sharpen)
  u.lens = [(e.lensDist || 0) / 100, (e.lensVig || 0) / 100, (e.defringeP || 0) / 100, (e.defringeG || 0) / 100]
  u.tile = o.tile || null; u.longPx = o.longPx || 0
  u.hasTrans = P.dehaze !== 0 || P.masks.some(m => !!m.adj.dehaze) || !!L.adj?.dehaze
  u.air = img.stats?.air ?? [0.9, 0.9, 0.9]
  u.sat = e.saturation / 100; u.vib = e.vibrance / 100

  u.hsl = new Float32Array(24)
  {
    const Lh = e._a > 0 && e._look.hsl
    P.hsl.forEach((b, i) => {
      for (let j = 0; j < 3; j++) u.hsl[i * 3 + j] = clamp(b[j] + (Lh ? Lh[i][j] * e._a : 0), -100, 100) / 100
    })
  }

  const gz = (z: GradeZone): [number, number, number] => {
    const h = z[0] * Math.PI / 180, s = z[1] / 100 * 0.085
    return [s * Math.cos(h), s * Math.sin(h), z[2] / 100]
  }
  u.grS = gz(P.grade.sh); u.grM = gz(P.grade.mid); u.grH = gz(P.grade.hi)
  u.grBlend = P.grade.blend / 100; u.grBal = P.grade.balance / 100
  u.lookM = m3gl(L.mtx || I3); u.lookAmt = a
  u.lookMono = L.mono ? [L.mono[0], L.mono[1], L.mono[2], 1] : [0, 0, 0, 0]
  u.lookSat = L.sat || 0
  {
    const t = lookTone(L)
    u.lookTS = t[0]; u.lookTH = t[1]; u.lookTM = t[2]
  }
  u.vig = [e.vignette / 100, 0.15 + e.vigMid / 100 * 0.7, e.vigRound / 100, 0.04 + e.vigFeather / 100 * 0.5]
  u.grain = [e.grain / 100, 0.7 + e.grainSize / 100 * 2.8, e.grainRough / 100]
  u.halation = e.halation / 100; u.bloom = e.bloom / 100
  u.dust = [e.dust / 100, 0, e.scratches / 100, 0]
  u.leak = [e.leak / 100, e.leakType, e.leakRot * Math.PI / 180, e.leakMode]
  u.fxSeed = e.fxSeed
  u.diffuse = e.diffuse / 100; u.glowFx = e.glow / 100
  u.tilt = [e.tilt / 100, e.tiltPos / 100, 0.04 + e.tiltWidth / 100 * 0.6, e.tiltAngle * Math.PI / 180]
  u.motion = [e.motion / 100, e.motionAngle * Math.PI / 180]
  u.outSharp = o.outSharp || 0; u.seed = o.seed || 0

  const n = Math.min(MAX_MASKS, P.masks.length)
  u.MA = new Float32Array(MAX_MASKS * 4); u.MB = new Float32Array(MAX_MASKS * 4); u.MC = new Float32Array(MAX_MASKS * 4)
  u.M1 = new Float32Array(MAX_MASKS * 4); u.M2 = new Float32Array(MAX_MASKS * 4); u.M3 = new Float32Array(MAX_MASKS * 4); u.M4 = new Float32Array(MAX_MASKS * 4)
  u.nm = n; u.sel = o.sel == null ? -1 : o.sel
  const ops: MaskOps = { add: 1, sub: 2, int: 3 }
  for (let i = 0; i < n; i++) {
    const m = P.masks[i], k = i * 4
    const raster = m.type === 'brush' || m.type === 'sky' || m.type === 'subject'
    const ty = raster ? 1 : m.type === 'linear' ? 2 : m.type === 'radial' ? 3 : m.type === 'lum' ? 4 : m.type === 'layer' ? 6 : 5
    const dead = !m.on || (raster && (!m.raster || o.noRaster))
    u.MA.set([dead ? 0 : ty, i, m.invert ? 1 : 0, m.opacity / 100], k)
    if (dead) { u.MA[k + 2] = 0; u.MA[k + 3] = 0 }
    if (ty === 2) {
      const p0 = m.p0 ?? [0.5, 0.2], p1 = m.p1 ?? [0.5, 0.55]
      u.MB.set([p0[0], p0[1], p1[0], p1[1]], k)
    } else if (ty === 3) {
      const c = m.c ?? [0.5, 0.5], r = m.r ?? [0.3, 0.3]
      u.MB.set([c[0], c[1], r[0], r[1]], k)
      u.MC.set([(m.rot ?? 0) * Math.PI / 180, (m.feather ?? 55) / 100, 0, 0], k)
    } else if (ty === 4) {
      const lo = m.lo ?? 60, hi = m.hi ?? 100, smooth = m.smooth ?? 30
      u.MB.set([lo / 100, hi / 100, 0.01 + smooth / 100 * 0.3, 0], k)
    } else if (ty === 5) {
      const lab = m.lab ?? [0.6, 0, 0], tol = m.tol ?? 30
      u.MB.set([lab[0], lab[1], lab[2], 0], k)
      u.MC.set([0.03 + tol / 100 * 0.3, 0, 0, 0], k)
    }
    const A = m.adj
    u.M1.set([A.exposure, A.contrast / 100, A.highlights / 100, A.shadows / 100], k)
    u.M2.set([A.temp / 100, A.tint / 100, A.saturation / 100, A.clarity / 100 * 0.8], k)
    u.M3.set([A.dehaze / 100, A.sharpen / 100 * 1.5, Math.max(0, A.blur || 0) / 100, (A.texture || 0) / 100], k)
    u.M4.set([(A.whites || 0) / 100, (A.blacks || 0) / 100, (A.hue || 0) / 100, Math.max(0, A.noise || 0) / 100], k)
    u.MC[k + 2] = m.groupInvert ? 1 : 0
    u.MC[k + 3] = i > 0 && m.op ? (ops[m.op] ?? 0) : 0
  }

  const sp = P.spots || []
  u.ns = Math.min(MAX_SPOTS, sp.length)
  u.SP = new Float32Array(MAX_SPOTS * 4); u.SS = new Float32Array(MAX_SPOTS * 4)
  for (let i = 0; i < u.ns; i++) {
    u.SP.set([sp[i].x, sp[i].y, sp[i].r, sp[i].c ? 1 : sp[i].g], i * 4)
    u.SS.set([sp[i].dx, sp[i].dy, sp[i].c ? 1 : 0, 0], i * 4)
  }
  u._e = e
  return u
}

export type Uniforms = ReturnType<typeof buildUniforms>
