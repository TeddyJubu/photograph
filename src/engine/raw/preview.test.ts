import { expect, test } from 'vitest'
import { embeddedJpegs, tiffOrientation } from './preview'

test('chooses the largest complete JPEG, skipping thumbnails and truncated data', () => {
  function jpeg(width: number, height: number) {
    return [255, 216, 255, 192, 0, 7, 8, height >> 8, height & 255, width >> 8, width & 255,
      255, 218, 0, 2, 0, 255, 217]
  }
  const file = new Uint8Array([
    ...jpeg(64, 48), ...jpeg(320, 240), ...jpeg(800, 600), ...jpeg(960, 720).slice(0, -1),
  ])
  expect(embeddedJpegs(file)).toEqual([
    { start: 36, end: 54, w: 800, h: 600 },
    { start: 18, end: 36, w: 320, h: 240 },
  ])
})

test('reads TIFF rotation and safely defaults on broken offsets', () => {
  const data = Uint8Array.of(73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 18, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0)
  expect(tiffOrientation(data)).toBe(6)
  expect(tiffOrientation(data.slice(0, 9))).toBe(1)
})
