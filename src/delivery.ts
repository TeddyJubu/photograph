import { invoke, isTauri } from '@tauri-apps/api/core'

const SAVE_COPY_COMMAND = 'save_copy'
const NAME_HEADER = 'x-photograph-name'
const TYPE_HEADER = 'x-photograph-type'

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  gif: 'image/gif',
  zip: 'application/zip',
  mp4: 'video/mp4',
  webm: 'video/webm',
}

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/x-png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/tiff': 'tif',
  'image/tif': 'tif',
  'image/gif': 'gif',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
}

const FORBIDDEN_FILENAME_CHARS =
  /[\u0000-\u001f\u007f<>:"/\\|?*\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

const MAX_STEM_CHARS = 120
const MAX_STEM_BYTES = 180

function baseName(name: string): string {
  const parts = name.split(/[\\/]/)
  return parts[parts.length - 1] ?? ''
}

function mimeFor(blob: Blob, suggestedName: string): string {
  const declared = (blob.type || '').split(';')[0].trim().toLowerCase()
  if (declared) return declared
  const name = baseName(suggestedName)
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return MIME_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? ''
}

function encodeHeaderValue(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let out = ''
  for (const byte of bytes) {
    const char = String.fromCharCode(byte)
    if (/[A-Za-z0-9\-_.!~*'()]/.test(char)) {
      out += char
    } else {
      out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
    }
  }
  return out
}

function utf8Length(char: string): number {
  const codePoint = char.codePointAt(0) ?? 0
  if (codePoint <= 0x7f) return 1
  if (codePoint <= 0x7ff) return 2
  if (codePoint <= 0xffff) return 3
  return 4
}

function trimDotsSpace(value: string): string {
  return value.replace(/^[\s.]+|[\s.]+$/g, '')
}

function sanitizeDownloadName(suggestedName: string, mime: string): string {
  const cleaned = baseName(suggestedName).replace(FORBIDDEN_FILENAME_CHARS, '_')
  const trimmed = trimDotsSpace(cleaned)
  const dot = trimmed.lastIndexOf('.')
  const withoutExtension = dot > 0 ? trimmed.slice(0, dot) : trimmed
  const stem = trimDotsSpace(withoutExtension) || 'photograph'

  let limited = ''
  let chars = 0
  let bytes = 0
  for (const char of stem) {
    const size = utf8Length(char)
    if (chars >= MAX_STEM_CHARS || bytes + size > MAX_STEM_BYTES) break
    limited += char
    chars += 1
    bytes += size
  }
  const finalStem = trimDotsSpace(limited) || 'photograph'

  const extension = EXTENSION_BY_MIME[mime]
  if (extension) return `${finalStem}.${extension}`
  return trimDotsSpace(cleaned) || 'photograph'
}

function browserSaveCopy(blob: Blob, suggestedName: string, mime: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new Error('Saving a copy is not available in this environment.')
  }

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = sanitizeDownloadName(suggestedName, mime)
  link.rel = 'noopener'
  link.style.display = 'none'

  const host = document.body ?? document.documentElement
  if (!host) {
    URL.revokeObjectURL(url)
    throw new Error('Saving a copy is not available in this environment.')
  }

  host.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  return true
}

/**
 * Saves a copy of `blob` without ever replacing an existing file.
 *
 * On desktop the bytes are sent as a raw binary IPC body to the native
 * `save_copy` command, which shows the platform save sheet and writes with
 * create-new semantics. In a browser it falls back to an object-URL download.
 * Resolves `true` when a copy was saved or the download was triggered, and
 * `false` when the native save sheet was cancelled.
 */
export async function saveCopy(blob: Blob, suggestedName: string): Promise<boolean> {
  const mime = mimeFor(blob, suggestedName)
  if (isTauri()) {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const saved = await invoke<string | null>(SAVE_COPY_COMMAND, bytes, {
      headers: {
        [NAME_HEADER]: encodeHeaderValue(suggestedName),
        [TYPE_HEADER]: mime,
      },
    })
    return Boolean(saved)
  }
  return browserSaveCopy(blob, suggestedName, mime)
}
