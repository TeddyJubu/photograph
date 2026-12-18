import type { Recipe } from './recipe'

const RASTER_KEYS = new Set(['raster', 'base'])

function ownKeys(value: object, ignoreKeys?: ReadonlySet<string>): string[] {
  const record = value as Record<string, unknown>
  return Object.keys(record).filter(key => record[key] !== undefined && !ignoreKeys?.has(key))
}

/** Structural equality for recipe values: arrays, plain objects and mask rasters. */
export function valuesEqual(a: unknown, b: unknown, ignoreKeys?: ReadonlySet<string>): boolean {
  if (Object.is(a, b)) return true
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!valuesEqual(a[i], b[i], ignoreKeys)) return false
    return true
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ak = ownKeys(a, ignoreKeys)
    const bk = ownKeys(b, ignoreKeys)
    if (ak.length !== bk.length) return false
    for (const key of ak) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false
      if (!valuesEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], ignoreKeys)) return false
    }
    return true
  }
  return false
}

/** Compares two recipes ignoring mask rasters, which are large and shared by reference. */
export function recipesEqual(a: Recipe, b: Recipe): boolean {
  return valuesEqual(a, b, RASTER_KEYS)
}
