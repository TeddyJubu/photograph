// Read-only EXIF helpers ported from the legacy page. The reader only extracts
// the camera fields the editor displays, and the writer builds a fresh APP1
// segment from those fields instead of copying metadata from the source file.
const APP_NAME = 'Photograph'

export interface Exif {
  make?: string
  model?: string
  orientation?: number
  software?: string
  exposureTime?: number
  fNumber?: number
  iso?: number
  taken?: string
  focalLength?: number
  lens?: string
  focal35?: number
  bias?: number
  raw?: string
}

export interface RawExifMeta {
  camera?: {
    make?: string
    model?: string
    canonicalMake?: string
    canonicalModel?: string
  }
  lens?: { model?: string }
  exposure?: {
    exposureTime?: number
    fNumber?: number
    iso?: number
    focalLength?: number
    focalLength35mm?: number
    exposureBias?: number | null
  }
  captureTime?: string
  format?: string
}

interface ExifWriteOptions {
  artist?: string
  copyright?: string
  w: number
  h: number
}

const IFD0_TAGS: Record<number, string> = {
  0x010f: 'make',
  0x0110: 'model',
  0x0112: 'orientation',
  0x8769: 'exifIFD',
  0x0131: 'software',
}

const EXIF_TAGS: Record<number, string> = {
  0x829a: 'exposureTime',
  0x829d: 'fNumber',
  0x8827: 'iso',
  0x9003: 'taken',
  0x920a: 'focalLength',
  0xa434: 'lens',
  0xa405: 'focal35',
  0x9204: 'bias',
}

const TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8]

// Read the camera fields from a JPEG's APP1 segment. Returns {} when there is none.
export function readExif(buf: ArrayBuffer): Exif {
  const out: Exif = {}
  try {
    const v = new DataView(buf)
    if (v.byteLength < 2 || v.getUint16(0) !== 0xffd8) return out
    let o = 2
    while (o + 4 < v.byteLength) {
      const mk = v.getUint16(o)
      const len = v.getUint16(o + 2)
      if ((mk & 0xff00) !== 0xff00) break
      if (mk === 0xffe1) {
        if (o + 8 > v.byteLength) break
        if (v.getUint32(o + 4) === 0x45786966) {
          if (o + 10 <= v.byteLength) parse(o + 10)
          break
        }
      }
      if (mk === 0xffda) break
      o += 2 + len
    }

    function parse(t: number) {
      if (t + 8 > v.byteLength) return
      const le = v.getUint16(t) === 0x4949
      const u16 = (p: number) => v.getUint16(p, le)
      const u32 = (p: number) => v.getUint32(p, le)
      const str = (p: number, n: number) => {
        let s = ''
        const limit = Math.min(n, Math.max(0, v.byteLength - p))
        for (let i = 0; i < limit; i++) {
          const c = v.getUint8(p + i)
          if (!c) break
          s += String.fromCharCode(c)
        }
        return s.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 60)
      }
      const rat = (p: number, sg: boolean) => {
        const a = sg ? v.getInt32(p, le) : u32(p)
        const b = sg ? v.getInt32(p + 4, le) : u32(p + 4)
        return b ? a / b : 0
      }
      let exifIFD: number | undefined
      const ifd = (p: number, tags: Record<number, string>) => {
        if (p + 2 > v.byteLength) return
        const n = Math.min(u16(p), 200)
        for (let i = 0; i < n; i++) {
          const e = p + 2 + i * 12
          if (e + 12 > v.byteLength) return
          const tag = u16(e)
          const type = u16(e + 2)
          const cnt = u32(e + 4)
          const name = tags[tag]
          if (!name) continue
          const sz = TYPE_SIZES[type] || 1
          const bytes = cnt * sz
          const vp = bytes > 4 ? t + u32(e + 8) : e + 8
          if (vp + bytes > v.byteLength) continue
          let value: string | number
          if (type === 2) value = str(vp, cnt)
          else if (type === 3) {
            if (vp + 2 > v.byteLength) continue
            value = u16(vp)
          } else if (type === 4) {
            if (vp + 4 > v.byteLength) continue
            value = u32(vp)
          } else if (type === 5) {
            if (vp + 8 > v.byteLength) continue
            value = rat(vp, false)
          } else if (type === 10) {
            if (vp + 8 > v.byteLength) continue
            value = rat(vp, true)
          } else {
            if (vp + 1 > v.byteLength) continue
            value = v.getUint8(vp)
          }
          if (name === 'exifIFD') {
            if (typeof value === 'number') exifIFD = value
            continue
          }
          ;(out as Record<string, string | number>)[name] = value
        }
      }
      ifd(t + u32(t + 4), IFD0_TAGS)
      if (exifIFD) ifd(t + exifIFD, EXIF_TAGS)
    }
  } catch {
    // Invalid or truncated buffers yield whatever was safely read.
  }
  return out
}

// "Camera · lens · 1/250 s · f/2.8 · ISO 400 · 35 mm"
export function exifLine(x: Exif | null | undefined): string {
  if (!x) return ''
  const a: string[] = []
  const cam = [x.make, x.model]
    .filter(Boolean)
    .join(' ')
    .replace(/^(\S+) \1/i, '$1')
  if (cam) a.push(cam)
  if (x.lens) a.push(x.lens)
  if (x.exposureTime)
    a.push(
      (x.exposureTime >= 0.4
        ? +x.exposureTime.toFixed(1)
        : '1/' + Math.round(1 / x.exposureTime)) + ' s',
    )
  if (x.fNumber) a.push('f/' + +x.fNumber.toFixed(1))
  if (x.iso) a.push('ISO ' + x.iso)
  if (x.focalLength) a.push(Math.round(x.focalLength) + ' mm')
  return a.join('  ·  ')
}

export function exifFromRaw(m: RawExifMeta | null | undefined): Exif | null {
  if (!m) return null
  const c = m.camera || {}
  const l = m.lens || {}
  const x = m.exposure || {}
  const o: Exif = {}
  if (c.make) o.make = c.canonicalMake || c.make
  if (c.model) o.model = c.canonicalModel || c.model
  if (l.model) o.lens = String(l.model).slice(0, 60)
  if (x.exposureTime) o.exposureTime = x.exposureTime
  if (x.fNumber) o.fNumber = x.fNumber
  if (x.iso) o.iso = x.iso
  if (x.focalLength) o.focalLength = x.focalLength
  if (x.focalLength35mm) o.focal35 = x.focalLength35mm
  if (x.exposureBias != null) o.bias = x.exposureBias
  if (m.captureTime)
    o.taken = String(m.captureTime)
      .replace(/^(\d{4})-(\d\d)-(\d\d)T?/, '$1:$2:$3 ')
      .slice(0, 19)
  o.raw = String(m.format || 'RAW').toUpperCase()
  return o
}

type Rat = [number, number]

interface Entry {
  tag: number
  type: 2 | 3 | 4 | 5 | 10
  val: number[] | Rat[]
}

// A fresh little-endian APP1 with the camera fields we read, orientation reset, and your credit.
function exifSegment(x: Exif | null | undefined, o: ExifWriteOptions | undefined): Uint8Array<ArrayBuffer> {
  const src = x || {}
  const opts = o || ({} as ExifWriteOptions)
  const asc = (s: string) => {
    const b: number[] = []
    for (const ch of String(s).slice(0, 120)) {
      const c = ch.charCodeAt(0)
      b.push(c < 32 || c > 126 ? 63 : c)
    }
    b.push(0)
    return b
  }
  const rat = (v: number, den?: number): Rat => {
    const d = den || 10000
    return [Math.round(v * d), d]
  }
  const ifd0: Entry[] = []
  const exif: Entry[] = []
  const add = (list: Entry[], tag: number, type: Entry['type'], val: number[] | Rat[]) =>
    list.push({ tag, type, val })
  if (src.make) add(ifd0, 0x010f, 2, asc(src.make))
  if (src.model) add(ifd0, 0x0110, 2, asc(src.model))
  add(ifd0, 0x0112, 3, [1])
  add(ifd0, 0x0131, 2, asc(APP_NAME))
  if (opts.artist) add(ifd0, 0x013b, 2, asc(opts.artist))
  if (opts.copyright) add(ifd0, 0x8298, 2, asc(opts.copyright))
  if (src.exposureTime)
    add(exif, 0x829a, 5, [rat(src.exposureTime, src.exposureTime < 1 ? 1000000 : 100)])
  if (src.fNumber) add(exif, 0x829d, 5, [rat(src.fNumber, 100)])
  if (src.iso) add(exif, 0x8827, 3, [Math.min(65535, Math.round(src.iso))])
  if (src.taken) add(exif, 0x9003, 2, asc(src.taken))
  if (src.bias) add(exif, 0x9204, 10, [rat(src.bias, 100)])
  if (src.focalLength) add(exif, 0x920a, 5, [rat(src.focalLength, 100)])
  if (opts.w) add(exif, 0xa002, 4, [opts.w])
  if (opts.h) add(exif, 0xa003, 4, [opts.h])
  if (src.focal35) add(exif, 0xa405, 3, [Math.round(src.focal35)])
  if (src.lens) add(exif, 0xa434, 2, asc(src.lens))
  add(ifd0, 0x8769, 4, [0]) // pointer, patched below
  ifd0.sort((a, b) => a.tag - b.tag)
  exif.sort((a, b) => a.tag - b.tag)
  const size = (e: Entry) =>
    e.type === 2
      ? e.val.length
      : e.type === 3
        ? 2 * e.val.length
        : e.type === 4
          ? 4 * e.val.length
          : 8 * e.val.length
  const ifdLen = (l: Entry[]) =>
    2 +
    l.length * 12 +
    4 +
    l.reduce((a, e) => a + (size(e) > 4 ? size(e) + (size(e) & 1) : 0), 0)
  const off0 = 8
  const offE = off0 + ifdLen(ifd0)
  const total = offE + ifdLen(exif)
  const buf = new ArrayBuffer(total)
  const v = new DataView(buf)
  const u8 = new Uint8Array(buf)
  v.setUint16(0, 0x4949)
  v.setUint16(2, 42, true)
  v.setUint32(4, off0, true)
  const ptr = ifd0.find(e => e.tag === 0x8769)
  if (ptr) ptr.val = [offE]
  const write = (list: Entry[], at: number) => {
    v.setUint16(at, list.length, true)
    let data = at + 2 + list.length * 12 + 4
    list.forEach((e, i) => {
      const p = at + 2 + i * 12
      const n = e.val.length
      const sz = size(e)
      v.setUint16(p, e.tag, true)
      v.setUint16(p + 2, e.type, true)
      v.setUint32(p + 4, n, true)
      const put = (q: number) => {
        if (e.type === 2) {
          ;(e.val as number[]).forEach((c, k) => {
            u8[q + k] = c
          })
        } else if (e.type === 3) {
          ;(e.val as number[]).forEach((c, k) => v.setUint16(q + k * 2, c, true))
        } else if (e.type === 4) {
          ;(e.val as number[]).forEach((c, k) => v.setUint32(q + k * 4, c, true))
        } else {
          ;(e.val as Rat[]).forEach((r, k) => {
            if (e.type === 10) {
              v.setInt32(q + k * 8, r[0], true)
              v.setInt32(q + k * 8 + 4, r[1], true)
            } else {
              v.setUint32(q + k * 8, Math.max(0, r[0]), true)
              v.setUint32(q + k * 8 + 4, r[1], true)
            }
          })
        }
      }
      if (sz <= 4) put(p + 8)
      else {
        v.setUint32(p + 8, data, true)
        put(data)
        data += sz + (sz & 1)
      }
    })
    v.setUint32(at + 2 + list.length * 12, 0, true)
  }
  write(ifd0, off0)
  write(exif, offE)
  const seg = new Uint8Array(4 + 6 + total)
  seg[0] = 0xff
  seg[1] = 0xe1
  const L = 2 + 6 + total
  seg[2] = L >> 8
  seg[3] = L & 255
  seg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4)
  seg.set(u8, 10)
  return seg
}

export async function withExif(
  blob: Blob,
  img: { exif?: Exif },
  opts: { artist?: string; copyright?: string; w: number; h: number },
): Promise<Blob> {
  if (!blob || blob.type !== 'image/jpeg') return blob
  const a = new Uint8Array(await blob.arrayBuffer())
  if (a[0] !== 0xff || a[1] !== 0xd8) return blob
  const seg = exifSegment(img?.exif, opts)
  const parts: BlobPart[] = [blob.slice(0, 2), seg]
  let keep = 2
  // Skip length-delimited payloads and stuffed scan bytes, including between
  // progressive scans. APP1 also carries non-Exif data such as XMP.
  for (let i = 2; i < a.length;) {
    i = a.indexOf(0xff, i)
    if (i < 0) break
    while (a[i] === 0xff) i++
    const marker = a[i++]
    if (marker === 0xd9) break
    if (marker === 0 || marker === 1 || (marker >= 0xd0 && marker <= 0xd8)) continue
    const length = (a[i] << 8) | a[i + 1]
    if (length < 2 || i + length > a.length) throw new Error('Malformed JPEG segment.')
    if (marker === 0xe1 && length >= 8 && a[i + 2] === 0x45 && a[i + 3] === 0x78
      && a[i + 4] === 0x69 && a[i + 5] === 0x66 && !a[i + 6] && !a[i + 7]) {
      parts.push(blob.slice(keep, i - 2))
      keep = i + length
    }
    i += length
  }
  parts.push(blob.slice(keep))
  return new Blob(parts, { type: 'image/jpeg' })
}
