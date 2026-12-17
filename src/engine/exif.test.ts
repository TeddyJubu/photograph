import { describe, expect, it } from 'vitest'
import { exifFromRaw, exifLine, readExif, withExif, type Exif } from './exif'

const jpegBlob = () =>
  new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })

describe('readExif', () => {
  it('returns an empty object for non-JPEG and truncated inputs', () => {
    expect(readExif(new ArrayBuffer(0))).toEqual({})
    expect(readExif(new Uint8Array([0xff]).buffer)).toEqual({})
    expect(readExif(new Uint8Array([0xff, 0xd8]).buffer)).toEqual({})
    expect(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toEqual({})
    expect(
      readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20, 0x45, 0x78, 0x69, 0x66]).buffer),
    ).toEqual({})
  })

  it('handles malformed IFD entries without throwing', () => {
    // APP1 with Exif signature, little-endian TIFF header, IFD count 200 but no entries.
    const bytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe1, 0x00, 0x12, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0xc8, 0x00,
    ])
    expect(() => readExif(bytes.buffer)).not.toThrow()
    expect(readExif(bytes.buffer)).toEqual({})

    // A single make entry pointing far outside the buffer.
    const outOfRange = new Uint8Array(8 + 2 + 12 + 4)
    const v = new DataView(outOfRange.buffer)
    outOfRange.set([0x49, 0x49], 0)
    v.setUint16(2, 42, true)
    v.setUint32(4, 8, true)
    v.setUint16(8, 1, true)
    v.setUint16(10, 0x010f, true)
    v.setUint16(12, 2, true)
    v.setUint32(14, 50, true)
    v.setUint32(18, 9999, true)
    const seg = new Uint8Array(12 + outOfRange.length)
    seg.set([0xff, 0xd8, 0xff, 0xe1])
    const L = 2 + 6 + outOfRange.length
    seg[4] = L >> 8
    seg[5] = L & 255
    seg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6)
    seg.set(outOfRange, 12)
    expect(() => readExif(seg.buffer)).not.toThrow()
    expect(readExif(seg.buffer)).toEqual({})
  })

  it('reads a big-endian TIFF APP1 segment', () => {
    const tiff = new Uint8Array(44)
    const v = new DataView(tiff.buffer)
    tiff.set([0x4d, 0x4d], 0)
    v.setUint16(2, 42, false)
    v.setUint32(4, 8, false)
    v.setUint16(8, 2, false)
    // Make: ASCII "Nikon\0" at offset 38.
    v.setUint16(10, 0x010f, false)
    v.setUint16(12, 2, false)
    v.setUint32(14, 6, false)
    v.setUint32(18, 38, false)
    // Orientation: SHORT 6 inline.
    v.setUint16(22, 0x0112, false)
    v.setUint16(24, 3, false)
    v.setUint32(26, 1, false)
    v.setUint16(30, 6, false)
    tiff.set([0x4e, 0x69, 0x6b, 0x6f, 0x6e, 0], 38)
    const jpeg = new Uint8Array(12 + tiff.length)
    jpeg.set([0xff, 0xd8, 0xff, 0xe1])
    const L = 2 + 6 + tiff.length
    jpeg[4] = L >> 8
    jpeg[5] = L & 255
    jpeg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6)
    jpeg.set(tiff, 12)
    expect(readExif(jpeg.buffer)).toEqual({ make: 'Nikon', orientation: 6 })
  })
})

describe('exifLine', () => {
  it('formats camera, lens, exposure, aperture, ISO and focal length like legacy', () => {
    expect(exifLine(null)).toBe('')
    expect(exifLine({})).toBe('')
    expect(
      exifLine({
        make: 'Canon',
        model: 'Canon EOS R5',
        lens: 'RF 35mm F1.8 MACRO IS STM',
        exposureTime: 1 / 250,
        fNumber: 2.8,
        iso: 400,
        focalLength: 35,
      }),
    ).toBe('Canon EOS R5  ·  RF 35mm F1.8 MACRO IS STM  ·  1/250 s  ·  f/2.8  ·  ISO 400  ·  35 mm')
  })

  it('deduplicates a repeated make prefix and handles long exposures and rounding', () => {
    expect(exifLine({ make: 'Canon', model: 'canon EOS R5' })).toBe('Canon EOS R5')
    expect(exifLine({ exposureTime: 0.5 })).toBe('0.5 s')
    expect(exifLine({ exposureTime: 2 })).toBe('2 s')
    expect(exifLine({ fNumber: 2 })).toBe('f/2')
    expect(exifLine({ focalLength: 34.6 })).toBe('35 mm')
  })
})

describe('exifFromRaw', () => {
  it('maps canonical camera and exposure metadata', () => {
    expect(exifFromRaw(null)).toBeNull()
    expect(exifFromRaw(undefined)).toBeNull()
    const out = exifFromRaw({
      camera: {
        make: 'Canon',
        canonicalMake: 'Canon',
        model: 'EOS R5',
        canonicalModel: 'Canon EOS R5',
      },
      lens: { model: 'L'.repeat(70) },
      exposure: {
        exposureTime: 1 / 250,
        fNumber: 2.8,
        iso: 400,
        focalLength: 35,
        focalLength35mm: 35,
        exposureBias: 0,
      },
      captureTime: '2024-05-06T07:08:09.123Z',
      format: 'dng',
    })
    expect(out).toEqual({
      make: 'Canon',
      model: 'Canon EOS R5',
      lens: 'L'.repeat(60),
      exposureTime: 1 / 250,
      fNumber: 2.8,
      iso: 400,
      focalLength: 35,
      focal35: 35,
      bias: 0,
      taken: '2024:05:06 07:08:09',
      raw: 'DNG',
    })
  })

  it('falls back to raw camera names and a RAW format label', () => {
    expect(exifFromRaw({ camera: { make: 'Nikon', model: 'Z8' }, format: '' })).toEqual({
      make: 'Nikon',
      model: 'Z8',
      raw: 'RAW',
    })
  })
})

describe('withExif', () => {
  it('writes a fresh APP1 segment that readExif can roundtrip', async () => {
    const exif: Exif = {
      make: 'Canon',
      model: 'Canon EOS R5',
      lens: 'RF 35mm F1.8 MACRO IS STM',
      exposureTime: 0.004,
      fNumber: 2.8,
      iso: 400,
      taken: '2024:05:06 07:08:09',
      bias: -0.7,
      focalLength: 35,
      focal35: 35,
      orientation: 6,
    }
    const blob = await withExif(
      jpegBlob(),
      { exif },
      { artist: 'Ada Lovelace', copyright: '© 2024 Ada', w: 6000, h: 4000 },
    )
    expect(blob.type).toBe('image/jpeg')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(Array.from(bytes.slice(0, 4))).toEqual([0xff, 0xd8, 0xff, 0xe1])
    expect(Array.from(bytes.slice(-2))).toEqual([0xff, 0xd9])
    const text = new TextDecoder('latin1').decode(bytes)
    expect(text).toContain('Ada Lovelace')
    expect(text).toContain('? 2024 Ada')
    expect(text).not.toContain('©')
    expect(text).toContain('Photograph')

    const parsed = readExif(await blob.arrayBuffer())
    expect(parsed.make).toBe('Canon')
    expect(parsed.model).toBe('Canon EOS R5')
    expect(parsed.lens).toBe('RF 35mm F1.8 MACRO IS STM')
    expect(parsed.orientation).toBe(1)
    expect(parsed.software).toBe('Photograph')
    expect(parsed.taken).toBe('2024:05:06 07:08:09')
    expect(parsed.iso).toBe(400)
    expect(parsed.focal35).toBe(35)
    expect(parsed.exposureTime).toBeCloseTo(0.004, 8)
    expect(parsed.fNumber).toBeCloseTo(2.8, 8)
    expect(parsed.bias).toBeCloseTo(-0.7, 8)
    expect(parsed.focalLength).toBeCloseTo(35, 8)
  })

  it('does not copy previous metadata when re-writing', async () => {
    const first = await withExif(
      jpegBlob(),
      { exif: { make: 'Old', model: 'OldCam', iso: 100 } },
      { w: 10, h: 10 },
    )
    const second = await withExif(first, { exif: { make: 'New' } }, { w: 20, h: 20 })
    const bytes = await second.arrayBuffer()
    const raw = new TextDecoder().decode(bytes)
    expect(raw).not.toContain('OldCam')
    expect(raw.split('Exif\0\0')).toHaveLength(2)
    const parsed = readExif(bytes)
    expect(parsed).toEqual({ make: 'New', orientation: 1, software: 'Photograph' })
  })

  it('replaces multiple Exif segments without touching XMP or compressed image bytes', async () => {
    const prior = await withExif(jpegBlob(), { exif: { make: 'Private' } }, { w: 1, h: 1 })
    const exif = prior.slice(2, -2)
    const xmp = new Uint8Array([255, 225, 0, 5, 88, 77, 80])
    const scan = new Uint8Array([255, 218, 0, 2, 17, 255, 0, 225, 22, 255, 217])
    const input = new Blob([prior.slice(0, 2), exif, xmp, exif, scan], { type: 'image/jpeg' })
    const output = await withExif(input, {}, { w: 1, h: 1 })
    const expected = await withExif(jpegBlob(), {}, { w: 1, h: 1 })
    const clean = new Blob([expected.slice(0, -2), xmp, scan])
    expect(new Uint8Array(await output.arrayBuffer())).toEqual(new Uint8Array(await clean.arrayBuffer()))
  })

  it('leaves non-JPEG blobs untouched', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
    expect(await withExif(png, {}, { w: 10, h: 10 })).toBe(png)
    const fake = new Blob([new Uint8Array([0, 1, 2, 3])], { type: 'image/jpeg' })
    expect(await withExif(fake, {}, { w: 10, h: 10 })).toBe(fake)
    const short = new Blob([new Uint8Array([0xff])], { type: 'image/jpeg' })
    expect(await withExif(short, {}, { w: 10, h: 10 })).toBe(short)
  })

  it('reads every truncated prefix of a written JPEG without throwing', async () => {
    const blob = await withExif(
      jpegBlob(),
      { exif: { make: 'Nikon', model: 'Z8', lens: 'NIKKOR Z 50mm f/1.8 S', iso: 800 } },
      { artist: 'Test', copyright: 'Test', w: 100, h: 100 },
    )
    const bytes = new Uint8Array(await blob.arrayBuffer())
    for (let n = 0; n < bytes.length; n++) {
      const prefix = bytes.slice(0, n)
      expect(() => readExif(prefix.buffer)).not.toThrow()
      expect(typeof readExif(prefix.buffer)).toBe('object')
    }
    expect(readExif(bytes.buffer)).toMatchObject({
      make: 'Nikon',
      model: 'Z8',
      lens: 'NIKKOR Z 50mm f/1.8 S',
      iso: 800,
    })
  })
})
