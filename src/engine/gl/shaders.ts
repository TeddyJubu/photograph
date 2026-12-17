// Verbatim GLSL ES 3.00 sources for the WebGL2 develop pipeline, extracted
// mechanically from the legacy single-file engine (index.html lines
// 1184-1591) — port, not rewrite. The legacy template-literal substitutions
// are baked in exactly as the legacy runtime rendered them:
//   MAXM = 10, W2 = 25.0, PIV = 0.21716, LN = 1024.
export { default as FS_COPY } from './shaders/fs-copy.glsl?raw'
export { default as FS_RAWDEV } from './shaders/fs-rawdev.glsl?raw'
import common from './shaders/common.glsl?raw'
import vs from './shaders/vs.glsl?raw'
import vsView from './shaders/vs-view.glsl?raw'
import fsGeom from './shaders/fs-geom.glsl?raw'
import fsNr from './shaders/fs-nr.glsl?raw'
import fsGauss from './shaders/fs-gauss.glsl?raw'
import fsDown from './shaders/fs-down.glsl?raw'
import fsBright from './shaders/fs-bright.glsl?raw'
import fsUp from './shaders/fs-up.glsl?raw'
import fsDev from './shaders/fs-dev.glsl?raw'
import fsFin from './shaders/fs-fin.glsl?raw'
import fsView from './shaders/fs-view.glsl?raw'

export const GLSL_COMMON = common
export const VS = vs
export const VS_VIEW = vsView
export const FS_GEOM = fsGeom
export const FS_NR = fsNr
export const FS_GAUSS = fsGauss
export const FS_DOWN = fsDown
export const FS_BRIGHT = fsBright
export const FS_UP = fsUp
export const FS_DEV = fsDev
export const FS_FIN = fsFin
export const FS_VIEW = fsView

/** Prepended when half-float render targets are unavailable (legacy hdrDefs, index.html:1674). */
export const ENC8_DEFS = '#define ENC8\n'
/** Prepended in the full-precision gl16 mode. */
export const FLOAT_DEFS = ''

// Legacy program assembly (index.html:1612): every offscreen fragment shader
// is prefixed with the version/precision header, the ENC8 define for 8-bit
// mode, the stage output declaration and the shared GLSL_COMMON helpers.
// Only the on-screen view pass flips Y — that flip lives in VS_VIEW, not here.
const HEADER = '#version 300 es\nprecision highp float;precision highp sampler2DArray;\n'
export function assembleFragment(body: string, hdrDefs: string): string {
  return HEADER + hdrDefs + 'in vec2 vUv; out vec4 o;\n' + GLSL_COMMON + body
}
