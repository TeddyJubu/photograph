import { describe, expect, test } from 'vitest'
import { MAX_MASKS, newAdj, newMask, type Mask } from './recipe'
import {
  activeAdjustmentCount,
  cloneMaskItem,
  deleteLayerGroup,
  deleteMaskComponent,
  duplicateLayerGroup,
  effectiveMasksForView,
  groupOfIndex,
  insertLayerComponent,
  invertLayerGroup,
  moveLayerGroup,
  parseLayerGroups,
  renameMaskItem,
  reorderLayerGroup,
  resetLayerAdjustments,
  toggleMaskVisibility,
} from './layers'

function stack(): Mask[] {
  return [
    newMask('layer', { id: 1, name: 'Base', adj: { ...newAdj(), exposure: 0.5 } }),
    newMask('radial', { id: 2, name: 'Radial add', op: 'add', adj: { ...newAdj(), contrast: 20 } }),
    newMask('brush', {
      id: 3, name: 'Brush sub', op: 'sub',
      raster: new Uint8Array([10, 20, 30]), base: new Uint8Array([40, 50]),
    }),
    newMask('linear', { id: 4, name: 'Grad' }),
    newMask('lum', { id: 5, name: 'Lum int', op: 'int' }),
    newMask('layer', { id: 6, name: 'Top', groupInvert: true }),
  ]
}

function headNames(masks: readonly Mask[]): (string | undefined)[] {
  return parseLayerGroups(masks).map(group => group.head.name)
}

describe('parseLayerGroups and groupOfIndex', () => {
  test('groups a head with its following components', () => {
    const masks = stack()
    const groups = parseLayerGroups(masks)
    expect(groups).toHaveLength(3)
    expect(groups[0]).toMatchObject({
      groupIndex: 0, headIndex: 0, endIndex: 2, slotCount: 3,
    })
    expect(groups[0].head).toBe(masks[0])
    expect(groups[0].components.map(component => component.index)).toEqual([1, 2])
    expect(groups[0].components.map(component => component.mask.op)).toEqual(['add', 'sub'])
    expect(groups[0].components[0].mask).toBe(masks[1])
    expect(groups[1]).toMatchObject({
      groupIndex: 1, headIndex: 3, endIndex: 4, slotCount: 2,
    })
    expect(groups[1].components.map(component => component.index)).toEqual([4])
    expect(groups[2]).toMatchObject({
      groupIndex: 2, headIndex: 5, endIndex: 5, slotCount: 1,
    })
    expect(groups[2].components).toEqual([])
  })

  test('handles empty input and treats index 0 as a head even with an op', () => {
    expect(parseLayerGroups([])).toEqual([])
    const masks = [
      newMask('linear', { op: 'add', name: 'First' }),
      newMask('radial', { op: 'sub', name: 'Second' }),
    ]
    const groups = parseLayerGroups(masks)
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ headIndex: 0, endIndex: 1, slotCount: 2 })
    expect(groups[0].components.map(component => component.mask.name)).toEqual(['Second'])
  })

  test('finds the group containing heads, children, and rejects invalid indexes', () => {
    const masks = stack()
    expect(groupOfIndex(masks, 0)?.groupIndex).toBe(0)
    expect(groupOfIndex(masks, 2)?.groupIndex).toBe(0)
    expect(groupOfIndex(masks, 3)?.groupIndex).toBe(1)
    expect(groupOfIndex(masks, 4)?.groupIndex).toBe(1)
    expect(groupOfIndex(masks, 5)?.groupIndex).toBe(2)
    expect(groupOfIndex(masks, -1)).toBeNull()
    expect(groupOfIndex(masks, 6)).toBeNull()
    expect(groupOfIndex(masks, 1.5)).toBeNull()
    expect(groupOfIndex([], 0)).toBeNull()
  })
})

describe('activeAdjustmentCount', () => {
  test('counts nonzero finite adjustment fields', () => {
    expect(activeAdjustmentCount(newAdj())).toBe(0)
    expect(activeAdjustmentCount({ ...newAdj(), exposure: 0.5, clarity: -20, blur: 10 })).toBe(3)
    expect(activeAdjustmentCount({ ...newAdj(), exposure: Number.NaN, contrast: 1, sharpen: -3 })).toBe(2)
  })
})

describe('cloneMaskItem', () => {
  test('deep clones adjustments, vectors, and rasters without sharing references', () => {
    const source = newMask('brush', {
      name: 'Clone me', raster: new Uint8Array([1, 2, 3]), base: new Uint8Array([4, 5]),
      p0: [0.1, 0.2], p1: [0.3, 0.4], c: [0.5, 0.6], r: [0.7, 0.8], lab: [0.1, 0.2, 0.3],
      adj: { ...newAdj(), exposure: 1.25, hue: -15 },
      groupInvert: true,
    })
    const copy = cloneMaskItem(source)
    expect(copy).toEqual(source)
    expect(copy).not.toBe(source)
    expect(copy.adj).not.toBe(source.adj)
    expect(copy.p0).not.toBe(source.p0)
    expect(copy.p1).not.toBe(source.p1)
    expect(copy.c).not.toBe(source.c)
    expect(copy.r).not.toBe(source.r)
    expect(copy.lab).not.toBe(source.lab)
    expect(copy.raster).not.toBe(source.raster)
    expect(copy.base).not.toBe(source.base)
    expect(Array.from(copy.raster!)).toEqual([1, 2, 3])
    expect(Array.from(copy.base!)).toEqual([4, 5])

    copy.adj.exposure = 0
    copy.p0![0] = 9
    copy.raster![0] = 99
    copy.base![0] = 88
    expect(source.adj.exposure).toBe(1.25)
    expect(source.p0).toEqual([0.1, 0.2])
    expect(Array.from(source.raster!)).toEqual([1, 2, 3])
    expect(Array.from(source.base!)).toEqual([4, 5])

    const plain = newMask('layer')
    const plainCopy = cloneMaskItem(plain)
    expect(plainCopy).toEqual(plain)
    expect('groupInvert' in plainCopy).toBe(false)
    expect('raster' in plainCopy).toBe(false)
  })
})

describe('toggleMaskVisibility', () => {
  test('toggles the exact index without mutating the input', () => {
    const masks = stack()
    const next = toggleMaskVisibility(masks, 2)
    expect(next).not.toBe(masks)
    expect(next.map(mask => mask.on)).toEqual([true, true, false, true, true, true])
    expect(next[0]).toBe(masks[0])
    expect(next[2]).not.toBe(masks[2])
    expect(masks[2].on).toBe(true)
    expect(toggleMaskVisibility(next, 2)[2].on).toBe(true)

    const outOfRange = toggleMaskVisibility(masks, 99)
    expect(outOfRange).toEqual(masks)
    expect(outOfRange).not.toBe(masks)
    expect(toggleMaskVisibility(masks, -1)).toEqual(masks)
  })
})

describe('renameMaskItem', () => {
  test('trims, caps at 40 characters, and keeps the existing name when empty', () => {
    const masks = stack()
    const trimmed = renameMaskItem(masks, 1, '   New name   ')
    expect(trimmed[1].name).toBe('New name')
    expect(trimmed[0].name).toBe('Base')
    expect(masks[1].name).toBe('Radial add')

    const long = renameMaskItem(masks, 0, `  ${'x'.repeat(60)}  `)
    expect(long[0].name).toBe('x'.repeat(40))

    const empty = renameMaskItem(masks, 0, '   ')
    expect(empty[0].name).toBe('Base')
    expect(empty).not.toBe(masks)
    expect(renameMaskItem(masks, 99, 'Nope')).toEqual(masks)

    const unnamed = [newMask('linear')]
    delete unnamed[0].name
    const kept = renameMaskItem(unnamed, 0, '')
    expect(kept[0].name).toBeUndefined()
    expect('name' in kept[0]).toBe(false)
  })
})

describe('resetLayerAdjustments', () => {
  test('resets the group head adjustments and leaves children and input intact', () => {
    const masks = stack()
    masks[1].adj.exposure = 0.25
    const next = resetLayerAdjustments(masks, 0)
    expect(next[0].adj).toEqual(newAdj())
    expect(next[0].adj).not.toBe(masks[0].adj)
    expect(next[1].adj.exposure).toBe(0.25)
    expect(next[2]).toBe(masks[2])
    expect(masks[0].adj.exposure).toBe(0.5)
    expect(resetLayerAdjustments(masks, 99)).toEqual(masks)
  })
})

describe('invertLayerGroup', () => {
  test('toggles invert on a single-mask group and groupInvert on a multi-component group', () => {
    const masks = stack()
    delete masks[5].groupInvert
    const single = invertLayerGroup(masks, 5)
    expect(single[5].invert).toBe(true)
    expect('groupInvert' in single[5]).toBe(false)
    expect(single[5].groupInvert).toBeUndefined()
    expect(masks[5].invert).toBe(false)
    const restoredSingle = invertLayerGroup(single, 5)
    expect(restoredSingle[5].invert).toBe(false)
    expect('groupInvert' in restoredSingle[5]).toBe(false)

    const multi = invertLayerGroup(masks, 0)
    expect(multi[0].groupInvert).toBe(true)
    expect(multi[0].invert).toBe(false)
    expect(masks[0].groupInvert).toBeUndefined()
    const restored = invertLayerGroup(multi, 0)
    expect(restored[0].groupInvert).toBeUndefined()
    expect('groupInvert' in restored[0]).toBe(false)
    expect(invertLayerGroup(masks, 99)).toEqual(masks)
  })
})

describe('moveLayerGroup', () => {
  test('moves an entire group down past the next group', () => {
    const masks = stack()
    const moved = moveLayerGroup(masks, 0, 1)
    expect(moved.newHeadIndex).toBe(2)
    expect(headNames(moved.masks)).toEqual(['Grad', 'Base', 'Top'])
    expect(moved.masks.map(mask => mask.name)).toEqual([
      'Grad', 'Lum int', 'Base', 'Radial add', 'Brush sub', 'Top',
    ])
    expect(moved.masks[1].op).toBe('int')
    expect(moved.masks[3].op).toBe('add')
    expect(moved.masks[4].op).toBe('sub')
    expect(masks.map(mask => mask.name)).toEqual([
      'Base', 'Radial add', 'Brush sub', 'Grad', 'Lum int', 'Top',
    ])
  })

  test('moves an entire group up past the previous group', () => {
    const masks = stack()
    const moved = moveLayerGroup(masks, 5, -1)
    expect(moved.newHeadIndex).toBe(3)
    expect(headNames(moved.masks)).toEqual(['Base', 'Top', 'Grad'])
    expect(moved.masks.map(mask => mask.name)).toEqual([
      'Base', 'Radial add', 'Brush sub', 'Top', 'Grad', 'Lum int',
    ])
    expect(moved.masks[4].op).toBeUndefined()
    expect(moved.masks[5].op).toBe('int')

    const toFront = moveLayerGroup(masks, 3, -1)
    expect(toFront.newHeadIndex).toBe(0)
    expect(headNames(toFront.masks)).toEqual(['Grad', 'Base', 'Top'])
    expect('op' in toFront.masks[0]).toBe(false)
    expect(toFront.masks[1].op).toBe('int')
    expect('op' in toFront.masks[2]).toBe(false)
    expect(toFront.masks[3].op).toBe('add')
  })

  test('is a copy at the edges, cleans legacy leading ops, and rejects invalid indexes', () => {
    const masks = stack()
    const up = moveLayerGroup(masks, 0, -1)
    expect(up.masks).toEqual(masks)
    expect(up.masks).not.toBe(masks)
    expect(up.newHeadIndex).toBe(0)

    const down = moveLayerGroup(masks, 5, 1)
    expect(down.masks).toEqual(masks)
    expect(down.masks).not.toBe(masks)
    expect(down.newHeadIndex).toBe(5)

    const legacy = [
      newMask('linear', { name: 'Legacy', op: 'add' }),
      newMask('radial', { name: 'Next' }),
    ]
    const cleaned = moveLayerGroup(legacy, 0, 1)
    expect(cleaned.newHeadIndex).toBe(1)
    expect(cleaned.masks.map(mask => mask.name)).toEqual(['Next', 'Legacy'])
    expect('op' in cleaned.masks[0]).toBe(false)
    expect('op' in cleaned.masks[1]).toBe(false)

    const invalid = moveLayerGroup(masks, 99, 1)
    expect(invalid.masks).toEqual(masks)
    expect(invalid.newHeadIndex).toBe(-1)
  })
})

describe('reorderLayerGroup', () => {
  test('reorders groups by group index and tracks the moved head', () => {
    const masks = stack()
    const toEnd = reorderLayerGroup(masks, 0, 2)
    expect(toEnd.newHeadIndex).toBe(3)
    expect(headNames(toEnd.masks)).toEqual(['Grad', 'Top', 'Base'])
    expect(toEnd.masks.map(mask => mask.name)).toEqual([
      'Grad', 'Lum int', 'Top', 'Base', 'Radial add', 'Brush sub',
    ])
    expect(toEnd.masks[3].op).toBeUndefined()
    expect(toEnd.masks[4].op).toBe('add')
    expect(toEnd.masks[5].op).toBe('sub')

    const toFront = reorderLayerGroup(masks, 2, 0)
    expect(toFront.newHeadIndex).toBe(0)
    expect(headNames(toFront.masks)).toEqual(['Top', 'Base', 'Grad'])
    expect(toFront.masks.map(mask => mask.name)).toEqual([
      'Top', 'Base', 'Radial add', 'Brush sub', 'Grad', 'Lum int',
    ])

    const same = reorderLayerGroup(masks, 1, 1)
    expect(same.masks).toEqual(masks)
    expect(same.masks).not.toBe(masks)
    expect(same.newHeadIndex).toBe(3)

    const clamped = reorderLayerGroup(masks, 0, 99)
    expect(clamped.newHeadIndex).toBe(3)
    expect(headNames(clamped.masks)).toEqual(['Grad', 'Top', 'Base'])

    const legacy = [
      newMask('linear', { name: 'Legacy', op: 'add' }),
      newMask('radial', { name: 'Next' }),
    ]
    const cleaned = reorderLayerGroup(legacy, 0, 1)
    expect(cleaned.masks.map(mask => mask.name)).toEqual(['Next', 'Legacy'])
    expect('op' in cleaned.masks[1]).toBe(false)

    const invalid = reorderLayerGroup(masks, 3, 0)
    expect(invalid.masks).toEqual(masks)
    expect(invalid.newHeadIndex).toBe(-1)
  })
})

describe('duplicateLayerGroup', () => {
  test('inserts a deep-cloned group right after the original with a copy suffix', () => {
    const masks = stack()
    const duplicated = duplicateLayerGroup(masks, 0)
    expect(duplicated).not.toBeNull()
    if (!duplicated) return
    expect(duplicated.newHeadIndex).toBe(3)
    expect(duplicated.masks).toHaveLength(9)
    expect(headNames(duplicated.masks)).toEqual(['Base', 'Base copy', 'Grad', 'Top'])
    expect(duplicated.masks[3].name).toBe('Base copy')
    expect(duplicated.masks[4].op).toBe('add')
    expect(duplicated.masks[5].op).toBe('sub')
    expect(duplicated.masks[6].name).toBe('Grad')
    expect(duplicated.masks[8].name).toBe('Top')

    expect(duplicated.masks[3]).not.toBe(masks[0])
    expect(duplicated.masks[3].adj).not.toBe(masks[0].adj)
    expect(duplicated.masks[3].adj.exposure).toBe(0.5)
    expect(duplicated.masks[5].raster).not.toBe(masks[2].raster)
    expect(Array.from(duplicated.masks[5].raster!)).toEqual([10, 20, 30])
    expect(Array.from(duplicated.masks[5].base!)).toEqual([40, 50])

    duplicated.masks[3].adj.exposure = 0
    duplicated.masks[5].raster![0] = 99
    expect(masks[0].adj.exposure).toBe(0.5)
    expect(masks[2].raster![0]).toBe(10)
    expect(masks).toHaveLength(6)
  })

  test('caps the copied name at 40 characters and rejects invalid or full stacks', () => {
    const masks = stack()
    masks[0].name = 'a'.repeat(40)
    const named = duplicateLayerGroup(masks, 0)
    expect(named?.masks[3].name).toBe('a'.repeat(40))

    const length7 = [...stack(), newMask('linear', { name: 'Extra' })]
    const exact = duplicateLayerGroup(length7, 0)
    expect(exact?.masks).toHaveLength(MAX_MASKS)
    expect(exact?.newHeadIndex).toBe(3)

    const length8 = [...length7, newMask('linear', { name: 'Extra 2' })]
    expect(duplicateLayerGroup(length8, 0)).toBeNull()

    const full = [...stack(), ...Array.from({ length: 4 }, (_, i) => newMask('linear', { name: `x${i}` }))]
    expect(full).toHaveLength(MAX_MASKS)
    expect(duplicateLayerGroup(full, 5)).toBeNull()
    expect(duplicateLayerGroup(stack(), 99)).toBeNull()
  })
})

describe('deleteLayerGroup', () => {
  test('removes the whole group and leaves other groups intact', () => {
    const masks = stack()
    const middle = deleteLayerGroup(masks, 3)
    expect(middle.map(mask => mask.name)).toEqual(['Base', 'Radial add', 'Brush sub', 'Top'])
    expect(headNames(middle)).toEqual(['Base', 'Top'])
    expect(masks).toHaveLength(6)

    const first = deleteLayerGroup(masks, 0)
    expect(first.map(mask => mask.name)).toEqual(['Grad', 'Lum int', 'Top'])
    expect('op' in first[0]).toBe(false)
    expect(first[1].op).toBe('int')

    const last = deleteLayerGroup(masks, 5)
    expect(last.map(mask => mask.name)).toEqual(['Base', 'Radial add', 'Brush sub', 'Grad', 'Lum int'])

    const legacy = [
      newMask('linear', { name: 'First', op: 'sub' }),
      newMask('radial', { name: 'Second' }),
    ]
    const cleaned = deleteLayerGroup(legacy, 1)
    expect(cleaned).toHaveLength(1)
    expect(cleaned[0].name).toBe('First')
    expect('op' in cleaned[0]).toBe(false)

    const invalid = deleteLayerGroup(masks, 99)
    expect(invalid).toEqual(masks)
    expect(invalid).not.toBe(masks)
  })
})

describe('deleteMaskComponent', () => {
  test('removes just a child component from a group', () => {
    const masks = stack()
    const next = deleteMaskComponent(masks, 2)
    expect(next.map(mask => mask.name)).toEqual(['Base', 'Radial add', 'Grad', 'Lum int', 'Top'])
    expect(parseLayerGroups(next)[0]).toMatchObject({ headIndex: 0, endIndex: 1, slotCount: 2 })
    expect(next[1].op).toBe('add')
    expect(masks[2].op).toBe('sub')
  })

  test('promotes the first child when the head is deleted, copying adj and groupInvert', () => {
    const masks = stack()
    masks[0].groupInvert = true
    const next = deleteMaskComponent(masks, 0)
    expect(next).toHaveLength(5)
    const promoted = next[0]
    expect(promoted.name).toBe('Radial add')
    expect(promoted.type).toBe('radial')
    expect('op' in promoted).toBe(false)
    expect(promoted.adj).toEqual(masks[0].adj)
    expect(promoted.adj).not.toBe(masks[0].adj)
    expect(promoted.groupInvert).toBe(true)
    expect(next[1].name).toBe('Brush sub')
    expect(next[1].op).toBe('sub')
    expect(next.slice(2).map(mask => mask.name)).toEqual(['Grad', 'Lum int', 'Top'])
    expect(masks[0].name).toBe('Base')
    expect(masks[1].op).toBe('add')

    const plain = deleteMaskComponent(stack(), 0)
    expect('groupInvert' in plain[0]).toBe(false)
    expect(plain[0].adj.exposure).toBe(0.5)

    const middleHead = deleteMaskComponent(stack(), 3)
    expect(middleHead.map(mask => mask.name)).toEqual(['Base', 'Radial add', 'Brush sub', 'Lum int', 'Top'])
    expect('op' in middleHead[3]).toBe(false)
    expect(headNames(middleHead)).toEqual(['Base', 'Lum int', 'Top'])
  })

  test('deletes single-item groups and rejects invalid indexes', () => {
    const masks = stack()
    const noTop = deleteMaskComponent(masks, 5)
    expect(noTop.map(mask => mask.name)).toEqual(['Base', 'Radial add', 'Brush sub', 'Grad', 'Lum int'])

    const solo = [
      newMask('layer', { name: 'Solo' }),
      newMask('linear', { name: 'Next' }),
    ]
    const next = deleteMaskComponent(solo, 0)
    expect(next).toHaveLength(1)
    expect(next[0].name).toBe('Next')

    const invalid = deleteMaskComponent(masks, 99)
    expect(invalid).toEqual(masks)
    expect(invalid).not.toBe(masks)
  })
})

describe('insertLayerComponent', () => {
  test('inserts a cloned component with its op right after the group end', () => {
    const masks = stack()
    const component = newMask('sky', { name: 'Sky add', raster: new Uint8Array([1, 2]) })
    const inserted = insertLayerComponent(masks, 0, component, 'sub')
    expect(inserted).not.toBeNull()
    if (!inserted) return
    expect(inserted.newIndex).toBe(3)
    expect(inserted.masks).toHaveLength(7)
    expect(inserted.masks.map(mask => mask.name)).toEqual([
      'Base', 'Radial add', 'Brush sub', 'Sky add', 'Grad', 'Lum int', 'Top',
    ])
    expect(inserted.masks[3].op).toBe('sub')
    expect(inserted.masks[3]).not.toBe(component)
    expect(inserted.masks[3].adj).not.toBe(component.adj)
    expect(inserted.masks[3].raster).not.toBe(component.raster)
    expect(component.op).toBeUndefined()
    expect(parseLayerGroups(inserted.masks)[0]).toMatchObject({ endIndex: 3, slotCount: 4 })
    expect(inserted.masks[4].name).toBe('Grad')

    const intoMiddle = insertLayerComponent(masks, 3, newMask('linear', { name: 'Added' }), 'int')
    expect(intoMiddle?.newIndex).toBe(5)
    expect(intoMiddle?.masks.map(mask => mask.name)).toEqual([
      'Base', 'Radial add', 'Brush sub', 'Grad', 'Lum int', 'Added', 'Top',
    ])
    expect(intoMiddle?.masks[5].op).toBe('int')

    const intoSingle = insertLayerComponent(masks, 5, newMask('radial', { name: 'Top child' }), 'add')
    expect(intoSingle?.newIndex).toBe(6)
    expect(parseLayerGroups(intoSingle!.masks)[2]).toMatchObject({ headIndex: 5, endIndex: 6, slotCount: 2 })

    const withOp = insertLayerComponent(masks, 0, newMask('linear', { name: 'Override', op: 'add' }), 'int')
    expect(withOp?.masks[3].op).toBe('int')
  })

  test('rejects a full stack or an invalid head', () => {
    const masks = stack()
    const length9 = [...masks, newMask('linear'), newMask('linear'), newMask('linear')]
    const full = insertLayerComponent(length9, 0, newMask('linear'), 'add')
    expect(full?.masks).toHaveLength(MAX_MASKS)
    expect(full?.newIndex).toBe(3)

    const length10 = [...length9, newMask('linear')]
    expect(insertLayerComponent(length10, 0, newMask('linear'), 'add')).toBeNull()
    expect(insertLayerComponent(masks, 99, newMask('linear'), 'add')).toBeNull()
  })
})

describe('effectiveMasksForView', () => {
  test('bypasses all groups without mutating input or cloning rasters', () => {
    const masks = stack()
    masks[2].on = false
    masks[4].on = false
    masks[5].on = false
    const before = masks.map(mask => mask.on)
    const result = effectiveMasksForView(masks, { bypassAll: true })
    expect(result).not.toBe(masks)
    expect(result.map(mask => mask.on)).toEqual([false, false, false, false, false, false])
    expect(result[2].raster).toBe(masks[2].raster)
    expect(result[2].base).toBe(masks[2].base)
    expect(masks.map(mask => mask.on)).toEqual(before)
  })

  test('keeps only the solo group enabled and leaves other groups off', () => {
    const masks = stack()
    masks[2].on = false
    masks[4].on = false
    masks[5].on = false
    const before = masks.map(mask => mask.on)

    const soloMiddle = effectiveMasksForView(masks, { soloHeadIndex: 3 })
    expect(soloMiddle.map(mask => mask.on)).toEqual([false, false, false, true, false, false])
    expect(soloMiddle[3].adj).toBe(masks[3].adj)
    expect(masks.map(mask => mask.on)).toEqual(before)

    const soloFirst = effectiveMasksForView(masks, { soloHeadIndex: 0 })
    expect(soloFirst.map(mask => mask.on)).toEqual([true, true, false, false, false, false])

    const soloChild = effectiveMasksForView(masks, { soloHeadIndex: 4 })
    expect(soloChild.map(mask => mask.on)).toEqual([false, false, false, true, false, false])

    const noSolo = effectiveMasksForView(masks, { soloHeadIndex: null })
    expect(noSolo.map(mask => mask.on)).toEqual([true, true, false, true, false, false])

    const invalidSolo = effectiveMasksForView(masks, { soloHeadIndex: 99 })
    expect(invalidSolo.map(mask => mask.on)).toEqual([false, false, false, false, false, false])

    const bypassWins = effectiveMasksForView(masks, { bypassAll: true, soloHeadIndex: 3 })
    expect(bypassWins.map(mask => mask.on)).toEqual([false, false, false, false, false, false])
  })
})
