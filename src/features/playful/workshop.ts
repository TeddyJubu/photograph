import { lookById } from '../../engine/model/looks'
import { easeInOutCubic, easeOutBack, type DirectorSnapshot, type StageRect } from './renderer/backend'
import type { EditToken } from './tokens'

// CSS pixels shared by the 3D lamp and its caption. x,y is the lamp's base
// center; textX/textY center the caption block. Compact zoomed layouts park
// the lamp on a small shelf at the bottom-right.
export function lampLayout({ photo, width, height }: StageRect) {
  const right = Math.min(width, Math.max(0, photo.left + photo.width))
  const margin = width - right
  const compact = margin < 196 || height < 320
  if (compact) return { compact, unit: 43, x: width - 191, y: height - 27, textX: width - 94, textY: height - 46 }
  const center = right + Math.min(margin * 0.5, 180)
  const unit = Math.min(128, margin * 0.48, height * 0.28)
  const y = height * 0.5 + unit * 0.32
  return { compact, unit, x: center + unit * 0.13, y, textX: center, textY: y + 52 }
}

// One timeline pose for the reading light: rise in, arc over the photo edge,
// nod once on a real commit, sway while checking tones. Exit eases the whole
// lamp away without resetting the head first.
export function lampPose(s: DirectorSnapshot) {
  const run = !s.lead && !s.cueLead ? s.run : null
  const handoff = s.fromCue && s.phase === 'enter'
  const entering = s.phase === 'enter' || s.phase === 'cue'
  const p = handoff ? 1 : entering ? s.phaseT : run?.stage === 'capture' ? Math.min(1, s.elapsed / 300) : 1
  const leave = s.phase === 'exit' ? easeInOutCubic(s.phaseT) : 0
  const rise = easeOutBack(p, 1.14) * (1 - leave)
  const inspecting = run?.stage === 'wait' ? Math.sin(s.elapsed * Math.PI / 700) : 0
  const beat = run?.stage === 'write' ? s.elapsed / 525 : s.lead ? (s.t - 0.26) / 0.42 : -1
  const nod = beat > 0 && beat < 1 && !s.collapsed ? Math.sin(beat * Math.PI) ** 2 : 0
  const token = s.lead ?? s.cueLead
  const target = token?.target ?? run?.target
  const aim = target ? (target.v - 0.5) * 0.72 : 0
  const lean = (s.cueLead ? 0.17 : handoff ? 0.17 - 0.13 * easeInOutCubic(s.phaseT) : 0.04) + inspecting * 0.13 + nod * 0.15
  const tilt = -0.82 + aim + inspecting * 0.34 + nod * 0.46 + (1 - rise) * 0.48 + s.errorT * 0.18
  const light = token?.kind === 'exposure' ? 0.78 + token.sign * 0.2 : 0.85
  return { rise, lean, tilt, light: light * Math.max(0, rise) * (1 - 0.38 * nod), opacity: Math.min(1, p * 2.5) * (1 - leave) }
}

function describe(token: EditToken) {
  if (token.kind === 'look') return token.lookId && token.lookId !== 'none' ? lookById(token.lookId).name : 'Original look'
  if (token.kind === 'mask') return `${token.maskType ?? 'Local'} mask`
  if (token.kind === 'retouch') return 'Spot repair'
  if (token.kind === 'geo') return 'Framing'
  const names = { temp: 'Warmth', nr: 'Denoise', blur: 'Blur' }
  const label = token.kind === 'temp' || token.kind === 'nr' || token.kind === 'blur'
    ? names[token.kind] : token.kind[0].toUpperCase() + token.kind.slice(1)
  const amount = Math.abs(token.rawDelta)
  const value = token.kind === 'exposure' ? `${amount.toFixed(2)} EV` : +amount.toFixed(2)
  return `${label} ${token.sign > 0 ? '+' : '−'}${value}`
}

export function slipText(snap: DirectorSnapshot) {
  const tool = snap.lead ?? snap.cueLead
  if (tool) return {
    stamp: snap.cueLead ? 'Preview' : 'Applied',
    detail: describe(tool), extra: snap.support ? describe(snap.support) : '',
  }
  if (snap.run) {
    const { stage, label } = snap.run
    if (label === 'Demo') return { stamp: 'Preview animation', detail: 'Desk lamp', extra: '' }
    const detail = stage === 'capture' ? 'Reading light'
      : stage === 'wait' ? 'Checking tones'
      : label === 'Auto-balance' ? 'Suggestion ready' : 'Preparing suggestions'
    return { stamp: label === 'Auto-balance' ? 'Auto-balance' : 'Assistant', detail, extra: '' }
  }
  return null
}
