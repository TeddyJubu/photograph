import { valuesEqual } from '../../engine/model/equal'
import { newRecipe, type Recipe } from '../../engine/model/recipe'
import { cloneRecipe } from '../../engine/replay'

export type SettingsGroup =
  | 'light'
  | 'color'
  | 'detail'
  | 'look'
  | 'curve'
  | 'crop'
  | 'layers'
  | 'finish'

export const SETTINGS_GROUPS: readonly { id: SettingsGroup; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'color', label: 'Color' },
  { id: 'detail', label: 'Detail' },
  { id: 'look', label: 'Look' },
  { id: 'curve', label: 'Curve' },
  { id: 'crop', label: 'Crop' },
  { id: 'layers', label: 'Layers' },
  { id: 'finish', label: 'Finish' },
]

export type CopiedSettings = {
  sourceName: string
  recipe: Recipe
  groups: SettingsGroup[]
  copiedAt: number
}

export const GROUP_KEYS = {
  light: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'],
  color: ['temp', 'tint', 'vibrance', 'saturation', 'hsl', 'grade'],
  detail: [
    'texture', 'clarity', 'dehaze', 'sharpen', 'sharpRadius', 'sharpDetail', 'sharpMask',
    'nr', 'nrColor', 'ca', 'lensDist', 'lensVig', 'defringeP', 'defringeG',
  ],
  look: ['look', 'lookAmt', 'lookMood'],
  curve: ['curve'],
  crop: ['geo'],
  layers: ['masks', 'spots'],
  finish: [
    'pcHi', 'pcLi', 'pcDa', 'pcSh', 'pcS1', 'pcS2', 'pcS3',
    'vignette', 'vigMid', 'vigRound', 'vigFeather', 'grain', 'grainSize', 'grainRough',
    'halation', 'bloom', 'dust', 'scratches', 'leak', 'leakType', 'leakRot', 'leakMode',
    'diffuse', 'glow', 'tilt', 'tiltPos', 'tiltWidth', 'tiltAngle', 'motion', 'motionAngle',
    'fxSeed', 'frame', 'text',
  ],
} as const satisfies Record<SettingsGroup, readonly (keyof Recipe)[]>

export function detectEditedGroups(recipe: Recipe): SettingsGroup[] {
  const base = newRecipe()
  const out: SettingsGroup[] = []
  for (const group of SETTINGS_GROUPS) {
    const keys = GROUP_KEYS[group.id]
    if (keys.some(key => !valuesEqual(recipe[key], base[key]))) out.push(group.id)
  }
  return out
}

export function cloneRecipeDeep(recipe: Recipe): Recipe {
  const copy = cloneRecipe(recipe)
  for (const mask of copy.masks) {
    if (mask.raster) mask.raster = mask.raster.slice()
    if (mask.base) mask.base = mask.base.slice()
  }
  return copy
}

function assignKeys<K extends keyof Recipe>(target: Recipe, source: Recipe, keys: readonly K[]): void {
  for (const key of keys) target[key] = source[key]
}

export function pasteSettings(
  target: Recipe,
  source: Recipe,
  groups: readonly SettingsGroup[],
): Recipe {
  const out = cloneRecipeDeep(target)
  const src = cloneRecipeDeep(source)
  const selected = new Set(groups)
  for (const group of SETTINGS_GROUPS) {
    if (selected.has(group.id)) assignKeys(out, src, GROUP_KEYS[group.id])
  }
  return out
}

let copied: CopiedSettings | null = null

export function setCopiedSettings(entry: CopiedSettings | null): void {
  copied = entry
}

export function getCopiedSettings(): CopiedSettings | null {
  return copied
}
