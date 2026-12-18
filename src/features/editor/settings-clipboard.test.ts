import { describe, expect, test } from 'vitest'
import { newMask, newRecipe, type Recipe } from '../../engine/model/recipe'
import {
  cloneRecipeDeep,
  detectEditedGroups,
  getCopiedSettings,
  GROUP_KEYS,
  pasteSettings,
  setCopiedSettings,
  SETTINGS_GROUPS,
  type SettingsGroup,
} from './settings-clipboard'

function withGroup(recipe: Recipe, group: SettingsGroup, variant: 'a' | 'b'): Recipe {
  const p = cloneRecipeDeep(recipe)
  const k = variant === 'a' ? 1 : -1
  switch (group) {
    case 'light':
      p.exposure = k * 2
      p.contrast = k * 10
      p.highlights = k * 15
      p.shadows = k * 20
      p.whites = k * 5
      p.blacks = k * 8
      break
    case 'color':
      p.temp = k * 30
      p.tint = k * 12
      p.vibrance = k * 25
      p.saturation = k * 18
      p.hsl = p.hsl.map((band, i) => (i === 0 ? [k * 10, k * 20, k * 30] : band))
      p.grade = { ...p.grade, sh: [k > 0 ? 120 : 240, 10, 5], balance: k * 20 }
      break
    case 'detail':
      p.texture = k * 14
      p.clarity = k * 16
      p.dehaze = k * 22
      p.sharpen = k > 0 ? 50 : 20
      p.sharpRadius = k > 0 ? 1.5 : 2.2
      p.sharpDetail = k > 0 ? 35 : 55
      p.sharpMask = k > 0 ? 10 : 40
      p.nr = k > 0 ? 15 : 30
      p.nrColor = k > 0 ? 12 : 25
      p.ca = k > 0 ? 5 : 9
      p.lensDist = k * 10
      p.lensVig = k * 12
      p.defringeP = k > 0 ? 8 : 18
      p.defringeG = k > 0 ? 7 : 17
      break
    case 'look':
      p.look = k > 0 ? 'pacific' : 'none'
      p.lookAmt = k > 0 ? 80 : 30
      p.lookMood = k > 0 ? 1 : 2
      break
    case 'curve':
      p.curve = {
        ...p.curve,
        rgb: k > 0 ? [[0, 0], [0.5, 0.7], [1, 1]] : [[0, 0], [0.5, 0.2], [1, 1]],
      }
      break
    case 'crop':
      p.geo = {
        ...p.geo,
        crop: k > 0 ? [0.1, 0.1, 0.8, 0.8] : [0.2, 0.2, 0.6, 0.6],
        angle: k * 4,
        rot: k > 0 ? 1 : 2,
        flipH: k > 0,
        aspect: k > 0 ? '4:5' : '16:9',
      }
      break
    case 'layers':
      p.masks = [
        newMask('brush', {
          raster: Uint8Array.from(k > 0 ? [1, 2, 3] : [9, 8, 7]),
          base: Uint8Array.from(k > 0 ? [4, 5] : [6, 7]),
          adj: { ...newMask('brush').adj, exposure: k * 1.5 },
        }),
      ]
      p.spots = [{
        x: k > 0 ? 0.4 : 0.6,
        y: 0.5,
        r: 0.05,
        dx: k * 0.1,
        dy: 0,
        g: 1,
      }]
      break
    case 'finish':
      p.pcHi = k * 10
      p.pcS1 = k > 0 ? 30 : 40
      p.vignette = k * 20
      p.grain = k > 0 ? 30 : 50
      p.grainSize = k > 0 ? 40 : 60
      p.halation = k > 0 ? 12 : 24
      p.bloom = k > 0 ? 8 : 16
      p.leak = k > 0 ? 15 : 25
      p.leakType = k > 0 ? 2 : 4
      p.diffuse = k > 0 ? 10 : 20
      p.glow = k > 0 ? 6 : 12
      p.tilt = k > 0 ? 20 : 40
      p.motion = k > 0 ? 10 : 20
      p.fxSeed = k > 0 ? 11 : 22
      p.frame = {
        ...p.frame,
        style: k > 0 ? 'white' : 'black',
        size: k > 0 ? 8 : 12,
        date: k > 0,
      }
      p.text = [{
        t: k > 0 ? 'Hello' : 'World',
        font: 'sans',
        size: 7,
        x: 0.5,
        y: 0.85,
        color: '#ffffff',
        align: 'center',
      }]
      break
  }
  return p
}

function allGroups(variant: 'a' | 'b'): Recipe {
  let p = newRecipe()
  for (const group of SETTINGS_GROUPS) p = withGroup(p, group.id, variant)
  return p
}

const PROBE: Record<SettingsGroup, (recipe: Recipe) => unknown> = {
  light: p => [p.exposure, p.contrast, p.highlights, p.shadows, p.whites, p.blacks],
  color: p => [p.temp, p.tint, p.vibrance, p.saturation, p.hsl, p.grade],
  detail: p => [
    p.texture, p.clarity, p.dehaze, p.sharpen, p.sharpRadius, p.sharpDetail, p.sharpMask,
    p.nr, p.nrColor, p.ca, p.lensDist, p.lensVig, p.defringeP, p.defringeG,
  ],
  look: p => [p.look, p.lookAmt, p.lookMood],
  curve: p => p.curve,
  crop: p => p.geo,
  layers: p => [p.masks, p.spots],
  finish: p => [
    p.pcHi, p.pcLi, p.pcDa, p.pcSh, p.pcS1, p.pcS2, p.pcS3, p.vignette, p.vigMid, p.vigRound,
    p.vigFeather, p.grain, p.grainSize, p.grainRough, p.halation, p.bloom, p.dust, p.scratches,
    p.leak, p.leakType, p.leakRot, p.leakMode, p.diffuse, p.glow, p.tilt, p.tiltPos, p.tiltWidth,
    p.tiltAngle, p.motion, p.motionAngle, p.fxSeed, p.frame, p.text,
  ],
}

describe('settings group coverage', () => {
  test('every Recipe key belongs to a copyable settings group', () => {
    const grouped = new Set<string>(Object.values(GROUP_KEYS).flat())
    const missing = Object.keys(newRecipe()).filter(key => !grouped.has(key))
    expect(missing).toEqual([])
  })
})

describe('detectEditedGroups', () => {
  test('returns no groups for a neutral recipe', () => {
    expect(detectEditedGroups(newRecipe())).toEqual([])
  })

  test('detects every group and keeps SETTINGS_GROUPS order', () => {
    const all = allGroups('a')
    expect(detectEditedGroups(all)).toEqual(SETTINGS_GROUPS.map(group => group.id))
  })

  test.each([
    ['light', (p: Recipe) => { p.exposure = 1 }],
    ['color', (p: Recipe) => { p.temp = 20 }],
    ['color', (p: Recipe) => { p.grade = { ...p.grade, balance: 10 } }],
    ['detail', (p: Recipe) => { p.sharpen = 40 }],
    ['look', (p: Recipe) => { p.look = 'pacific' }],
    ['curve', (p: Recipe) => { p.curve = { ...p.curve, rgb: [[0, 0], [0.5, 0.6], [1, 1]] } }],
    ['crop', (p: Recipe) => { p.geo = { ...p.geo, angle: 3 } }],
    ['layers', (p: Recipe) => { p.masks = [newMask('radial')] }],
    ['layers', (p: Recipe) => { p.spots = [{ x: 0.5, y: 0.5, r: 0.05, dx: 0, dy: 0, g: 1 }] }],
    ['finish', (p: Recipe) => { p.vignette = -15 }],
    ['finish', (p: Recipe) => { p.frame = { ...p.frame, style: 'white' } }],
    ['finish', (p: Recipe) => { p.text = [{ t: 'Hi', font: 'sans', size: 7, x: 0.5, y: 0.8, color: '#ffffff', align: 'center' }] }],
  ] as [SettingsGroup, (p: Recipe) => void][])('detects %s edits', (group, mutate) => {
    const p = newRecipe()
    mutate(p)
    expect(detectEditedGroups(p)).toEqual([group])
  })
})

describe('pasteSettings', () => {
  test.each(SETTINGS_GROUPS.map(group => group.id))(
    'applies only the %s group immutably',
    groupId => {
      const source = allGroups('a')
      const target = allGroups('b')
      const targetSnapshot = cloneRecipeDeep(target)
      const out = pasteSettings(target, source, [groupId])
      expect(out).not.toBe(target)
      for (const group of SETTINGS_GROUPS) {
        const expected = group.id === groupId ? source : target
        expect(PROBE[group.id](out)).toEqual(PROBE[group.id](expected))
      }
      expect(PROBE[groupId](out)).not.toEqual(PROBE[groupId](target))
      expect(PROBE[groupId](target)).toEqual(PROBE[groupId](targetSnapshot))
      expect(target).toEqual(targetSnapshot)
    },
  )

  test('pasting multiple groups copies each selected group and leaves the rest untouched', () => {
    const source = allGroups('a')
    const target = allGroups('b')
    const out = pasteSettings(target, source, ['light', 'crop', 'layers'])
    for (const group of SETTINGS_GROUPS) {
      const expected = ['light', 'crop', 'layers'].includes(group.id) ? source : target
      expect(PROBE[group.id](out)).toEqual(PROBE[group.id](expected))
    }
    expect(out).not.toBe(source)
    expect(out.masks[0].raster).not.toBe(source.masks[0].raster)
  })
})

describe('cloneRecipeDeep', () => {
  test('isolates mask rasters and bases from later mutation', () => {
    const source = newRecipe()
    source.masks = [newMask('brush', {
      raster: Uint8Array.from([1, 2, 3]),
      base: Uint8Array.from([4, 5]),
    })]
    const copy = cloneRecipeDeep(source)
    expect(copy.masks[0].raster).not.toBe(source.masks[0].raster)
    expect(copy.masks[0].base).not.toBe(source.masks[0].base)
    copy.masks[0].raster![0] = 99
    copy.masks[0].base![0] = 88
    expect(source.masks[0].raster![0]).toBe(1)
    expect(source.masks[0].base![0]).toBe(4)
  })

  test('pasted layers do not share rasters with the source or target', () => {
    const source = newRecipe()
    source.masks = [newMask('brush', {
      raster: Uint8Array.from([1, 2, 3]),
      base: Uint8Array.from([4, 5]),
    })]
    const target = newRecipe()
    target.masks = [newMask('brush', { raster: Uint8Array.from([9, 9, 9]) })]
    const pasted = pasteSettings(target, source, ['layers'])
    expect(pasted.masks[0].raster).not.toBe(source.masks[0].raster)
    pasted.masks[0].raster![1] = 77
    expect(source.masks[0].raster![1]).toBe(2)
    expect(target.masks[0].raster![0]).toBe(9)
  })
})

describe('clipboard store', () => {
  test('stores and clears copied settings', () => {
    setCopiedSettings(null)
    expect(getCopiedSettings()).toBeNull()
    const entry = {
      sourceName: 'A.jpg',
      recipe: allGroups('a'),
      groups: ['light', 'color'] as SettingsGroup[],
      copiedAt: 1234,
    }
    setCopiedSettings(entry)
    expect(getCopiedSettings()).toBe(entry)
    setCopiedSettings(null)
    expect(getCopiedSettings()).toBeNull()
  })
})
