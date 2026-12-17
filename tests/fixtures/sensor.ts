// In-memory synthetic CFA DNG for the opt-in full-size RAW stress test.
// The TIFF tag layout mirrors tests/fixtures/ramp.dng: little-endian, one
// uncompressed 16-bit RGGB strip, a linear brightness ramp, and no embedded
// JPEG preview that the app could use as a fallback.

export const STRESS_WIDTH = 6000
export const STRESS_HEIGHT = 4000
export const STRESS_FILENAME = 'synthetic-6000x4000.dng'

const BYTE = 1
const ASCII = 2
const SHORT = 3
const LONG = 4
const RATIONAL = 5
const SRATIONAL = 10

type Field = { type: number; count: number; data: Buffer }
type Entry = { tag: number; field: Field }

const align4 = (value: number) => (value + 3) & ~3

function bytes(...values: number[]): Field {
  return { type: BYTE, count: values.length, data: Buffer.from(values) }
}

function ascii(value: string): Field {
  const data = Buffer.from(`${value}\0`, 'ascii')
  return { type: ASCII, count: data.length, data }
}

function shorts(...values: number[]): Field {
  const data = Buffer.alloc(values.length * 2)
  values.forEach((value, index) => data.writeUInt16LE(value, index * 2))
  return { type: SHORT, count: values.length, data }
}

function longs(...values: number[]): Field {
  const data = Buffer.alloc(values.length * 4)
  values.forEach((value, index) => data.writeUInt32LE(value, index * 4))
  return { type: LONG, count: values.length, data }
}

function rationals(
  type: typeof RATIONAL | typeof SRATIONAL,
  values: readonly (readonly [number, number])[],
): Field {
  const data = Buffer.alloc(values.length * 8)
  values.forEach(([numerator, denominator], index) => {
    if (type === SRATIONAL) {
      data.writeInt32LE(numerator, index * 8)
      data.writeInt32LE(denominator, index * 8 + 4)
    } else {
      data.writeUInt32LE(numerator, index * 8)
      data.writeUInt32LE(denominator, index * 8 + 4)
    }
  })
  return { type, count: values.length, data }
}

export function makeSyntheticDng(width = STRESS_WIDTH, height = STRESS_HEIGHT): Buffer {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2) {
    throw new RangeError('Synthetic DNG dimensions must be integers of at least 2.')
  }
  const stripBytes = width * height * 2
  if (stripBytes > 0xffffffff) throw new RangeError('Synthetic DNG strip is too large for classic TIFF.')

  const ifdOffset = 8
  const entries: Entry[] = [
    { tag: 0x0100, field: longs(width) }, // ImageWidth
    { tag: 0x0101, field: longs(height) }, // ImageLength
    { tag: 0x0102, field: shorts(16) }, // BitsPerSample
    { tag: 0x0103, field: shorts(1) }, // Compression: none
    { tag: 0x0106, field: shorts(32803) }, // PhotometricInterpretation: CFA
    { tag: 0x010f, field: ascii('Photograph') }, // Make
    { tag: 0x0110, field: ascii('Stress Sensor') }, // Model
    { tag: 0x0111, field: longs(0) }, // StripOffsets, patched after layout
    { tag: 0x0115, field: shorts(1) }, // SamplesPerPixel
    { tag: 0x0116, field: longs(height) }, // RowsPerStrip
    { tag: 0x0117, field: longs(stripBytes) }, // StripByteCounts
    { tag: 0x011a, field: rationals(RATIONAL, [[1, 1]]) }, // XResolution
    { tag: 0x011b, field: rationals(RATIONAL, [[1, 1]]) }, // YResolution
    { tag: 0x0128, field: shorts(1) }, // ResolutionUnit: none
    { tag: 0x0131, field: ascii('Photograph stress fixture') }, // Software
    { tag: 0x828d, field: shorts(2, 2) }, // CFARepeatPatternDim
    { tag: 0x828e, field: bytes(0, 1, 1, 2) }, // CFAPattern: RGGB
    { tag: 0xc612, field: bytes(1, 4, 0, 0) }, // DNGVersion
    { tag: 0xc613, field: bytes(1, 1, 0, 0) }, // DNGBackwardVersion
    { tag: 0xc614, field: ascii('Photograph Stress Sensor') }, // UniqueCameraModel
    { tag: 0xc61d, field: longs(4095) }, // WhiteLevel
    {
      tag: 0xc621, // ColorMatrix1: identity
      field: rationals(SRATIONAL, [
        [1, 1], [0, 1], [0, 1],
        [0, 1], [1, 1], [0, 1],
        [0, 1], [0, 1], [1, 1],
      ]),
    },
    { tag: 0xc628, field: rationals(RATIONAL, [[1, 1], [1, 1], [1, 1]]) }, // AsShotNeutral
    { tag: 0xc65a, field: shorts(21) }, // CalibrationIlluminant1: D65
  ].sort((a, b) => a.tag - b.tag)

  const ifdEnd = ifdOffset + 2 + entries.length * 12 + 4
  let cursor = align4(ifdEnd)
  for (const entry of entries) {
    if (entry.field.data.length <= 4) continue
    cursor = align4(cursor) + entry.field.data.length
  }
  const pixelOffset = align4(cursor)
  entries.find(entry => entry.tag === 0x0111)!.field = longs(pixelOffset)

  const buffer = Buffer.alloc(pixelOffset + stripBytes)
  buffer.writeUInt16LE(0x4949, 0) // "II": little-endian TIFF
  buffer.writeUInt16LE(42, 2)
  buffer.writeUInt32LE(ifdOffset, 4)
  buffer.writeUInt16LE(entries.length, ifdOffset)

  let dataOffset = align4(ifdEnd)
  entries.forEach((entry, index) => {
    const at = ifdOffset + 2 + index * 12
    const { type, count, data } = entry.field
    buffer.writeUInt16LE(entry.tag, at)
    buffer.writeUInt16LE(type, at + 2)
    buffer.writeUInt32LE(count, at + 4)
    if (data.length <= 4) {
      data.copy(buffer, at + 8)
    } else {
      dataOffset = align4(dataOffset)
      buffer.writeUInt32LE(dataOffset, at + 8)
      data.copy(buffer, dataOffset)
      dataOffset += data.length
    }
  })
  buffer.writeUInt32LE(0, ifdOffset + 2 + entries.length * 12)

  const low = 80
  const high = 3950
  const row = Buffer.allocUnsafe(width * 2)
  for (let x = 0; x < width; x++) {
    row.writeUInt16LE(Math.round(low + (high - low) * (x / (width - 1))), x * 2)
  }
  for (let y = 0; y < height; y++) row.copy(buffer, pixelOffset + y * row.length)

  return buffer
}
