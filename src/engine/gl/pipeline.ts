// WebGL2 develop pipeline, ported from the legacy single-file engine
// (index.html:1171-1910). Port, not rewrite: pass order, uniform values,
// target formats, pyramid level selection and the offscreen coordinate
// contract are kept exactly; only the shared-global plumbing around the
// legacy Engine is replaced by a per-canvas pipeline object.
//
// Coordinate contract (legacy index.html:1175-1177): every offscreen pass
// renders with texture v=0 at the TOP image row (UNPACK_FLIP_Y_WEBGL=false),
// so readPixels row 0 is the top row and render() returns top-first RGBA8.
// Only the on-screen view() pass flips Y (VS_VIEW), matching legacy.
//
// Scope: full stage-0 render for bitmap (TexImageSource) and RAW (RawSource,
// gl16 only) inputs — geometry, noise reduction, blur pyramid, develop,
// sharpen, bloom, finish, LUT and mask upload, final RGBA8 readback — plus the
// on-screen view pass.
// Not ported: procedural demo scenes, tiled / shared / incremental stages, and
// the small-scope readback helper.
import { transmission } from '../analysis/transmission'
import { LUT_N } from '../math/color'
import { MASK_RES, MAX_MASKS } from '../model/recipe'
import type { RawSource } from '../raw/source'
import type { Uniforms } from './uniforms'
import {
  ENC8_DEFS, FLOAT_DEFS, FS_BRIGHT, FS_COPY, FS_DEV, FS_DOWN, FS_FIN, FS_GAUSS, FS_GEOM, FS_NR, FS_RAWDEV,
  FS_UP, FS_VIEW, VS, VS_VIEW, assembleFragment,
} from './shaders'

/** Raster mask layers are MASK_RES^2 over source uv (legacy index.html:1179). */
export { MASK_RES }

export type PipelineMode = 'gl16' | 'gl8'

type Vec = Float32Array | readonly number[]

/** Options for the on-screen view pass (legacy E.view, index.html:1889-1906). */
export interface ViewOptions {
  /** Split position 0..1 (before | after). */
  split?: number
  /** Clipping overlay: 1 highlights, 2 shadows, 3 both; `true` = 3. */
  clip?: number | boolean
  /** Mask overlay strength 0..1; negative highlights mask edges. */
  overlay?: number
  /** Soft proof (matte paper simulation). */
  proof?: boolean
  /** Output dimming multiplier (default 1). */
  dim?: number
  /** Liquid wipe pool: [x, y, radius, phase] in 0..1 canvas coords. */
  wipe?: readonly [number, number, number, number]
  /** Nearest-neighbour sampling (100% zoom). */
  nearest?: boolean
  /** Generate mipmaps while minifying (zoomed out). */
  minify?: boolean
  /** Canvas clear value 0..1 before the pass (default 0). */
  bg?: number
  /** Develop fade-in, 0..1 (1 = fully developed, default 1). */
  devIn?: number
  /** Light-up shim position; < -1 disables (default -9). */
  shim?: number
  /** Mask overlay colour (default legacy [0.93, 0.16, 0.13]). */
  ovCol?: readonly [number, number, number]
  /** Mask overlay mode 0..2 (default 0). */
  ovMode?: number
  /** Animated overlay phase (default 0). */
  ovT?: number
}

export interface Pipeline {
  /** 'gl16' when RGBA16F render targets actually complete, otherwise 'gl8' (ENC8 shaders). */
  readonly mode: PipelineMode
  /** GL MAX_TEXTURE_SIZE of the pipeline's context. */
  readonly maxTex: number
  /** True only when the last render used a RAW-developed source, false for bitmap. */
  readonly rawActive: boolean
  /** Unedited, top-first sRGB pixels for source-space analysis. */
  readSource(bitmap: TexImageSource, srcW: number, srcH: number, w: number, h: number, raw?: RawSource): Uint8Array
  /**
   * Full stage-0 render of `bitmap` into an offscreen target of width x height.
   * Returns top-first RGBA8 pixels (length width * height * 4), matching the
   * legacy offscreen contract (v=0 is the top image row).
   *
   * The bitmap is uploaded once per pipeline (sRGB texture + mipmaps) and
   * re-uploaded only when a different bitmap reference is passed; pass the
   * same reference for repeated renders. `lut` is LUT_N*2*4 floats (row 0
   * user curves, row 1 look curves) and is uploaded on every call. `masks[i]`
   * is a MASK_RES*MASK_RES R8 layer uploaded to TEXTURE_2D_ARRAY layer i;
   * undefined layers are left untouched. In gl16 mode `raw` is developed
   * through FS_RAWDEV into a uniforms.srcW x uniforms.srcH float source;
   * oversized or failed RAW uploads fall back to `bitmap`. gl8 ignores `raw`.
   */
  render(
    bitmap: TexImageSource,
    uniforms: Uniforms,
    lut: Float32Array,
    masks: readonly (Uint8Array | undefined)[],
    width: number,
    height: number,
    raw?: RawSource,
  ): Uint8Array
  /**
   * render() without stalling the main thread: the readback goes through a
   * pixel-pack buffer and resolves once a GPU fence signals.
   */
  renderAsync(...args: Parameters<Pipeline['render']>): Promise<Uint8Array>
  /** Draw the last rendered frame to the canvas (screen pass, VS_VIEW flips Y). */
  view(rect: readonly [number, number, number, number], v?: ViewOptions): void
  /** Release every GL object owned by the pipeline. Idempotent. */
  dispose(): void
}

interface Prog {
  readonly p: WebGLProgram
  readonly loc: (name: string) => WebGLUniformLocation | null
}

interface Target {
  readonly tex: WebGLTexture
  readonly fbo: WebGLFramebuffer
  readonly w: number
  readonly h: number
}

interface Programs {
  readonly copy: Prog
  readonly geom: Prog
  readonly nr: Prog
  readonly gauss: Prog
  readonly down: Prog
  readonly bright: Prog
  readonly up: Prog
  readonly dev: Prog
  readonly rawdev: Prog
  readonly fin: Prog
  readonly view: Prog
}

interface Pipe {
  w: number
  h: number
  L0: Target | null
  L1: Target | null
  dev: Target | null
  fin: Target | null
  S1: Target | null
  S2: Target | null
  D: Target[]
  B: Target[]
  Uc: Target[]
  G: Target[]
  glow: boolean
  mip: boolean
}

const toF32 = (a: Vec): Float32Array => (a instanceof Float32Array ? a : Float32Array.from(a))

export const CTX_ATTRS: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
}

class GlPipeline implements Pipeline {
  readonly mode: PipelineMode
  readonly maxTex: number

  get rawActive(): boolean {
    return this.srcRaw !== null
  }

  private readonly canvas: HTMLCanvasElement
  private readonly gl: WebGL2RenderingContext
  private readonly floatMode: boolean
  private readonly hdrDefs: string
  private readonly progs: Programs
  private readonly vao: WebGLVertexArrayObject
  private readonly vbo: WebGLBuffer
  private readonly lutTex: WebGLTexture
  private readonly maskTex: WebGLTexture
  private readonly transTex: WebGLTexture
  private readonly pipe: Pipe = {
    w: 0, h: 0, L0: null, L1: null, dev: null, fin: null, S1: null, S2: null,
    D: [], B: [], Uc: [], G: [], glow: false, mip: false,
  }
  private srcTex: WebGLTexture | null = null
  private srcBitmap: TexImageSource | null = null
  private srcRaw: RawSource | null = null
  private rawOutW = 0
  private rawOutH = 0
  private cur: Prog | null = null
  private transmissionReady = false
  private disposed = false

  constructor(canvas: HTMLCanvasElement, force?: '8bit') {
    this.canvas = canvas
    let gl: WebGL2RenderingContext | null = null
    try {
      gl = canvas.getContext('webgl2', CTX_ATTRS)
    } catch {
      gl = null
    }
    if (!gl) throw new Error('Photograph: WebGL2 is not available for this canvas.')
    this.gl = gl
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)

    // Float render-target support, tested by actually completing a framebuffer
    // (legacy index.html:1662-1673). Forced '8bit' skips the probe.
    let floatMode = false
    if (force !== '8bit') {
      gl.getExtension('EXT_color_buffer_float')
      gl.getExtension('EXT_color_buffer_half_float')
      const probe = gl.createTexture()
      if (!probe) throw new Error('Photograph: createTexture failed.')
      gl.bindTexture(gl.TEXTURE_2D, probe)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null)
      const f = gl.createFramebuffer()
      if (!f) throw new Error('Photograph: createFramebuffer failed.')
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, probe, 0)
      floatMode = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.deleteFramebuffer(f)
      gl.deleteTexture(probe)
      while (gl.getError()) { /* clear probe-time errors, like legacy */ }
    }
    this.floatMode = floatMode
    this.hdrDefs = floatMode ? FLOAT_DEFS : ENC8_DEFS
    this.mode = floatMode ? 'gl16' : 'gl8'

    // Full-screen triangle with attribute location 0, as legacy.
    const vao = gl.createVertexArray()
    if (!vao) throw new Error('Photograph: createVertexArray failed.')
    gl.bindVertexArray(vao)
    this.vao = vao
    const vbo = gl.createBuffer()
    if (!vbo) throw new Error('Photograph: createBuffer failed.')
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.vbo = vbo

    const mk = (body: string, vs: string = VS): Prog => this.prog(assembleFragment(body, this.hdrDefs), vs)
    this.progs = {
      copy: mk(FS_COPY),
      geom: mk(FS_GEOM),
      nr: mk(FS_NR),
      gauss: mk(FS_GAUSS),
      down: mk(FS_DOWN),
      bright: mk(FS_BRIGHT),
      up: mk(FS_UP),
      dev: mk(FS_DEV),
      rawdev: mk(FS_RAWDEV),
      fin: mk(FS_FIN),
      view: mk(FS_VIEW, VS_VIEW),
    }

    this.transTex = this.tex2d(4, 4, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR)
    // LUT: row 0 user curves, row 1 look curves (legacy index.html:1681).
    this.lutTex = this.tex2d(
      LUT_N, 2,
      this.floatMode ? gl.RGBA16F : gl.RGBA8,
      gl.RGBA,
      this.floatMode ? gl.FLOAT : gl.UNSIGNED_BYTE,
      gl.LINEAR,
    )
    const maskTex = gl.createTexture()
    if (!maskTex) throw new Error('Photograph: createTexture failed.')
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, maskTex)
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R8, MASK_RES, MASK_RES, MAX_MASKS, 0, gl.RED, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.maskTex = maskTex
  }

  private prog(fsSrc: string, vsSrc: string): Prog {
    const gl = this.gl
    const compile = (type: GLenum, src: string): WebGLShader => {
      const s = gl.createShader(type)
      if (!s) throw new Error('Photograph: createShader failed.')
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const m = gl.getShaderInfoLog(s) ?? 'unknown error'
        gl.deleteShader(s)
        throw new Error(`Photograph: shader compile failed: ${m}\n${src.split('\n').slice(0, 4).join('\n')}`)
      }
      return s
    }
    const p = gl.createProgram()
    if (!p) throw new Error('Photograph: createProgram failed.')
    const vs = compile(gl.VERTEX_SHADER, vsSrc)
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc)
    gl.attachShader(p, vs)
    gl.attachShader(p, fs)
    gl.bindAttribLocation(p, 0, 'aPos')
    gl.linkProgram(p)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const m = gl.getProgramInfoLog(p) ?? 'unknown error'
      gl.deleteProgram(p)
      throw new Error(`Photograph: program link failed: ${m}`)
    }
    const u: Record<string, WebGLUniformLocation | null> = {}
    return { p, loc: (n: string) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) }
  }

  private tex2d(w: number, h: number, ifmt: GLenum, fmt: GLenum, type: GLenum, filter: GLenum, data: ArrayBufferView | null = null): WebGLTexture {
    const gl = this.gl
    const t = gl.createTexture()
    if (!t) throw new Error('Photograph: createTexture failed.')
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }

  private target(w: number, h: number, kind: 'f' | '8'): Target {
    w = Math.max(1, w | 0)
    h = Math.max(1, h | 0)
    const gl = this.gl
    const fl = kind === 'f' && this.floatMode
    const tex = this.tex2d(w, h, fl ? gl.RGBA16F : gl.RGBA8, gl.RGBA, fl ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, gl.LINEAR)
    const fbo = gl.createFramebuffer()
    if (!fbo) {
      gl.deleteTexture(tex)
      throw new Error('Photograph: createFramebuffer failed.')
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.deleteFramebuffer(fbo)
      gl.deleteTexture(tex)
      throw new Error(`Photograph: ${w}x${h} ${kind === 'f' && this.floatMode ? 'RGBA16F' : 'RGBA8'} framebuffer is incomplete in ${this.mode} mode.`)
    }
    return { tex, fbo, w, h }
  }

  private freeTarget(t: Target | null): void {
    if (!t) return
    this.gl.deleteTexture(t.tex)
    this.gl.deleteFramebuffer(t.fbo)
  }

  private resetPipe(): void {
    const p = this.pipe
    p.L0 = p.L1 = p.dev = p.fin = p.S1 = p.S2 = null
    p.D = []
    p.B = []
    p.Uc = []
    p.G = []
    p.w = 0
    p.h = 0
    p.glow = false
    p.mip = false
  }

  private freePipe(): void {
    const p = this.pipe
    this.freeTarget(p.L0)
    this.freeTarget(p.L1)
    this.freeTarget(p.dev)
    this.freeTarget(p.fin)
    this.freeTarget(p.S1)
    this.freeTarget(p.S2)
    for (const t of p.D) this.freeTarget(t)
    for (const t of p.B) this.freeTarget(t)
    for (const t of p.Uc) this.freeTarget(t)
    for (const t of p.G) this.freeTarget(t)
    this.resetPipe()
  }

  // ---- uniform helpers (legacy U, index.html:1623-1630) ---------------------

  private use(P: Prog): Prog {
    if (this.cur !== P) {
      this.gl.useProgram(P.p)
      this.cur = P
    }
    return P
  }

  private loc(n: string): WebGLUniformLocation | null {
    const c = this.cur
    if (!c) throw new Error('Photograph: no program in use.')
    return c.loc(n)
  }

  private f1(n: string, v: number): void {
    this.gl.uniform1f(this.loc(n), v)
  }

  private i1(n: string, v: number): void {
    this.gl.uniform1i(this.loc(n), v)
  }

  private f2(n: string, a: number, b: number): void {
    this.gl.uniform2f(this.loc(n), a, b)
  }

  private f3(n: string, v: Vec): void {
    this.gl.uniform3f(this.loc(n), v[0], v[1], v[2])
  }

  private f4(n: string, v: Vec): void {
    this.gl.uniform4f(this.loc(n), v[0], v[1], v[2], v[3])
  }

  private m3(n: string, m: Vec): void {
    this.gl.uniformMatrix3fv(this.loc(n), false, toF32(m))
  }

  private a3(n: string, a: Vec): void {
    this.gl.uniform3fv(this.loc(n), toF32(a))
  }

  private a4(n: string, a: Vec): void {
    this.gl.uniform4fv(this.loc(n), toF32(a))
  }

  private tex(n: string, unit: number, t: WebGLTexture, target: GLenum = this.gl.TEXTURE_2D): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, t)
    gl.uniform1i(this.loc(n), unit)
  }

  private bind(t: Target | null): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null)
    if (t) gl.viewport(0, 0, t.w, t.h)
  }

  private draw(): void {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3)
  }

  // ---- pipe allocation (legacy ensure/ensureBloom/ensureG, 1762-1786) -------

  private ensure(w: number, h: number): void {
    const p = this.pipe
    if (p.w === w && p.h === h) return
    this.freePipe()
    p.w = w
    p.h = h
    p.L0 = this.target(w, h, 'f')
    p.dev = this.target(w, h, 'f')
    p.fin = this.target(w, h, '8')
    let cw = w
    let ch = h
    for (let i = 0; i < 7; i++) {
      cw = Math.ceil(cw / 2)
      ch = Math.ceil(ch / 2)
      p.D.push(this.target(cw, ch, 'f'))
      if (Math.min(cw, ch) <= 6) break
    }
  }

  private ensureBloom(): void {
    const p = this.pipe
    if (p.B.length) return
    let cw = p.w
    let ch = p.h
    for (let i = 0; i < 6; i++) {
      cw = Math.ceil(cw / 2)
      ch = Math.ceil(ch / 2)
      p.B.push(this.target(cw, ch, 'f'))
      p.Uc.push(this.target(cw, ch, 'f'))
      if (Math.min(cw, ch) <= 8) break
    }
  }

  // ---- uploads (legacy sourceFrom/setLut/setMaskLayer, 1693-1698, 1787-1800) --

  // Legacy srcParams (index.html:1713-1718); caller binds the target texture.
  private srcParams(): void {
    const gl = this.gl
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const af = gl.getExtension('EXT_texture_filter_anisotropic')
    if (af) gl.texParameterf(gl.TEXTURE_2D, af.TEXTURE_MAX_ANISOTROPY_EXT, 4)
  }

  private uploadSource(bitmap: TexImageSource): void {
    if (this.srcTex && this.srcBitmap === bitmap) return
    const gl = this.gl
    if (this.srcTex) gl.deleteTexture(this.srcTex)
    this.srcTex = null
    this.srcBitmap = null
    this.srcRaw = null
    const t = gl.createTexture()
    if (!t) throw new Error('Photograph: createTexture failed.')
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    this.srcParams()
    this.srcTex = t
    this.srcBitmap = bitmap
    this.transmissionReady = false
  }

  // Legacy E.sourceFromRaw (index.html:1701-1712). Returns false, leaving any
  // previous source intact, when the RAW source is invalid, oversized, or the
  // GPU rejects the upload; temporary resources are freed on every path.
  private uploadRaw(raw: RawSource, outW: number, outH: number): boolean {
    const gl = this.gl
    if (this.srcRaw === raw && this.srcTex && this.rawOutW === outW && this.rawOutH === outH) return true
    const sw = raw.w
    const sh = raw.h
    if (!Number.isInteger(sw) || !Number.isInteger(sh) || sw < 1 || sh < 1) return false
    if (!Number.isInteger(outW) || !Number.isInteger(outH) || outW < 1 || outH < 1) return false
    if (sw > this.maxTex || sh > this.maxTex || outW > this.maxTex || outH > this.maxTex) return false
    if (!(raw.data instanceof Uint16Array) || raw.data.length !== sw * sh * 3) return false
    if (!(raw.curve instanceof Float32Array) || raw.curve.length !== 256) return false
    const r0 = raw.range[0]
    const r1 = raw.range[1]
    if (!Number.isFinite(r0) || !Number.isFinite(r1) || r1 <= r0) return false

    const prevAlign = gl.getParameter(gl.UNPACK_ALIGNMENT) as number
    let rt: WebGLTexture | null = null
    let ct: WebGLTexture | null = null
    let T: Target | null = null
    try {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      rt = this.tex2d(sw, sh, gl.RGB16F, gl.RGB, gl.HALF_FLOAT, gl.LINEAR, raw.data)
      ct = this.tex2d(256, 1, gl.R16F, gl.RED, gl.FLOAT, gl.LINEAR, raw.curve)
      if (gl.getError() !== gl.NO_ERROR) return false
      T = this.target(outW, outH, 'f')
      this.use(this.progs.rawdev)
      this.bind(T)
      this.tex('uRaw', 0, rt)
      this.tex('uCurve', 1, ct)
      this.f2('uCR', r0, r1)
      this.f2('uRPx', 1 / sw, 1 / sh)
      this.f1('uTaps', Math.max(sw, sh) > Math.max(outW, outH) * 1.25 ? 1 : 0)
      this.i1('uOri', raw.orient || 1)
      this.draw()
      if (gl.getError() !== gl.NO_ERROR) return false
      gl.bindTexture(gl.TEXTURE_2D, T.tex)
      this.srcParams()
      if (gl.getError() !== gl.NO_ERROR) return false
      if (this.srcTex) gl.deleteTexture(this.srcTex)
      this.srcTex = T.tex
      this.srcRaw = raw
      this.srcBitmap = null
      this.rawOutW = outW
      this.rawOutH = outH
      this.transmissionReady = false
      return true
    } finally {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, prevAlign)
      if (rt) gl.deleteTexture(rt)
      if (ct) gl.deleteTexture(ct)
      if (T) {
        gl.deleteFramebuffer(T.fbo)
        if (T.tex !== this.srcTex) gl.deleteTexture(T.tex)
      }
    }
  }

  private prepareSource(bitmap: TexImageSource, srcW: number, srcH: number, raw?: RawSource) {
    const gl = this.gl
    let usedRaw = false
    if (raw && this.mode === 'gl16') {
      try {
        usedRaw = this.uploadRaw(raw, srcW, srcH)
      } catch {
        usedRaw = false
      }
      if (!usedRaw) {
        // Discard errors from the rejected upload before trying the bitmap.
        while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost()) { /* drain */ }
        this.assertUsable()
      }
    }
    if (!usedRaw) this.uploadSource(bitmap)
    if (!this.srcTex) throw new Error('Photograph: source upload failed.')
    return this.srcTex
  }

  readSource(bitmap: TexImageSource, srcW: number, srcH: number, w: number, h: number, raw?: RawSource) {
    this.assertUsable()
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || Math.max(w, h) > this.maxTex) {
      throw new RangeError('Invalid analysis dimensions.')
    }
    return this.readProxy(this.prepareSource(bitmap, srcW, srcH, raw), w, h)
  }

  private readProxy(src: WebGLTexture, w: number, h: number) {
    const gl = this.gl
    const pixels = new Uint8Array(w * h * 4)
    const proxy = this.target(w, h, '8')
    try {
      this.use(this.progs.copy)
      this.bind(proxy)
      this.tex('uT', 0, src)
      this.f1('uEnc', 1)
      this.draw()
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      const error = gl.getError()
      if (error !== gl.NO_ERROR) throw new Error(`WebGL error 0x${error.toString(16)} reading the source.`)
      return pixels
    } finally {
      this.freeTarget(proxy)
    }
  }

  private ensureTransmission(src: WebGLTexture, u: Uniforms): void {
    if (this.transmissionReady) return
    const gl = this.gl
    const scale = 480 / Math.max(u.srcW, u.srcH)
    const w = Math.max(16, Math.round(u.srcW * scale))
    const h = Math.max(16, Math.round(u.srcH * scale))
    const pixels = this.readProxy(src, w, h)
    gl.bindTexture(gl.TEXTURE_2D, this.transTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, transmission(pixels, w, h, u.air))
    this.transmissionReady = true
  }

  private setLut(data: Float32Array): void {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex)
    if (this.floatMode) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LUT_N, 2, gl.RGBA, gl.FLOAT, data)
    } else {
      const b = new Uint8Array(data.length)
      for (let i = 0; i < data.length; i++) b[i] = Math.max(0, Math.min(255, Math.round(data[i] * 255)))
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LUT_N, 2, gl.RGBA, gl.UNSIGNED_BYTE, b)
    }
  }

  private uploadMasks(masks: readonly (Uint8Array | undefined)[]): void {
    if (!masks.length) return
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.maskTex)
    for (let i = 0; i < masks.length; i++) {
      const m = masks[i]
      if (m == null) continue
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, MASK_RES, MASK_RES, 1, gl.RED, gl.UNSIGNED_BYTE, m)
    }
  }

  // ---- the pipeline (legacy E.render stage 0, index.html:1805-1872) ---------

  render(...args: Parameters<Pipeline['render']>): Uint8Array {
    const [w, h] = this.drawFrame(...args)
    const gl = this.gl
    const px = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    this.checkRead()
    return px
  }

  async renderAsync(...args: Parameters<Pipeline['render']>): Promise<Uint8Array> {
    const [w, h] = this.drawFrame(...args)
    const gl = this.gl
    // A buffer per call: overlapping renders never read each other's pixels.
    const pbo = gl.createBuffer()
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo)
      gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
      this.checkRead()
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      if (!sync) throw new Error('Photograph: fenceSync failed.')
      gl.flush()
      try {
        // WebGL only updates sync status between tasks, so yield each poll.
        while (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) {
          await new Promise(resolve => setTimeout(resolve, 0))
        }
      } finally {
        gl.deleteSync(sync)
      }
      this.assertUsable()
      const px = new Uint8Array(w * h * 4)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo)
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
      this.checkRead()
      return px
    } finally {
      gl.deleteBuffer(pbo)
    }
  }

  private checkRead(): void {
    const err = this.gl.getError()
    if (err !== this.gl.NO_ERROR) {
      throw new Error(`Photograph: WebGL error 0x${err.toString(16)} during render.`)
    }
  }

  // Run every pass into p.fin and leave it bound for readback; returns [w, h].
  private drawFrame(
    bitmap: TexImageSource,
    uniforms: Uniforms,
    lut: Float32Array,
    masks: readonly (Uint8Array | undefined)[],
    width: number,
    height: number,
    raw?: RawSource,
  ): [number, number] {
    this.assertUsable()
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      throw new Error(`Photograph: invalid render size ${width}x${height}.`)
    }
    const w = Math.floor(width)
    const h = Math.floor(height)
    if (w > this.maxTex || h > this.maxTex) {
      throw new Error(`Photograph: render size ${w}x${h} exceeds MAX_TEXTURE_SIZE ${this.maxTex}.`)
    }
    if (!(lut instanceof Float32Array) || lut.length !== LUT_N * 2 * 4) {
      throw new Error(`Photograph: LUT must be a Float32Array of ${LUT_N * 2 * 4} values.`)
    }
    if (masks.length > MAX_MASKS) {
      throw new Error(`Photograph: at most ${MAX_MASKS} mask layers are supported (got ${masks.length}).`)
    }
    for (let i = 0; i < masks.length; i++) {
      const m = masks[i]
      if (m != null && m.length !== MASK_RES * MASK_RES) {
        throw new Error(`Photograph: mask layer ${i} must have ${MASK_RES * MASK_RES} bytes (got ${m.length}).`)
      }
    }

    const gl = this.gl
    const u = uniforms
    const tile = u.tile ?? [0, 0, 1, 1]
    const lens = u.lens ?? [0, 0, 0, 0]
    const ns = u.ns ?? 0

    const srcTex = this.prepareSource(bitmap, u.srcW, u.srcH, raw)
    if (u.hasTrans) this.ensureTransmission(srcTex, u)
    this.setLut(lut)
    this.uploadMasks(masks)

    const p = this.pipe
    this.ensure(w, h)
    const L0 = p.L0
    const dev = p.dev
    const fin = p.fin
    if (!L0 || !dev || !fin) throw new Error('Photograph: pipeline targets unavailable.')
    const long = Math.max(w, h)

    // ---- stage 0: geometry + noise reduction + blur pyramid (1812-1822) ----
    this.use(this.progs.geom)
    this.bind(L0)
    this.tex('uSrc', 0, srcTex)
    this.m3('uH', u.H)
    this.f1('uCA', u.ca)
    this.f4('uTile', tile)
    this.f4('uLens', lens)
    this.f1('uOutAsp', u.fullW / u.fullH)
    this.i1('uNS', ns)
    if (ns > 0) {
      if (!u.SP || !u.SS) throw new Error('Photograph: uniforms.SP and uniforms.SS are required when ns > 0.')
      this.a4('uSP[0]', u.SP)
      this.a4('uSS[0]', u.SS)
    }
    this.f1('uSA', u.srcAspect)
    this.draw()

    const nrOn = u.nr[0] > 0 || u.nr[1] > 0
    let base: Target
    if (nrOn) {
      const L1 = p.L1 ?? (p.L1 = this.target(w, h, 'f'))
      this.use(this.progs.nr)
      this.bind(L1)
      this.tex('uT', 0, L0.tex)
      this.f2('uPx', 1 / w, 1 / h)
      this.f2('uNR', u.nr[0], u.nr[1])
      this.draw()
      base = L1
    } else {
      base = L0
    }
    this.use(this.progs.down)
    let prev = base
    for (const d of p.D) {
      this.bind(d)
      this.tex('uT', 0, prev.tex)
      this.f2('uPx', 1 / prev.w, 1 / prev.h)
      this.draw()
      prev = d
    }

    // ---- stage 1: sharpen helper + develop (1823-1856) ----------------------
    const lvl = (s: number) => Math.max(0, Math.min(p.D.length - 1, Math.round(Math.log2(Math.max(1, s))) - 1))
    const LG = u.longPx || long // level choice follows the whole frame, not the tile
    const f = p.D[lvl(Math.max(1.6, u.sharpRadius * 1.5 * u.scale))]
    const m = p.D[lvl(LG * 0.007)]
    const c = p.D[lvl(LG * 0.035)]
    const gs = u.sharpSig >= 0.3 && u.sharpOn
    if (gs) { // a true gaussian at the sharpening radius
      if (!p.S1 || p.S1.w !== w || p.S1.h !== h) {
        this.freeTarget(p.S1)
        this.freeTarget(p.S2)
        p.S1 = this.target(w, h, 'f')
        p.S2 = this.target(w, h, 'f')
      }
      const S1 = p.S1
      const S2 = p.S2
      if (!S1 || !S2) throw new Error('Photograph: sharpen targets unavailable.')
      this.use(this.progs.gauss)
      this.bind(S1)
      this.tex('uT', 0, base.tex)
      this.f2('uDir', 1 / w, 0)
      this.f1('uSig', u.sharpSig)
      this.f1('uFirst', 1)
      this.draw()
      this.bind(S2)
      this.tex('uT', 0, S1.tex)
      this.f2('uDir', 0, 1 / h)
      this.f1('uSig', u.sharpSig)
      this.f1('uFirst', 0)
      this.draw()
    }

    this.use(this.progs.dev)
    this.bind(dev)
    this.tex('uBase', 0, base.tex)
    this.tex('uBf', 1, f.tex)
    this.tex('uBm', 2, m.tex)
    this.tex('uBc', 3, c.tex)
    this.tex('uLut', 4, this.lutTex)
    this.tex('uMaskTex', 5, this.maskTex, gl.TEXTURE_2D_ARRAY)
    this.tex('uSharpB', 6, gs && p.S2 ? p.S2.tex : base.tex)
    this.f2('uSharpD', u.sharpDetail ?? 0.25, gs ? 1 : 0)
    this.tex('uTrans', 7, this.transTex)
    this.f1('uHasT', u.hasTrans ? 1 : 0)
    this.f2('uPxF', 1 / f.w, 1 / f.h)
    this.f2('uPxM', 1 / m.w, 1 / m.h)
    this.f2('uPxC', 1 / c.w, 1 / c.h)
    this.m3('uH', u.H)
    this.f1('uSrcAspect', u.srcAspect)
    this.f1('uHi', this.rawActive ? 64 : 1) // RAW sources stay above display white (legacy p.hdr ? 64 : 1)
    this.f4('uLight', u.light)
    this.f3('uWB', u.wb)
    this.f4('uDetail', u.detail)
    this.f1('uSharpMask', u.sharpMask)
    this.f3('uAir', u.air)
    this.f2('uSatVib', u.sat, u.vib)
    this.a3('uHsl[0]', u.hsl)
    this.f3('uGrS', u.grS)
    this.f3('uGrM', u.grM)
    this.f3('uGrH', u.grH)
    this.f2('uGrBB', u.grBlend, u.grBal)
    this.m3('uLookM', u.lookM)
    this.f1('uLookAmt', u.lookAmt)
    this.f4('uLookMono', u.lookMono)
    this.f1('uLookSat', u.lookSat)
    this.f3('uLookTS', u.lookTS)
    this.f3('uLookTH', u.lookTH)
    this.f3('uLookTM', u.lookTM || [0, 0, 0])
    this.i1('uNM', u.nm)
    this.i1('uSel', u.sel)
    this.a4('uMA[0]', u.MA)
    this.a4('uMB[0]', u.MB)
    this.a4('uMC[0]', u.MC)
    this.a4('uM1[0]', u.M1)
    this.a4('uM2[0]', u.M2)
    this.a4('uM3[0]', u.M3)
    this.a4('uM4[0]', u.M4)
    this.draw()

    p.glow = (u.halation > 0 || u.bloom > 0) && Math.min(w, h) >= 48
    if (p.glow) {
      this.ensureBloom()
      this.use(this.progs.bright)
      this.bind(p.B[0])
      this.tex('uT', 0, dev.tex)
      this.f2('uPx', 1 / w, 1 / h)
      this.draw()
      this.use(this.progs.down)
      for (let i = 1; i < p.B.length; i++) {
        this.bind(p.B[i])
        this.tex('uT', 0, p.B[i - 1].tex)
        this.f2('uPx', 1 / p.B[i - 1].w, 1 / p.B[i - 1].h)
        this.draw()
      }
      this.use(this.progs.up)
      let upPrev = p.B[p.B.length - 1]
      for (let i = p.B.length - 2; i >= 0; i--) {
        this.bind(p.Uc[i])
        this.tex('uT', 0, upPrev.tex)
        this.tex('uAdd', 1, p.B[i].tex)
        this.f2('uPx', 1 / upPrev.w, 1 / upPrev.h)
        this.f1('uMix', 0.62)
        this.draw()
        upPrev = p.Uc[i]
      }
    }

    // ---- stage 2: finish (1857-1870) ----------------------------------------
    const needG = (u.diffuse > 0 || u.glowFx > 0 || u.tilt[0] > 0 || u.motion[0] > 0) && Math.min(w, h) >= 32
    if (needG) { // blur pyramid of the developed frame: diffusion, glow, tilt-shift, motion blur
      if (!p.G.length) {
        let cw = w
        let ch = h
        for (let i = 0; i < 5; i++) {
          cw = Math.max(1, Math.ceil(cw / 2))
          ch = Math.max(1, Math.ceil(ch / 2))
          p.G.push(this.target(cw, ch, 'f'))
        }
      }
      this.use(this.progs.down)
      let gPrev: Target = dev
      for (const g of p.G) {
        this.bind(g)
        this.tex('uT', 0, gPrev.tex)
        this.f2('uPx', 1 / gPrev.w, 1 / gPrev.h)
        this.draw()
        gPrev = g
      }
    }

    this.use(this.progs.fin)
    this.bind(fin)
    this.tex('uDev', 0, dev.tex)
    const hi = p.glow ? Math.min(p.B.length - 1, Math.max(0, Math.round(Math.log2(Math.max(2, (u.longPx || long) * 0.006))) - 1)) : 0
    const bloom = p.glow ? p.Uc[Math.min(1, p.Uc.length - 2)] : dev
    const hal = p.glow ? p.B[hi] : dev
    this.tex('uBloom', 1, bloom.tex)
    this.tex('uHal', 2, hal.tex)
    const G = needG ? p.G : null
    const pg = new Float32Array(10)
    for (let i = 0; i < 5; i++) {
      const t = G ? G[i] : dev
      this.tex('uG' + i, 6 + i, t.tex)
      pg[i * 2] = 1 / t.w
      pg[i * 2 + 1] = 1 / t.h
    }
    gl.uniform2fv(this.loc('uPG[0]'), pg)
    this.f2('uPxD', 1 / w, 1 / h)
    if (p.glow) this.f2('uPxH', 1 / hal.w, 1 / hal.h)
    this.f4('uVig', u.vig)
    this.f1('uAspect', u.tile ? u.fullW / u.fullH : w / h)
    this.f4('uTile', tile)
    this.f3('uGrain', u.grain)
    this.f2('uFull', u.fullW, u.fullH)
    this.f1('uScale', u.scale)
    this.f2('uGlow', p.glow ? u.halation : 0, p.glow ? u.bloom : 0)
    this.f1('uOutSharp', u.outSharp || 0)
    this.f1('uSeed', u.seed || 0)
    this.f1('uDither', this.floatMode ? 1 : 0.5)
    this.f4('uDust', u.dust)
    this.f4('uLeak', u.leak)
    this.f2('uDiff', G ? u.diffuse : 0, G ? u.glowFx : 0)
    this.f4('uTilt', G ? u.tilt : [0, 0, 0, 0])
    this.f2('uMotion', G ? u.motion[0] : 0, u.motion[1])
    this.f1('uFxSeed', u.fxSeed)
    this.draw()
    p.mip = false

    // ---- final RGBA8 readback (legacy readFinal, 1874-1876) -----------------
    // Offscreen contract: row 0 of p.fin is the TOP image row, so the returned
    // buffer is top-first with no flip.
    this.bind(fin)
    return [w, h]
  }

  // ---- screen pass (legacy E.view, index.html:1889-1906) --------------------

  view(rect: readonly [number, number, number, number], v: ViewOptions = {}): void {
    this.assertUsable()
    const p = this.pipe
    const fin = p.fin
    const L0 = p.L0
    if (!fin || !L0) throw new Error('Photograph: render() must run before view().')
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    const bg = v.bg ?? 0
    gl.clearColor(bg, bg, bg, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)

    const prog = this.use(this.progs.view)
    const filt = (tex: WebGLTexture, q: Pipe): void => {
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, v.nearest ? gl.NEAREST : gl.LINEAR)
      if (v.minify && !q.mip) {
        gl.generateMipmap(gl.TEXTURE_2D)
        q.mip = true
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, q.mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    }
    gl.activeTexture(gl.TEXTURE0)
    filt(fin.tex, p)
    gl.uniform1i(prog.loc('uAfter'), 0)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, fin.tex)
    gl.uniform1i(prog.loc('uAfter2'), 2)
    this.tex('uBefore', 1, L0.tex)

    const cw = this.canvas.width
    const ch = this.canvas.height
    gl.viewport(
      Math.round(rect[0] * cw),
      Math.round(ch - (rect[1] + rect[3]) * ch),
      Math.round(rect[2] * cw),
      Math.round(rect[3] * ch),
    )
    this.f1('uSplit', v.split ?? 0)
    this.f1('uClip', v.clip === true ? 3 : typeof v.clip === 'number' ? v.clip : 0)
    this.f1('uOverlay', v.overlay ?? 0)
    this.f1('uProof', v.proof ? 1 : 0)
    this.f1('uDim', v.dim ?? 1)
    this.f1('uMixB', 0)
    this.f4('uWipe', v.wipe ?? [0, 0, 0, 0])
    this.f1('uAsp', p.w / p.h)
    this.f2('uDevIn', v.devIn ?? 1, 3.1)
    this.f1('uShim', v.shim ?? -9)
    this.f3('uOvCol', v.ovCol ?? [0.93, 0.16, 0.13])
    this.f1('uOvMode', v.ovMode ?? 0)
    this.f1('uOvT', v.ovT ?? 0)
    this.draw()
  }

  // ---- lifecycle -------------------------------------------------------------

  private assertUsable(): void {
    if (this.disposed) throw new Error('Photograph: pipeline is disposed.')
    if (this.gl.isContextLost()) throw new Error('Photograph: WebGL context is lost.')
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const gl = this.gl
    this.freePipe()
    if (this.srcTex) {
      gl.deleteTexture(this.srcTex)
      this.srcTex = null
      this.srcBitmap = null
      this.srcRaw = null
    }
    gl.deleteTexture(this.lutTex)
    gl.deleteTexture(this.maskTex)
    gl.deleteTexture(this.transTex)
    for (const key of Object.keys(this.progs) as (keyof Programs)[]) gl.deleteProgram(this.progs[key].p)
    gl.deleteVertexArray(this.vao)
    gl.deleteBuffer(this.vbo)
    this.cur = null
  }
}

/**
 * Create a WebGL2 develop pipeline bound to `canvas`.
 * Throws if WebGL2 is unavailable, if any shader fails to compile/link, or if
 * a render target cannot be completed — never falls back silently.
 * Pass force='8bit' to skip the RGBA16F probe and run the ENC8 (gl8) path.
 */
export function createPipeline(canvas: HTMLCanvasElement, force?: '8bit'): Pipeline {
  return new GlPipeline(canvas, force)
}
