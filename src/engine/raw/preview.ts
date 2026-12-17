// Port of the legacy JPEG marker walk. RAWs can contain several preview sizes.
export function embeddedJpegs(bytes: Uint8Array) {
  const images = []
  let seen = 0
  scan: for (let i = 0; i < bytes.length - 4 && seen < 400; i++) {
    i = bytes.indexOf(0xff, i)
    if (i === -1) break
    if (bytes[i + 1] !== 0xd8 || bytes[i + 2] !== 0xff) continue
    seen++
    let w = 0, h = 0
    for (let p = i + 2; p + 4 < bytes.length && bytes[p] === 0xff;) {
      const marker = bytes[p + 1]
      if (marker === 0xff) {
        p++
        continue
      }
      const length = (bytes[p + 2] << 8) | bytes[p + 3]
      if (length < 2 || p + 2 + length > bytes.length) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 7) {
        h = (bytes[p + 5] << 8) | bytes[p + 6]
        w = (bytes[p + 7] << 8) | bytes[p + 8]
      }
      p += 2 + length
      if (marker === 0xda) {
        if (w < 160 || h < 120) break
        while (p < bytes.length - 1 && !(bytes[p] === 0xff && bytes[p + 1] === 0xd9)) p++
        if (p + 2 > bytes.length) break scan
        images.push({ start: i, end: p + 2, w, h })
        i = p + 1
        break
      }
    }
  }
  return images.sort((a, b) => b.w * b.h - a.w * a.h)
}

export function tiffOrientation(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 1 << 20))
  if (view.byteLength < 8) return 1
  const little = view.getUint16(0) === 0x4949
  if (!little && view.getUint16(0) !== 0x4d4d) return 1
  const offset = view.getUint32(4, little)
  if (offset + 2 > view.byteLength) return 1
  const count = view.getUint16(offset, little)
  for (let i = 0; i < count; i++) {
    const entry = offset + 2 + i * 12
    if (entry + 12 > view.byteLength) break
    if (view.getUint16(entry, little) === 0x0112) {
      const orientation = view.getUint16(entry + 8, little)
      return orientation >= 1 && orientation <= 8 ? orientation : 1
    }
  }
  return 1
}

export async function previewFromBytes(bytes: Uint8Array<ArrayBuffer>) {
  for (const { start, end } of embeddedJpegs(bytes).slice(0, 3)) {
    try {
      const blob = new Blob([bytes.subarray(start, end)], { type: 'image/jpeg' })
      return await createImageBitmap(blob, { imageOrientation: 'from-image' })
    } catch {
      // Some camera thumbnails use nonstandard JPEG encodings.
    }
  }
}
