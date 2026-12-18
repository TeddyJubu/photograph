export type Curve = [number, number][]
export type HslBand = [number, number, number]
export type GradeZone = [number, number, number]
export type Aspect = 'orig' | 'free' | '1:1' | '4:5' | '5:4' | '3:2' | '2:3' | '16:9' | '9:16'
export type MaskType = 'brush' | 'linear' | 'radial' | 'sky' | 'subject' | 'lum' | 'color' | 'layer'
export type MaskOp = 'add' | 'sub' | 'int'

export type MaskAdj = {
  exposure: number
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  temp: number
  tint: number
  hue: number
  saturation: number
  texture: number
  clarity: number
  dehaze: number
  sharpen: number
  noise: number
  blur: number
}

export type Mask = {
  id?: number
  type: MaskType
  name?: string
  on: boolean
  invert: boolean
  groupInvert?: boolean
  opacity: number
  adj: MaskAdj
  touch?: boolean
  op?: MaskOp
  raster?: Uint8Array
  base?: Uint8Array
  refined?: boolean
  edgeShift?: number
  edgeFeather?: number
  p0?: [number, number]
  p1?: [number, number]
  c?: [number, number]
  r?: [number, number]
  rot?: number
  feather?: number
  lo?: number
  hi?: number
  smooth?: number
  lab?: [number, number, number]
  tol?: number
}

export type Spot = {
  x: number
  y: number
  r: number
  dx: number
  dy: number
  g: number
  c?: number
}

export type Grade = {
  sh: GradeZone
  mid: GradeZone
  hi: GradeZone
  blend: number
  balance: number
}

export type Geometry = {
  crop: [number, number, number, number]
  angle: number
  rot: number
  flipH: boolean
  flipV: boolean
  perspV?: number
  perspH?: number
  aspect?: Aspect
}

export const MAX_MASKS = 10
export const MASK_RES = 768
export const MAX_SPOTS = 48

// Legacy index.html:2247-2263. Every numeric field of DEF.
const sliders = {
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  temp: 0, tint: 0, vibrance: 0, saturation: 0,
  texture: 0, clarity: 0, dehaze: 0, sharpen: 0, sharpRadius: 1, sharpDetail: 25, sharpMask: 0, nr: 0, nrColor: 0,
  lensDist: 0, lensVig: 0, defringeP: 0, defringeG: 0,
  pcHi: 0, pcLi: 0, pcDa: 0, pcSh: 0, pcS1: 25, pcS2: 50, pcS3: 75,
  vignette: 0, vigMid: 50, vigRound: 0, vigFeather: 50, grain: 0, grainSize: 25, grainRough: 50, ca: 0, halation: 0, bloom: 0,
  dust: 0, scratches: 0, leak: 0, leakType: 0, leakRot: 0, leakMode: 0, diffuse: 0, glow: 0,
  tilt: 0, tiltPos: 50, tiltWidth: 30, tiltAngle: 0, motion: 0, motionAngle: 0, fxSeed: 7,
  lookAmt: 70, lookMood: 0,
}
export type Sliders = typeof sliders

export const FRAME_STYLES = [
  ['none', 'None'], ['white', 'White'], ['black', 'Black'], ['color', 'Color'], ['film', 'Strip'],
  ['instant', 'Instant'], ['rounded', 'Rounded'], ['ticket', 'Ticket'], ['scrap', 'Scrapbook'], ['gallery', 'Gallery'],
] as const
export const FRAME_ASPECTS = ['fit', '1:1', '4:5', '9:16', '3:2'] as const
export const TEXT_FONTS = [
  ['sans', 'Grotesk', '600 {s}px "Inter", "Helvetica Neue", Arial, sans-serif'],
  ['serif', 'Didone', 'italic 400 {s}px "Playfair Display", "Didot", "Bodoni 72", Georgia, serif'],
  ['mono', 'Typewriter', '500 {s}px "Courier Prime", "American Typewriter", "Courier New", ui-monospace, monospace'],
  ['hand', 'Script', '500 {s}px "Caveat", "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive'],
  ['wide', 'Display', '800 {s}px "Archivo", "Helvetica Neue", Arial Black, sans-serif'],
  ['mast', 'Masthead', '700 {s}px "Playfair Display", "Didot", "Bodoni 72", Georgia, serif'],
] as const
export type FrameStyle = typeof FRAME_STYLES[number][0]
export type FrameAspect = typeof FRAME_ASPECTS[number]
export type TextFont = typeof TEXT_FONTS[number][0]
export type Frame = {
  style: FrameStyle; size: number; color: string; aspect: FrameAspect; date: boolean; dateText: string
}
export type TextLayer = {
  t: string; font: TextFont; size: number; x: number; y: number; color: string
  align: 'left' | 'center' | 'right'; ls?: number; up?: boolean
}

export type Recipe = Sliders & {
  look: string
  curve: Record<'rgb' | 'r' | 'g' | 'b', Curve>
  hsl: HslBand[]
  grade: Grade
  geo: Geometry
  masks: Mask[]
  spots: Spot[]
  frame: Frame
  text: TextLayer[]
}

export function newAdj(): MaskAdj {
  return {
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    temp: 0, tint: 0, hue: 0, saturation: 0, texture: 0, clarity: 0, dehaze: 0,
    sharpen: 0, noise: 0, blur: 0,
  }
}

const MASK_NAMES: Record<MaskType, string> = {
  brush: 'Brush', linear: 'Linear gradient', radial: 'Radial gradient',
  sky: 'Sky', subject: 'Subject', lum: 'Luminance range', color: 'Color range',
  layer: 'Adjustment layer',
}

// Legacy index.html:2720-2731. Kept deterministic: callers may pass an id in extra.
export function newMask(type: MaskType, extra: Partial<Mask> = {}): Mask {
  const m: Mask = {
    type, name: MASK_NAMES[type], on: true, invert: false, opacity: 100, adj: newAdj(),
  }
  if (type === 'linear') { m.p0 = [0.5, 0.2]; m.p1 = [0.5, 0.55] }
  if (type === 'radial') { m.c = [0.5, 0.5]; m.r = [0.3, 0.3]; m.rot = 0; m.feather = 55 }
  if (type === 'sky' || type === 'subject') m.feather = 15
  if (type === 'lum') { m.lo = 60; m.hi = 100; m.smooth = 30 }
  if (type === 'color') { m.lab = [0.6, 0, 0]; m.tol = 30 }
  return Object.assign(m, extra)
}

export function newRecipe(): Recipe {
  const identity = (): Curve => [[0, 0], [1, 1]]
  const zeroBand = (): HslBand => [0, 0, 0]
  const zeroZone = (): GradeZone => [0, 0, 0]
  return {
    ...sliders,
    look: 'none',
    curve: { rgb: identity(), r: identity(), g: identity(), b: identity() },
    hsl: Array.from({ length: 8 }, zeroBand),
    grade: { sh: zeroZone(), mid: zeroZone(), hi: zeroZone(), blend: 50, balance: 0 },
    geo: {
      crop: [0, 0, 1, 1], angle: 0, rot: 0, flipH: false, flipV: false,
      perspV: 0, perspH: 0, aspect: 'orig',
    },
    masks: [],
    spots: [],
    frame: { style: 'none', size: 5, color: '#f3efe6', aspect: 'fit', date: false, dateText: '' },
    text: [],
  }
}

// Legacy RANGE min/max (index.html:2267-2275); step/decimals stay a UI concern.
const ranges: Partial<Record<keyof Sliders, [number, number]>> = {
  exposure: [-5, 5], sharpRadius: [0.5, 3], sharpDetail: [0, 100],
  defringeP: [0, 100], defringeG: [0, 100],
  pcS1: [5, 45], pcS2: [30, 70], pcS3: [55, 95],
  sharpen: [0, 150], sharpMask: [0, 100], nr: [0, 100], nrColor: [0, 100],
  vigMid: [0, 100], vigFeather: [0, 100], grain: [0, 100], grainSize: [0, 100],
  grainRough: [0, 100], halation: [0, 100], bloom: [0, 100], lookAmt: [0, 100],
  dust: [0, 100], scratches: [0, 100], leak: [0, 100], leakType: [0, 5],
  leakRot: [0, 360], leakMode: [0, 2], diffuse: [0, 100], glow: [0, 100],
  tilt: [0, 100], tiltPos: [0, 100], tiltWidth: [0, 100], tiltAngle: [-90, 90],
  motion: [0, 100], motionAngle: [0, 180], fxSeed: [0, 999],
}

export function rangeOf(key: keyof Sliders): [number, number] {
  return ranges[key] ?? [-100, 100]
}
