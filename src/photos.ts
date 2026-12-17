import { readFile } from '@tauri-apps/plugin-fs'
import { decodeRaw } from './engine/raw/decoder'

export type Photo = { name: string; id?: string } & ({ file: File } | { path: string } | { url: string })

export const rawExtensions = [
  'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'arq', 'dng', 'raf', 'orf',
  'ori', 'rw2', 'rwl', 'pef', 'srw', 'x3f', '3fr', 'fff', 'iiq', 'mos', 'erf', 'kdc',
  'dcr', 'dcs', 'mrw', 'mef', 'gpr', 'raw',
]
export const extensions = [...rawExtensions, 'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'heic', 'heif']

export async function displayPhoto(
  photo: Photo,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const draw = (bitmap: ImageBitmap, orientation = 1) => {
    try {
      if (signal.aborted) return
      const { width: w, height: h } = bitmap
      const transforms: Record<number, [number, number, number, number, number, number]> = {
        2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h],
        5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0],
        7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w],
      }
      canvas.width = orientation >= 5 ? h : w
      canvas.height = orientation >= 5 ? w : h
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Not enough memory for this photo.')
      if (transforms[orientation]) context.setTransform(...transforms[orientation])
      context.drawImage(bitmap, 0, 0)
    } finally {
      bitmap.close()
    }
  }

  const ext = photo.name.split('.').pop()!.toLowerCase()
  if ('path' in photo && !extensions.includes(ext)) throw new Error('Choose a photo or camera RAW file.')
  if ('url' in photo) {
    const response = await fetch(photo.url, { signal })
    draw(await createImageBitmap(await response.blob()))
    return ''
  }
  const source = 'path' in photo ? await readFile(photo.path) : photo.file
  signal.throwIfAborted()
  if (rawExtensions.includes(ext)) {
    progress('Developing RAW…')
    const input = source instanceof File ? new Uint8Array(await source.arrayBuffer()) : source
    signal.throwIfAborted()
    return decodeRaw(input, signal, draw)
  }
  const blob = source instanceof File ? source : new Blob([source], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` })
  draw(await createImageBitmap(blob, { imageOrientation: 'from-image' }))
  return ''
}
