import { MAX_MASKS, newAdj, type Mask, type MaskAdj, type MaskOp } from './recipe'

export type LayerComponent = { index: number; mask: Mask }

export type LayerGroup = {
  groupIndex: number
  headIndex: number
  endIndex: number
  head: Mask
  components: LayerComponent[]
  slotCount: number
}

const MASK_ADJ_KEYS: readonly (keyof MaskAdj)[] = [
  'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
  'temp', 'tint', 'hue', 'saturation', 'texture', 'clarity', 'dehaze',
  'sharpen', 'noise', 'blur',
]

function isChildMask(index: number, mask: Mask): boolean {
  return index > 0 && (mask.op === 'add' || mask.op === 'sub' || mask.op === 'int')
}

function withoutOp(mask: Mask): Mask {
  if (!('op' in mask)) return mask
  const copy = { ...mask }
  delete copy.op
  return copy
}

function cleanFirstHead(masks: Mask[]): Mask[] {
  if (masks.length === 0 || !('op' in masks[0])) return masks
  return [withoutOp(masks[0]), ...masks.slice(1)]
}

export function parseLayerGroups(masks: readonly Mask[]): LayerGroup[] {
  const groups: LayerGroup[] = []
  let i = 0
  while (i < masks.length) {
    const headIndex = i
    const head = masks[i]
    const components: LayerComponent[] = []
    i++
    while (i < masks.length && isChildMask(i, masks[i])) {
      components.push({ index: i, mask: masks[i] })
      i++
    }
    groups.push({
      groupIndex: groups.length,
      headIndex,
      endIndex: headIndex + components.length,
      head,
      components,
      slotCount: 1 + components.length,
    })
  }
  return groups
}

export function groupOfIndex(masks: readonly Mask[], index: number): LayerGroup | null {
  if (!Number.isInteger(index) || index < 0 || index >= masks.length) return null
  for (const group of parseLayerGroups(masks)) {
    if (index >= group.headIndex && index <= group.endIndex) return group
  }
  return null
}

export function activeAdjustmentCount(adj: MaskAdj): number {
  if (!adj) return 0
  let count = 0
  for (const key of MASK_ADJ_KEYS) {
    const value = adj[key]
    if (typeof value === 'number' && Number.isFinite(value) && value !== 0) count++
  }
  return count
}

export function cloneMaskItem(mask: Mask): Mask {
  const copy: Mask = {
    ...mask,
    adj: mask.adj ? { ...mask.adj } : newAdj(),
  }
  if (mask.p0) copy.p0 = [mask.p0[0], mask.p0[1]]
  if (mask.p1) copy.p1 = [mask.p1[0], mask.p1[1]]
  if (mask.c) copy.c = [mask.c[0], mask.c[1]]
  if (mask.r) copy.r = [mask.r[0], mask.r[1]]
  if (mask.lab) copy.lab = [mask.lab[0], mask.lab[1], mask.lab[2]]
  if (mask.raster) copy.raster = new Uint8Array(mask.raster)
  if (mask.base) copy.base = new Uint8Array(mask.base)
  return copy
}

export function toggleMaskVisibility(masks: readonly Mask[], index: number): Mask[] {
  if (!Number.isInteger(index) || index < 0 || index >= masks.length) return masks.slice()
  return masks.map((mask, i) => (i === index ? { ...mask, on: !mask.on } : mask))
}

export function renameMaskItem(masks: readonly Mask[], index: number, name: string): Mask[] {
  if (!Number.isInteger(index) || index < 0 || index >= masks.length) return masks.slice()
  const trimmed = name.trim().slice(0, 40)
  if (!trimmed) return masks.slice()
  return masks.map((mask, i) => (i === index ? { ...mask, name: trimmed } : mask))
}

export function resetLayerAdjustments(masks: readonly Mask[], headIndex: number): Mask[] {
  const group = groupOfIndex(masks, headIndex)
  if (!group) return masks.slice()
  return masks.map((mask, i) => (i === group.headIndex ? { ...mask, adj: newAdj() } : mask))
}

export function invertLayerGroup(masks: readonly Mask[], headIndex: number): Mask[] {
  const group = groupOfIndex(masks, headIndex)
  if (!group) return masks.slice()
  return masks.map((mask, i) => {
    if (i !== group.headIndex) return mask
    if (group.slotCount === 1) return { ...mask, invert: !mask.invert }
    const next: Mask = { ...mask, groupInvert: !mask.groupInvert }
    if (!next.groupInvert) delete next.groupInvert
    return next
  })
}

export function moveLayerGroup(
  masks: readonly Mask[],
  headIndex: number,
  direction: -1 | 1,
): { masks: Mask[]; newHeadIndex: number } {
  const current = groupOfIndex(masks, headIndex)
  if (!current) return { masks: masks.slice(), newHeadIndex: -1 }
  return reorderLayerGroup(masks, current.groupIndex, current.groupIndex + direction)
}

export function reorderLayerGroup(
  masks: readonly Mask[],
  fromGroupIndex: number,
  toGroupIndex: number,
): { masks: Mask[]; newHeadIndex: number } {
  const groups = parseLayerGroups(masks)
  if (!Number.isInteger(fromGroupIndex) || fromGroupIndex < 0 || fromGroupIndex >= groups.length) {
    return { masks: masks.slice(), newHeadIndex: -1 }
  }
  const current = groups[fromGroupIndex]
  if (!Number.isFinite(toGroupIndex)) return { masks: masks.slice(), newHeadIndex: current.headIndex }
  const target = Math.max(0, Math.min(groups.length - 1, Math.trunc(toGroupIndex)))
  if (target === fromGroupIndex) return { masks: masks.slice(), newHeadIndex: current.headIndex }
  const reordered = groups.slice()
  const [moved] = reordered.splice(fromGroupIndex, 1)
  reordered.splice(target, 0, moved)
  const out: Mask[] = []
  let newHeadIndex = -1
  for (const group of reordered) {
    if (group === moved) newHeadIndex = out.length
    out.push(withoutOp(group.head), ...group.components.map(component => component.mask))
  }
  return { masks: cleanFirstHead(out), newHeadIndex }
}

export function duplicateLayerGroup(
  masks: readonly Mask[],
  headIndex: number,
): { masks: Mask[]; newHeadIndex: number } | null {
  const group = groupOfIndex(masks, headIndex)
  if (!group) return null
  if (masks.length + group.slotCount > MAX_MASKS) return null
  const clones = [group.head, ...group.components.map(component => component.mask)].map(cloneMaskItem)
  const headCopy = clones[0]
  headCopy.name = `${group.head.name ?? ''} copy`.slice(0, 40)
  delete headCopy.op
  const insertAt = group.endIndex + 1
  const out = [...masks.slice(0, insertAt), ...clones, ...masks.slice(insertAt)]
  return { masks: cleanFirstHead(out), newHeadIndex: insertAt }
}

export function deleteLayerGroup(masks: readonly Mask[], headIndex: number): Mask[] {
  const group = groupOfIndex(masks, headIndex)
  if (!group) return masks.slice()
  const out = [...masks.slice(0, group.headIndex), ...masks.slice(group.endIndex + 1)]
  return cleanFirstHead(out)
}

export function deleteMaskComponent(masks: readonly Mask[], index: number): Mask[] {
  const group = groupOfIndex(masks, index)
  if (!group) return masks.slice()
  if (index === group.headIndex) {
    if (group.slotCount === 1) {
      return cleanFirstHead([...masks.slice(0, group.headIndex), ...masks.slice(group.endIndex + 1)])
    }
    const promotedSource = group.components[0].mask
    const promoted: Mask = {
      ...promotedSource,
      adj: group.head.adj ? { ...group.head.adj } : newAdj(),
    }
    delete promoted.op
    delete promoted.groupInvert
    if (group.head.groupInvert) promoted.groupInvert = true
    const out = masks.slice()
    out.splice(group.headIndex, 1)
    out[group.headIndex] = promoted
    return cleanFirstHead(out)
  }
  return cleanFirstHead([...masks.slice(0, index), ...masks.slice(index + 1)])
}

export function insertLayerComponent(
  masks: readonly Mask[],
  headIndex: number,
  component: Mask,
  op: MaskOp,
): { masks: Mask[]; newIndex: number } | null {
  if (masks.length >= MAX_MASKS) return null
  const group = groupOfIndex(masks, headIndex)
  if (!group) return null
  const inserted = cloneMaskItem(component)
  inserted.op = op
  const newIndex = group.endIndex + 1
  const out = [...masks.slice(0, newIndex), inserted, ...masks.slice(newIndex)]
  return { masks: cleanFirstHead(out), newIndex }
}

export function effectiveMasksForView(
  masks: readonly Mask[],
  options: { bypassAll?: boolean; soloHeadIndex?: number | null } = {},
): Mask[] {
  const bypassAll = !!options.bypassAll
  const groups = parseLayerGroups(masks)
  const soloIndex = options.soloHeadIndex
  const soloHead = soloIndex != null
    ? groups.find(group => soloIndex >= group.headIndex && soloIndex <= group.endIndex)?.headIndex ?? -1
    : null
  const groupForIndex = new Map<number, LayerGroup>()
  for (const group of groups) {
    for (let i = group.headIndex; i <= group.endIndex; i++) groupForIndex.set(i, group)
  }
  return masks.map((mask, index) => {
    const group = groupForIndex.get(index)
    const soloOff = soloHead !== null && (!group || group.headIndex !== soloHead)
    return { ...mask, on: bypassAll || soloOff ? false : mask.on }
  })
}
