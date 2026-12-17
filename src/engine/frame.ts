// Frames, borders, date stamp and text. Faithful port of legacy index.html:5050-5171.
// One drawing routine serves the screen (on the overlay, around the GL picture) and
// the export (a 2-D canvas).
import { TEXT_FONTS } from './model/recipe'
import type { Frame, Recipe, TextLayer } from './model/recipe'
export type { Frame, TextLayer } from './model/recipe'

export type Rect = [number, number, number, number]
export type ImgMeta = { exif?: { taken?: string } }
export type FrameLayout = { W: number; H: number; x: number; y: number; w: number; h: number; r: number; or: number }
export type TextHit = { i: number; r: Rect }
export type FrameMeta = { frameNo?: number } | null
export type Paintable = Pick<Recipe, 'frame' | 'text'>

// Printed film stock lettering is part of the legacy artwork, not an app watermark.
const FILM_STOCK = 'VIGNETTE 400'

export const PAPER: Record<string, string> = {
  white: '#f6f4ef', black: '#0b0b0b', film: '#0c0b0a', instant: '#f2efe7',
  rounded: '#f6f4ef', ticket: '#efe5cf', scrap: '#fbfaf6', gallery: '#f7f6f2',
}
export const MONO_STACK = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'

// frame geometry in photo pixels: outer W x H, photo at x,y (size ow x oh), corner radius r
export function frameLayout(ow: number, oh: number, F: Frame | null | undefined): FrameLayout | null {
  if (!F || (F.style === 'none' && F.aspect === 'fit')) return null
  const sh = Math.min(ow, oh), b = F.size / 100 * sh; let l = b, r = b, t = b, bt = b, rad = 0, orad = 0
  if (F.style === 'none') l = r = t = bt = 0
  if (F.style === 'film') { const v = Math.max(sh * 0.11, b); t = bt = v; l = r = Math.max(sh * 0.035, b * 0.4) }
  if (F.style === 'instant') { const s = Math.max(sh * 0.05, b); l = r = t = s; bt = s * 3.6 }
  if (F.style === 'rounded') { rad = sh * 0.035; orad = b > 0 ? sh * 0.045 : rad }
  if (F.style === 'ticket') { const s = Math.max(sh * 0.04, b); l = t = bt = s; r = Math.max(sh * 0.36, s * 4); orad = sh * 0.03 }   // a stub on the right
  if (F.style === 'scrap') { const s = Math.max(sh * 0.035, b); l = r = t = s; bt = s * 1.6 }
  if (F.style === 'gallery') { const s = Math.max(sh * 0.13, b * 2.2); l = r = t = s; bt = s * 1.35 }   // a wide mat, a caption under
  let W = ow + l + r, H = oh + t + bt, x = l, y = t
  if (F.aspect !== 'fit') { const [a, c] = F.aspect.split(':').map(Number), A = a / c
    if (W / H < A) { const nW = H * A; x += (nW - W) / 2; W = nW } else { const nH = W / A; y += (nH - H) / 2; H = nH } }
  return { W, H, x, y, w: ow, h: oh, r: rad, or: orad }
}

export const framePaper = (F: Frame) => F.style === 'color' ? F.color : F.style === 'none' ? '#ffffff' : PAPER[F.style] || '#f6f4ef'

export function rrect(x: CanvasRenderingContext2D, X: number, Y: number, W: number, H: number, r: number) {
  if (r <= 0) { x.rect(X, Y, W, H); return }
  r = Math.min(r, W / 2, H / 2)
  x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r)
  x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath()
}

export const lumHex = (h: string) => { const n = parseInt(h.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255 }

// o: outer rect [x,y,w,h] in canvas px; ph: photo rect; k: canvas px per photo px; meta: {date, frameNo}
export function paintFrame(
  x: CanvasRenderingContext2D, o: Rect, ph: Rect, F: Frame, L: FrameLayout, k: number, meta: FrameMeta, screen: boolean,
) {
  x.save()
  if (screen) { // a soft shadow on the bench, outside the paper only
    x.save(); x.beginPath(); x.rect(-1e4, -1e4, 3e4, 3e4); rrect(x, o[0], o[1], o[2], o[3], L.or * k); x.clip('evenodd')
    x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 26; x.shadowOffsetY = 8; x.fillStyle = '#000'; x.beginPath(); rrect(x, o[0], o[1], o[2], o[3], L.or * k); x.fill(); x.restore()
  }
  x.fillStyle = framePaper(F); x.beginPath(); rrect(x, o[0], o[1], o[2], o[3], L.or * k); rrect(x, ph[0], ph[1], ph[2], ph[3], L.r * k); x.fill('evenodd')
  if (F.style === 'film') paintRebate(x, o, ph, k, meta)
  if (F.style === 'ticket') paintTicket(x, o, ph, k)
  if (F.style === 'scrap') paintTape(x, o, ph)
  if (F.style === 'gallery') { x.strokeStyle = 'rgba(0,0,0,.22)'; x.lineWidth = Math.max(1, Math.min(ph[2], ph[3]) * 0.004); x.strokeRect(ph[0] - x.lineWidth * 3, ph[1] - x.lineWidth * 3, ph[2] + x.lineWidth * 6, ph[3] + x.lineWidth * 6) }
  if (F.style === 'instant') { x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = Math.max(1, k * 1.2); x.strokeRect(ph[0] - 0.5, ph[1] - 0.5, ph[2] + 1, ph[3] + 1) }
  if (F.style !== 'film' && F.style !== 'none' && F.style !== 'black' && !(F.style === 'color' && lumHex(F.color) < 0.3)) { // paper tooth: a whisper of texture so it reads as paper
    const g = x.createLinearGradient(o[0], o[1], o[0] + o[2], o[1] + o[3]); g.addColorStop(0, 'rgba(255,255,255,.05)'); g.addColorStop(1, 'rgba(0,0,0,.05)')
    x.fillStyle = g; x.beginPath(); rrect(x, o[0], o[1], o[2], o[3], L.or * k); rrect(x, ph[0], ph[1], ph[2], ph[3], L.r * k); x.fill('evenodd') }
  x.restore()
}

export function paintTicket(x: CanvasRenderingContext2D, o: Rect, ph: Rect, k: number) { // perforation between the photo and the stub, with a notch top and bottom
  void k
  const sx = ph[0] + ph[2] + (o[0] + o[2] - ph[0] - ph[2]) * 0.16, sh = Math.min(ph[2], ph[3]), nr = sh * 0.035
  x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(sx, o[1], nr, 0, 6.2832); x.arc(sx, o[1] + o[3], nr, 0, 6.2832); x.fill(); x.restore()
  x.save(); x.strokeStyle = 'rgba(60,40,20,.45)'; x.lineWidth = Math.max(1, sh * 0.004); x.setLineDash([sh * 0.012, sh * 0.012]); x.beginPath(); x.moveTo(sx, o[1] + nr * 1.4); x.lineTo(sx, o[1] + o[3] - nr * 1.4); x.stroke(); x.restore()
}

export function paintTape(x: CanvasRenderingContext2D, o: Rect, ph: Rect) { // two strips of paper tape holding the print down
  void o
  const sh = Math.min(ph[2], ph[3]), w = sh * 0.3, h = sh * 0.075
  for (const [cx, cy, a] of [[ph[0] + sh * 0.02, ph[1] + sh * 0.01, -0.62], [ph[0] + ph[2] - sh * 0.02, ph[1] + sh * 0.01, 0.62]] as const) {
    x.save(); x.translate(cx, cy); x.rotate(a); x.fillStyle = 'rgba(236,226,196,.82)'; x.shadowColor = 'rgba(0,0,0,.18)'; x.shadowBlur = h * 0.3; x.beginPath()
    x.moveTo(-w / 2, -h / 2); for (let i = 0; i <= 6; i++) x.lineTo(-w / 2 + w * i / 6, -h / 2 + (i % 2 ? h * 0.06 : 0)); x.lineTo(w / 2, h / 2); for (let i = 6; i >= 0; i--) x.lineTo(-w / 2 + w * i / 6, h / 2 - (i % 2 ? h * 0.06 : 0)); x.closePath(); x.fill(); x.restore() }
}

export function paintRebate(x: CanvasRenderingContext2D, o: Rect, ph: Rect, k: number, meta: FrameMeta) { // 35 mm rebate: sprocket holes, edge print, frame numbers
  void k
  const top = ph[1] - o[1], bot = o[1] + o[3] - ph[1] - ph[3], sh = Math.min(ph[2], ph[3])
  const hw = sh * 0.034, hh = Math.min(top, bot) * 0.42, pitch = sh * 0.0705, r = hw * 0.22
  x.fillStyle = '#e9e4da'
  for (const yc of [o[1] + top * 0.5, o[1] + o[3] - bot * 0.5]) for (let xx = o[0] + pitch * 0.5; xx < o[0] + o[2] - hw; xx += pitch) { x.beginPath(); rrect(x, xx, yc - hh / 2, hw, hh, r); x.fill() }
  const fs = Math.max(6, top * 0.17); x.font = '700 ' + fs + 'px ' + MONO_STACK; x.textBaseline = 'middle'; x.fillStyle = 'rgba(232,142,52,.88)'
  const y1 = o[1] + top * 0.12 + fs * 0.5, y2 = o[1] + o[3] - bot * 0.12 - fs * 0.5, n = (meta && meta.frameNo) || 12
  x.textAlign = 'left'; x.fillText(FILM_STOCK, ph[0] + sh * 0.04, y1); x.fillText(n + '   \u25B8 ' + n + 'A', ph[0] + ph[2] * 0.55, y1)
  x.textAlign = 'right'; x.fillText((n + 1) + 'A', ph[0] + ph[2] - sh * 0.02, y2)
  x.textAlign = 'left'; let bx = ph[0] + sh * 0.04; const bh = fs * 0.8; for (let i = 0; i < 22; i++) { const wd = ((i * 7 + n) % 3 + 1) * fs * 0.09; x.fillRect(bx, y2 - bh / 2, wd, bh); bx += wd + fs * 0.12 }
}

export function dateString(F: Pick<Frame, 'dateText'>, img?: ImgMeta) {
  if (F.dateText) return F.dateText
  const t = img && img.exif && img.exif.taken; let d: Date | null = null
  if (t && /^\d{4}:\d\d:\d\d/.test(t)) d = new Date(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10))
  if (!d || isNaN(d.getTime())) d = new Date()
  return "'" + String(d.getFullYear()).slice(2) + '  ' + (d.getMonth() + 1) + '  ' + d.getDate()
}

export function paintDate(x: CanvasRenderingContext2D, ph: Rect, F: Frame, img?: ImgMeta) { // the orange imprint of a compact camera's date back
  const sh = Math.min(ph[2], ph[3]), fs = Math.max(9, sh * 0.05, ph[2] * 0.034), s = dateString(F, img)
  x.save(); x.font = '600 ' + fs + 'px ' + MONO_STACK; x.textAlign = 'right'; x.textBaseline = 'alphabetic'
  const px = ph[0] + ph[2] - sh * 0.05, py = ph[1] + ph[3] - sh * 0.05
  x.globalCompositeOperation = 'lighter'; x.shadowColor = 'rgba(255,110,20,.85)'; x.shadowBlur = fs * 0.55; x.fillStyle = 'rgba(255,140,40,.92)'; x.fillText(s, px, py)
  x.shadowBlur = 0; x.fillStyle = 'rgba(255,196,120,.55)'; x.fillText(s, px, py); x.restore()
}

export const fontFor = (t: Pick<TextLayer, 'font'>, px: number) =>
  (TEXT_FONTS.find(f => f[0] === t.font) || TEXT_FONTS[0])[2].replace('{s}', String(Math.round(px)))

// text boxes, in outer-frame coordinates (0..1), for hit testing on screen
export function paintText(x: CanvasRenderingContext2D, o: Rect, P: Pick<Recipe, 'text'>, hitOut: TextHit[] | null) {
  const sh = Math.min(o[2], o[3])
  P.text.forEach((t, i) => {
    const px = t.size / 100 * sh; x.save(); x.font = fontFor(t, px); x.textAlign = t.align; x.textBaseline = 'middle'; if (t.ls && 'letterSpacing' in x) x.letterSpacing = (t.ls * px).toFixed(1) + 'px'
    const X = o[0] + t.x * o[2], Y = o[1] + t.y * o[3]; const lines = (t.up ? String(t.t).toUpperCase() : String(t.t)).split('\n'); let wmax = 0; for (const l of lines) wmax = Math.max(wmax, x.measureText(l).width)
    if (wmax > o[2] * 0.92) { const k = o[2] * 0.92 / wmax; wmax *= k; x.font = fontFor(t, px * k); if (t.ls && 'letterSpacing' in x) x.letterSpacing = (t.ls * px * k).toFixed(1) + 'px' }
    const dark = lumHex(t.color) < 0.5; x.shadowColor = dark ? 'rgba(255,255,255,.25)' : 'rgba(0,0,0,.45)'; x.shadowBlur = px * 0.25; x.fillStyle = t.color
    lines.forEach((l, j) => x.fillText(l, X, Y + (j - (lines.length - 1) / 2) * px * 1.15))
    x.restore()
    if (hitOut) { const hw = wmax, hh = px * 1.15 * lines.length, x0 = t.align === 'left' ? X : t.align === 'right' ? X - hw : X - hw / 2; hitOut.push({ i, r: [x0 - 8, Y - hh / 2 - 6, hw + 16, hh + 12] }) }
  })
}

export async function loadFonts(P: Pick<Recipe, 'text'>) {
  if (typeof document === 'undefined' || !document.fonts || !document.fonts.load) return
  try { await Promise.race([Promise.all(P.text.map(t => document.fonts.load(fontFor(t, 40), t.t || 'A'))), new Promise(r => setTimeout(r, 1200))]) } catch { /* fonts are best effort */ }
}

// export: wrap a rendered photo canvas in its frame and text
export async function composeFrame(photo: HTMLCanvasElement, P: Paintable, img?: ImgMeta): Promise<HTMLCanvasElement> {
  const ow = photo.width, oh = photo.height, F = P.frame, L = frameLayout(ow, oh, F)
  if (!L && !F.date && !P.text.length) return photo
  await loadFonts(P)
  const W = L ? Math.round(L.W) : ow, H = L ? Math.round(L.H) : oh, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d')
  if (!x) throw new Error('2D canvas context unavailable')
  const ph: Rect = L ? [Math.round(L.x), Math.round(L.y), ow, oh] : [0, 0, ow, oh]
  if (L) { x.fillStyle = framePaper(F); x.fillRect(0, 0, W, H) }
  x.save(); if (L && L.r > 0) { x.beginPath(); rrect(x, ph[0], ph[1], ow, oh, L.r); x.clip() } x.drawImage(photo, ph[0], ph[1]); x.restore()
  if (L) { x.save(); if (L.or > 0) { x.globalCompositeOperation = 'destination-in'; x.beginPath(); rrect(x, 0, 0, W, H, L.or); x.fill(); x.globalCompositeOperation = 'source-over' } paintFrame(x, [0, 0, W, H], ph, F, L, 1, { frameNo: 12 }, false); x.restore() }
  if (F.date) paintDate(x, ph, F, img)
  if (P.text.length) paintText(x, [0, 0, W, H], P, null)
  if (L && L.or > 0) { const c2 = document.createElement('canvas'); c2.width = W; c2.height = H; const y = c2.getContext('2d'); if (!y) throw new Error('2D canvas context unavailable'); y.fillStyle = '#ffffff'; y.fillRect(0, 0, W, H); y.drawImage(cv, 0, 0); return c2 }
  return cv
}
