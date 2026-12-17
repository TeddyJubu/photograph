export type Curve = [number, number][]
export type Geometry = {
  crop: [number, number, number, number]
  angle: number
  rot: number
  flipH: boolean
  flipV: boolean
}

// DEF and RANGE subset used by cpuRender and the built-in look adjustments.
const sliders = {
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  temp: 0, tint: 0, vibrance: 0, saturation: 0, clarity: 0,
  pcHi: 0, pcLi: 0, pcDa: 0, pcSh: 0, pcS1: 25, pcS2: 50, pcS3: 75,
  vignette: 0, vigMid: 50, vigFeather: 50, grain: 0, grainSize: 25, grainRough: 50,
  halation: 0, bloom: 0, glow: 0, lookAmt: 70, lookMood: 0,
}
export type Sliders = typeof sliders
export type Recipe = Sliders & {
  look: string
  curve: Record<'rgb' | 'r' | 'g' | 'b', Curve>
  geo: Geometry
}

export function newRecipe(): Recipe {
  const identity = (): Curve => [[0, 0], [1, 1]]
  return {
    ...sliders,
    look: 'none',
    curve: { rgb: identity(), r: identity(), g: identity(), b: identity() },
    geo: { crop: [0, 0, 1, 1], angle: 0, rot: 0, flipH: false, flipV: false },
  }
}

const ranges: Partial<Record<keyof Sliders, [number, number]>> = {
  exposure: [-5, 5], pcS1: [5, 45], pcS2: [30, 70], pcS3: [55, 95],
  vigMid: [0, 100], vigFeather: [0, 100], grain: [0, 100], grainSize: [0, 100],
  grainRough: [0, 100], halation: [0, 100], bloom: [0, 100], glow: [0, 100], lookAmt: [0, 100],
}

export function rangeOf(key: keyof Sliders): [number, number] {
  return ranges[key] ?? [-100, 100]
}
