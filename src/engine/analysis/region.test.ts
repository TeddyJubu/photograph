import { describe, expect, it } from 'vitest'
import type { PixelGrid } from './mask-grid'
import { geodesic, growRegion, type Box } from './region'

function makeGrid(
  w: number,
  h: number,
  paint: (x: number, y: number) => readonly [number, number, number],
): PixelGrid {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const [r, g, b] = paint(x, y)
      px[i] = r
      px[i + 1] = g
      px[i + 2] = b
      px[i + 3] = 255
    }
  }
  return { px, w, h }
}

const inSquare = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1

const objectGrid = () =>
  makeGrid(48, 48, (x, y) =>
    inSquare(x, y, 17, 17, 31, 31) ? [230, 210, 190] : [24, 24, 24],
  )

describe('geodesic', () => {
  it('accumulates edge cost and honors the block mask', () => {
    const cost = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8])
    const D = geodesic(cost, 4, 2, [0], null)
    expect(D[0]).toBe(0)
    expect(D[1]).toBeCloseTo(1.5, 5)
    expect(D[4]).toBeCloseTo(3, 5)
    expect(D[2]).toBeCloseTo(4, 5)

    const blocked = new Uint8Array(8)
    blocked[1] = 1
    const Db = geodesic(cost, 4, 2, [0], blocked)
    expect(Db[1]).toBe(1e9)
    expect(Db[2]).toBeCloseTo(20, 4)

    const Ds = geodesic(cost, 4, 2, [-1, 1, 99, 0, 0], blocked)
    expect(Ds[0]).toBe(0)
    expect(Ds[1]).toBe(1e9)

    const none = geodesic(cost, 4, 2, [1, -3, 100], blocked)
    expect(Array.from(none)).toEqual(new Array(8).fill(1e9))
  })
})

describe('growRegion', () => {
  it('grows from a foreground seed and excludes negative background seeds', () => {
    const grid = makeGrid(48, 48, (x, y) => {
      if (inSquare(x, y, 10, 20, 18, 28) || inSquare(x, y, 30, 20, 38, 28)) return [230, 210, 190]
      return [24, 24, 24]
    })
    const r = growRegion(grid, [[14 / 47, 24 / 47]], [[34 / 47, 24 / 47]], [])
    const a = 24 * 48 + 14
    const b = 24 * 48 + 34
    expect(r.w).toBe(48)
    expect(r.h).toBe(48)
    expect(r.q).toHaveLength(48 * 48)
    expect(r.q[a]).toBeGreaterThan(0.8)
    expect(r.q[b]).toBeLessThan(0.1)
    expect(r.Df[a]).toBe(0)
    // A negative seed on the other square replaces the implicit border seeds.
    // Marking the canvas too isolates the first square. Values from legacy growRegion.
    expect(r.cover).toBeCloseTo(0.42267132424199694, 10)
    const isolated = growRegion(grid, [[14 / 47, 24 / 47]], [[34 / 47, 24 / 47], [0, 0]], [])
    expect(isolated.cover).toBeCloseTo(0.03673985036026453, 10)
    expect(r.maxD).toBeGreaterThan(0)
  })

  it('seeds from boxes and blocks everything outside them', () => {
    const r = growRegion(objectGrid(), [], [], [[0.2, 0.2, 0.8, 0.8] as Box])
    const center = 24 * 48 + 24
    const corner = 48 + 1
    expect(r.q[center]).toBeGreaterThan(0.8)
    expect(r.q[corner]).toBeLessThan(0.05)
    expect(r.Df[corner]).toBe(1e9)
    expect(r.Df[center]).toBe(0)
    expect(r.cover).toBeGreaterThan(0.05)
    expect(r.cover).toBeLessThan(0.5)
  })

  it('uses the frame border as background when none is given', () => {
    const r = growRegion(objectGrid(), [[0.5, 0.5]], [], [])
    const center = 24 * 48 + 24
    const corner = 2 * 48 + 2
    expect(r.q[center]).toBeGreaterThan(0.8)
    expect(r.q[corner]).toBeLessThan(0.1)
    expect(r.Df[corner]).toBeLessThan(1e8)
    expect(r.cover).toBeGreaterThan(0.05)
    expect(r.cover).toBeLessThan(0.5)
  })
})
