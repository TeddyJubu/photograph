// Baseline for the Blood/WASM pilot: time histFrom at the sizes the app really
// feeds it (160px live scope, 360px reference grid) and at full-res sizes.
// Run: node bench/histogram.ts
import { emptyHistogram, histFrom } from '../src/features/editor/histogram.ts'

const sizes: [string, number, number][] = [
  ['160px live scope', 160, 107],
  ['360px reference', 360, 240],
  ['1600px preview', 1600, 1067],
  ['24MP full res', 6000, 4000],
]

for (const [label, w, h] of sizes) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < px.length; i++) px[i] = (i * 2654435761) >>> 24
  const s = emptyHistogram()
  const runs = Math.max(5, Math.round(2e8 / px.length))
  for (let i = 0; i < 3; i++) histFrom(px, s) // warm up the JIT
  const t: number[] = []
  for (let i = 0; i < runs; i++) { const a = performance.now(); histFrom(px, s); t.push(performance.now() - a) }
  t.sort((a, b) => a - b)
  console.log(`${label.padEnd(18)} median ${t[t.length >> 1].toFixed(3)} ms  (${runs} runs)`)
}
