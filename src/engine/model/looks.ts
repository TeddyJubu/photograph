import { clamp } from '../math/color'
import { rangeOf, type GradeZone, type Recipe, type Sliders } from './recipe'

type Pair = readonly [number, number]
type Adjustments = Readonly<Partial<Sliders>>
type Family = keyof typeof MOODS
export type Look = Readonly<{
  id: string
  name: string
  tag: string
  legacy?: boolean
  mine?: boolean
  fam?: Family
  adj?: Adjustments
  fx?: Adjustments
  mtx?: readonly number[]
  sat?: number
  mono?: readonly number[]
  cm?: readonly Pair[]
  cr?: readonly Pair[]
  cg?: readonly Pair[]
  cb?: readonly Pair[]
  ts?: Pair
  th?: Pair
  hsl?: readonly (readonly number[])[]
}>

export const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1] as const

// Legacy index.html:2339-2414. Normalize dye crosstalk row by row.
function xt(a: Pair, b: Pair, c: Pair) {
  const m = [1, a[0], a[1], b[0], 1, b[1], c[0], c[1], 1]
  for (let r = 0; r < 3; r++) {
    const s = m[r * 3] + m[r * 3 + 1] + m[r * 3 + 2]
    for (let k = 0; k < 3; k++) m[r * 3 + k] /= s
  }
  return m
}

const LOOKS: readonly Look[] = [
  { id: 'none', name: 'None', tag: '' },
  { id: 'marigold', legacy: true, fam: 'Classic', name: 'Marigold 64', tag: 'slide', adj: { contrast: 16, vibrance: 8 }, mtx: xt([-.06, -.02], [-.04, -.03], [-.02, -.08]), sat: .05,
    cm: [[0, 0], [.22, .17], [.5, .5], [.8, .86], [1, 1]], cr: [[0, .0], [.5, .52], [1, 1]], cb: [[0, .012], [.5, .47], [1, .965]], ts: [0.004, -0.012], th: [0.008, 0.018], fx: { grain: 10, grainSize: 14, grainRough: 30, vignette: -10 } },
  { id: 'verde', fam: 'Classic', name: 'Verde 400', tag: 'fresh greens', adj: { contrast: 4, highlights: -18, shadows: 10 }, mtx: xt([.06, 0], [.02, .04], [0, .10]), sat: -.06,
    cm: [[0, .025], [.25, .24], [.75, .78], [1, .975]], cg: [[0, 0], [.4, .425], [1, 1]], cb: [[0, .02], [.5, .47], [1, .95]], ts: [-0.012, 0.004], th: [0.004, 0.014], fx: { grain: 24, grainSize: 30, grainRough: 45 } },
  { id: 'pacific', fam: 'Classic', name: 'Pacific 160', tag: 'portrait', adj: { contrast: -8, highlights: -22, shadows: 16, vibrance: 6 }, mtx: xt([.05, .02], [.05, .03], [.03, .07]), sat: -.10,
    cm: [[0, .04], [.3, .31], [.7, .74], [1, .97]], cr: [[0, 0], [.6, .625], [1, 1]], ts: [-0.006, -0.014], th: [0.010, 0.012], fx: { grain: 12, grainSize: 22, grainRough: 35 } },
  { id: 'lamplight', fam: 'Night', name: 'Lamplight 800', tag: 'blue night', adj: { contrast: 8, shadows: 8, temp: -2, exposure: -0.15 }, mtx: xt([.04, -.02], [.02, .06], [-.02, .10]), sat: .04,
    cm: [[0, .03], [.2, .17], [.7, .74], [1, .945]], cb: [[0, .035], [.4, .43], [1, .94]], cr: [[0, 0], [.7, .735], [1, .965]], ts: [-0.022, -0.018], th: [0.008, 0.012], fx: { grain: 34, grainSize: 40, grainRough: 55, halation: 30, bloom: 8 } },
  { id: 'postcard', legacy: true, fam: 'Faded', name: 'Postcard 74', tag: 'faded', adj: { contrast: -16, highlights: -14, vibrance: -8, temp: 10 }, mtx: xt([.10, .03], [.08, .04], [.05, .12]), sat: -.18,
    cm: [[0, .105], [.3, .33], [.75, .76], [1, .925]], cb: [[0, .03], [.5, .45], [1, .88]], cg: [[0, .012], [1, .97]], ts: [0.010, 0.010], th: [0.006, 0.030], fx: { grain: 30, grainSize: 46, grainRough: 60, vignette: -16, bloom: 10 } },
  { id: 'cyanite', legacy: true, fam: 'Cinematic', name: 'Cyanite', tag: 'bleach bypass', adj: { contrast: 34, highlights: -10, clarity: 14 }, mtx: I3, sat: -.52,
    cm: [[0, 0], [.2, .13], [.8, .88], [1, 1]], ts: [-0.010, -0.012], th: [0, 0.004], fx: { grain: 26, grainSize: 30, grainRough: 50 } },
  { id: 'rosewater', legacy: true, fam: 'Faded', name: 'Rosewater', tag: 'pastel', adj: { contrast: -10, shadows: 20, highlights: -10, exposure: 0.15 }, mtx: xt([.04, .06], [.08, .06], [.06, .02]), sat: -.14,
    cm: [[0, .06], [.5, .54], [1, .985]], cr: [[0, .01], [.5, .525], [1, 1]], cg: [[0, 0], [.5, .49], [1, .985]], ts: [0.014, -0.006], th: [0.012, 0.008], fx: { grain: 8, grainSize: 18, grainRough: 30, bloom: 12 } },
  { id: 'crossbath', legacy: true, fam: 'Classic', name: 'Cross Bath', tag: 'cross process', adj: { contrast: 26, vibrance: 10 }, mtx: xt([-.06, .02], [.04, -.08], [.10, .02]), sat: .12,
    cm: [[0, 0], [.25, .19], [.75, .83], [1, 1]], cr: [[0, 0], [.35, .28], [.7, .78], [1, 1]], cg: [[0, .02], [.5, .56], [1, 1]], cb: [[0, .09], [.5, .44], [1, .82]], ts: [-0.016, 0.004], th: [-0.004, 0.034], fx: { grain: 18, grainSize: 26, grainRough: 50, vignette: -14 } },
  { id: 'peelapart', legacy: true, fam: 'Faded', name: 'Peel-Apart', tag: 'instant', adj: { contrast: 6, highlights: -26, shadows: 6 }, mtx: xt([.07, .05], [.06, .07], [.02, .12]), sat: -.12,
    cm: [[0, .07], [.25, .245], [.7, .78], [1, .955]], cb: [[0, .05], [.5, .47], [1, .90]], cr: [[0, 0], [.5, .51], [1, .985]], ts: [-0.008, -0.020], th: [0.012, 0.026], fx: { grain: 14, grainSize: 34, grainRough: 40, vignette: -22, bloom: 20, halation: 12 } },
  { id: 'ashgrove', fam: 'Mono', name: 'Ashgrove 100', tag: 'soft mono', adj: { contrast: 10 }, mtx: I3, sat: 0, mono: [.30, .56, .14],
    cm: [[0, .012], [.25, .22], [.75, .79], [1, .99]], ts: [0, 0], th: [0, 0], fx: { grain: 14, grainSize: 16, grainRough: 30 } },
  { id: 'cinder', legacy: true, fam: 'Mono', name: 'Cinder 400', tag: 'B&W punchy', adj: { contrast: 36, clarity: 12, blacks: -8 }, mtx: I3, sat: 0, mono: [.48, .44, .08],
    cm: [[0, 0], [.2, .12], [.5, .5], [.8, .89], [1, 1]], ts: [0, 0], th: [0, 0], fx: { grain: 52, grainSize: 44, grainRough: 70, vignette: -12 } },
  { id: 'selenium', legacy: true, fam: 'Mono', name: 'Selenium', tag: 'B&W toned', adj: { contrast: 16, shadows: 6 }, mtx: I3, sat: 0, mono: [.25, .60, .15],
    cm: [[0, .02], [.3, .27], [.75, .79], [1, .975]], ts: [0.006, -0.022], th: [0.006, 0.020], fx: { grain: 22, grainSize: 26, grainRough: 45 } },
  { id: 'amber', legacy: true, fam: 'Warm', name: 'Amberline', tag: 'warm print', adj: { contrast: 8, highlights: -12, shadows: 8, temp: 14, vibrance: 6 }, mtx: xt([.06, -.02], [.03, .02], [-.02, .08]), sat: .02,
    cm: [[0, .02], [.3, .29], [.75, .79], [1, .98]], cr: [[0, .01], [.5, .53], [1, 1]], cb: [[0, 0], [.5, .46], [1, .93]], ts: [0.010, 0.004], th: [0.004, 0.026], fx: { grain: 12, grainSize: 22, grainRough: 35, bloom: 8 } },
  // round 5: looks with a distinct sky and foliage response each (hsl bands: red, orange, yellow, green, aqua, blue, purple, magenta)
  { id: 'saturday', fam: 'Classic', name: 'Saturday 64', tag: 'rich colour', adj: { contrast: 14, highlights: -12, shadows: 4, vibrance: 6 }, mtx: xt([-.03, -.01], [-.02, -.02], [-.01, -.04]), sat: .02,
    hsl: [[2, 10, -4], [0, 0, 0], [-4, 6, -2], [-8, 10, -8], [0, 6, -4], [-4, 16, -8], [0, 0, 0], [0, 6, 0]],
    cm: [[0, 0], [.22, .19], [.5, .5], [.8, .84], [1, 1]], cb: [[0, .01], [.5, .49], [1, .98]], ts: [-0.004, -0.010], th: [0.004, 0.010], fx: { grain: 10, grainSize: 14, grainRough: 30, vignette: -12 } },
  { id: 'apricot', fam: 'Warm', name: 'Apricot 200', tag: 'soft warm', adj: { contrast: -4, highlights: -18, shadows: 12, exposure: 0.08, temp: 6 }, mtx: xt([.03, .0], [.02, .01], [.0, .05]), sat: -.04,
    hsl: [[0, 0, 0], [0, 4, 4], [-10, 8, 4], [-6, 8, 0], [-10, 10, 0], [-8, 10, -2], [0, 0, 0], [0, 0, 0]],
    cm: [[0, .03], [.3, .32], [.75, .78], [1, .975]], cr: [[0, .01], [.5, .52], [1, 1]], cb: [[0, .02], [.5, .47], [1, .94]], ts: [0.004, 0.002], th: [0.012, 0.016], fx: { grain: 10, grainSize: 22, grainRough: 30, bloom: 10 } },
  { id: 'nordlys', fam: 'Cool', name: 'Nordlys', tag: 'crisp cool', adj: { contrast: 10, highlights: -14, shadows: 6, temp: -8, vibrance: 6 }, mtx: I3, sat: 0,
    hsl: [[0, -4, 0], [0, 0, 0], [8, -14, 0], [14, 4, -6], [-6, 10, -4], [-8, 12, -8], [0, -6, 0], [0, -10, 0]],
    cm: [[0, .01], [.25, .22], [.75, .79], [1, 1]], cb: [[0, .02], [.5, .51], [1, 1]], ts: [-0.010, -0.014], th: [-0.002, -0.002], fx: { grain: 6, grainSize: 14, grainRough: 25 } },
  { id: 'paper', fam: 'Faded', name: 'Paper Moon', tag: 'pastel matte', adj: { contrast: -10, highlights: -16, shadows: 14, exposure: 0.06 }, mtx: xt([.03, .02], [.02, .02], [.02, .04]), sat: -.10,
    hsl: [[-4, -6, 2], [0, 0, 2], [6, -8, 2], [16, -18, 4], [0, -4, 2], [-6, -4, 6], [0, 0, 0], [-6, 0, 2]],
    cm: [[0, .08], [.3, .34], [.75, .78], [1, .965]], cr: [[0, 0], [.5, .51], [1, 1]], cg: [[0, .012], [.5, .5], [1, .985]], cb: [[0, .04], [.5, .5], [1, .97]], ts: [-0.016, -0.010], th: [0.010, 0.004], fx: { grain: 12, grainSize: 26, grainRough: 35, bloom: 8 } },
  { id: 'goldenhr', fam: 'Warm', name: 'Golden Hour', tag: 'late sun', adj: { contrast: 6, highlights: -20, shadows: 14, temp: 5, tint: 1, vibrance: 8 }, mtx: xt([.03, .0], [.02, .01], [.0, .04]), sat: .04,
    hsl: [[0, 4, 0], [0, 6, 2], [-6, 10, 2], [2, 6, -6], [-6, 12, -4], [-6, 24, -12], [0, 0, 0], [0, 0, 0]],
    cm: [[0, .03], [.25, .26], [.7, .75], [1, .975]], cr: [[0, .015], [.5, .54], [1, 1]], cb: [[0, 0], [.5, .465], [1, .93]], ts: [0.010, 0.008], th: [0.004, 0.014], fx: { grain: 8, grainSize: 18, grainRough: 30, bloom: 8, halation: 8 } },
  { id: 'sienna', fam: 'Warm', name: 'Sienna', tag: 'terracotta', adj: { contrast: 14, highlights: -10, temp: 4, vibrance: 2 }, mtx: xt([.06, .0], [.04, .01], [.01, .06]), sat: -.04,
    hsl: [[4, 12, -4], [0, 4, 0], [-6, 0, -4], [4, 6, -10], [0, 4, -6], [-4, 10, -10], [0, 0, 0], [0, 0, 0]],
    cm: [[0, .025], [.25, .22], [.75, .8], [1, .97]], cr: [[0, .02], [.45, .49], [1, 1]], cg: [[0, 0], [.5, .49], [1, .98]], cb: [[0, .01], [.5, .44], [1, .9]], ts: [0.018, 0.012], th: [0.006, 0.022], fx: { grain: 16, grainSize: 26, grainRough: 40, vignette: -10 } },
  { id: 'glacier', legacy: true, fam: 'Cool', name: 'Glacier', tag: 'clean cool', adj: { contrast: 10, highlights: -10, temp: -16, vibrance: 4, exposure: 0.05 }, mtx: xt([.02, .04], [.02, .02], [.04, .02]), sat: -.06,
    cm: [[0, .015], [.3, .29], [.75, .8], [1, 1]], cb: [[0, .025], [.5, .53], [1, 1]], cr: [[0, 0], [.5, .48], [1, .98]], ts: [-0.012, -0.010], th: [-0.006, -0.004], fx: { grain: 6, grainSize: 14, grainRough: 25 } },
  { id: 'nordic', legacy: true, fam: 'Cool', name: 'Fjord', tag: 'muted blue-green', adj: { contrast: -4, highlights: -18, shadows: 12, temp: -8, vibrance: -10 }, mtx: xt([.06, .04], [.03, .05], [.04, .06]), sat: -.22,
    cm: [[0, .05], [.3, .32], [.75, .77], [1, .96]], cg: [[0, .01], [.5, .51], [1, .99]], cb: [[0, .04], [.5, .51], [1, .97]], ts: [-0.016, -0.004], th: [-0.002, 0.006], fx: { grain: 14, grainSize: 24, grainRough: 40 } },
  { id: 'haze', legacy: true, fam: 'Cool', name: 'Overcast', tag: 'soft cool', adj: { contrast: -14, highlights: -16, shadows: 18, temp: -6, exposure: 0.1 }, mtx: xt([.05, .05], [.05, .05], [.05, .05]), sat: -.16,
    cm: [[0, .07], [.4, .43], [1, .96]], cb: [[0, .03], [1, .99]], ts: [-0.010, -0.008], th: [-0.002, 0.004], fx: { grain: 10, grainSize: 20, grainRough: 30, bloom: 10 } },
  { id: 'linen', legacy: true, fam: 'Faded', name: 'Linen', tag: 'airy matte', adj: { contrast: -18, highlights: -8, shadows: 22, exposure: 0.18, vibrance: -12, temp: 6 }, mtx: xt([.06, .05], [.05, .05], [.05, .07]), sat: -.2,
    cm: [[0, .11], [.35, .4], [.8, .83], [1, .97]], cr: [[0, .01], [1, 1]], cb: [[0, 0], [1, .95]], ts: [0.008, 0.004], th: [0.004, 0.014], fx: { grain: 10, grainSize: 22, grainRough: 30, bloom: 8 } },
  { id: 'tealhour', fam: 'Cinematic', name: 'Teal Hour', tag: 'teal and orange', adj: { contrast: 16, highlights: -14, shadows: 4, vibrance: 4 }, mtx: I3, sat: 0,
    hsl: [[8, 6, 0], [0, 4, 2], [-30, -30, -10], [40, -36, -12], [10, 14, -6], [-24, 6, -4], [0, -20, 0], [0, -10, 0]],
    cm: [[0, .015], [.25, .2], [.75, .8], [1, .98]], cb: [[0, .035], [.3, .32], [.7, .69], [1, .96]], ts: [-0.036, -0.022], th: [0.010, 0.024], fx: { grain: 12, grainSize: 24, grainRough: 40, vignette: -14, halation: 8 } },
  { id: 'dusk', legacy: true, fam: 'Night', name: 'Dusk Reel', tag: 'tungsten night', adj: { contrast: 12, highlights: -20, shadows: -4, temp: -18, tint: 6 }, mtx: xt([.04, .02], [.03, .05], [.02, .1]), sat: -.04,
    cm: [[0, .03], [.25, .2], [.7, .74], [1, .96]], cb: [[0, .06], [.4, .44], [1, .96]], cr: [[0, 0], [.6, .62], [1, 1]], ts: [-0.020, -0.026], th: [0.014, 0.020], fx: { grain: 30, grainSize: 36, grainRough: 50, halation: 40, bloom: 14, vignette: -18 } },
  { id: 'neon', fam: 'Night', name: 'Neon Rain', tag: 'night city', adj: { contrast: 22, highlights: -16, shadows: -6, blacks: -14, vibrance: 14 }, mtx: xt([.02, -.03], [.0, .03], [-.04, .04]), sat: .06,
    hsl: [[10, 10, 0], [-6, 0, 0], [0, -40, -10], [30, -30, -10], [0, 14, 0], [-10, 16, 4], [10, 18, 4], [8, 10, 0]],
    cm: [[0, 0], [.18, .1], [.6, .63], [1, .965]], cg: [[0, .012], [.35, .34], [1, .985]], cb: [[0, .045], [.3, .31], [1, .97]], ts: [-0.026, -0.016], th: [0.004, 0.004], fx: { grain: 18, grainSize: 30, grainRough: 45, halation: 35, bloom: 14, glow: 4, vignette: -16 } },
  { id: 'sodium', fam: 'Night', name: 'Sodium', tag: 'street light', adj: { contrast: 14, highlights: -22, blacks: -10, temp: 1 }, mtx: xt([.03, -.02], [.02, .02], [-.03, .04]), sat: -.02,
    hsl: [[0, 6, 0], [0, 8, 0], [-8, 10, 0], [20, -8, -14], [-10, 12, -8], [-10, 18, -14], [0, 0, 0], [0, 0, 0]],
    cm: [[0, 0], [.2, .14], [.7, .74], [1, .985]], cr: [[0, 0], [.5, .53], [1, 1]], cb: [[0, .03], [.4, .395], [1, .94]], ts: [-0.018, -0.020], th: [0.006, 0.010], fx: { grain: 26, grainSize: 36, grainRough: 55, halation: 25, bloom: 10, vignette: -20 } },
  { id: 'noir', fam: 'Mono', name: 'Noir', tag: 'hard mono', adj: { contrast: 48, clarity: 18, blacks: -16, highlights: -12 }, mtx: I3, sat: 0, mono: [.40, .50, .10],
    cm: [[0, 0], [.2, .08], [.5, .5], [.8, .92], [1, 1]], ts: [0, 0], th: [0, 0], fx: { grain: 30, grainSize: 30, grainRough: 60, vignette: -26 } }
]

const FAM_ADJ: Partial<Record<Family, Adjustments>> = {
  Warm: { temp: 10, tint: 2 }, Cool: { temp: -12, tint: -1, vibrance: 4 },
  Faded: { blacks: 20, contrast: -12, saturation: -3 }, Cinematic: { contrast: 8, clarity: 4 },
  Night: { exposure: -0.6, blacks: -8 },
}

const MOODS = {
  Classic: { up: 'Punchier', down: 'Softer', d: { contrast: 26, clarity: 10, vibrance: 10, highlights: -6, blacks: -8 } },
  Warm: { up: 'Warmer', down: 'Cooler', d: { temp: 20, tint: 3, vibrance: 4 } },
  Cool: { up: 'Colder', down: 'Milder', d: { temp: -18, tint: -2, contrast: 6 } },
  Faded: { up: 'More faded', down: 'Less faded', d: { blacks: 26, contrast: -16, saturation: -10 } },
  Cinematic: { up: 'Bolder', down: 'Subtler', d: { contrast: 16, vibrance: 16, clarity: 6 } },
  Night: { up: 'Brighter', down: 'Darker', d: { exposure: 0.35, shadows: 16, bloom: 14 } },
  Mono: { up: 'Harder', down: 'Softer', d: { contrast: 32, clarity: 14, blacks: -12 } },
  Mine: { up: 'Punchier', down: 'Softer', d: { contrast: 24, vibrance: 10, clarity: 8 } }
}

export const lookIds = LOOKS.map(look => look.id) as readonly string[]

export function lookById(id: string): Look {
  return LOOKS.find(look => look.id === id) ?? LOOKS[0]
}

// Legacy index.html:2417-2419. Each family adds its own OKLab shadow/highlight tint.
const FAM_TONE: Partial<Record<Family, Pair>> = {
  Warm: [0.012, 0.036], Cool: [-0.01, -0.036], Cinematic: [-0.042, -0.02], Night: [-0.004, -0.03],
}

export function lookTone(L: Look): [GradeZone, GradeZone, GradeZone] {
  const t = !L.mine && L.fam ? FAM_TONE[L.fam] : undefined
  const s = L.ts ?? [0, 0], h = L.th ?? [0, 0]
  return [[s[0], s[1], 0], [h[0], h[1], 0], t ? [t[0], t[1], 0] : [0, 0, 0]]
}

export function effective(p: Recipe) {
  const look = lookById(p.look)
  const amount = p.look === 'none' ? 0 : p.lookAmt / 100
  const e = { ...p, _look: look, _a: amount }

  function apply(values: Adjustments, strength: number) {
    for (const key of Object.keys(values) as (keyof Sliders)[]) {
      if (key === 'grainSize' || key === 'grainRough') {
        if (p.grain === 0) e[key] = values[key]!
      } else {
        e[key] = clamp(e[key] + values[key]! * strength, ...rangeOf(key))
      }
    }
  }

  if (amount > 0) {
    const family = look.fam ?? 'Mine'
    const signature = FAM_ADJ[family]
    if (look.adj) apply(look.adj, amount)
    if (signature) apply(signature, amount)
    if (look.fx) apply(look.fx, amount)
    if (p.lookMood) apply(MOODS[family].d, p.lookMood / 100)
  }
  return e
}
