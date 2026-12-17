import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { build } from 'vite'

const legacyUrl = 'http://legacy.test/'

// Expose the legacy closure without running boot(): no UI, library, sample or network jobs.
const exposeLegacy = `window.legacy = {
  newP, LOOKS, S, GL, cpuRender, decodeRaw,
  enhance(img) {
    S.cur = img;
    P = newP();
    return fixRecipe(img).p;
  },
  frameLayout, composeFrame, paintText, dateString, renderTiled, exportDims, exportOutDims, composePair, coverInto,
  newMask, skyMask, subjectMask, skinMask, refineRaster, growRegion, upsampleMask, applyEdge,
  objectRaster(img, geo, u, v) {
    const [x, y] = m3ap(geoMatrix(img, geo), u, v);
    const r = growRegion(img, [[clamp(x, 0, 1), clamp(y, 0, 1)]], [], null);
    if (r.cover < 0.004 || r.cover > 0.92) return null;
    return refineRaster(img, upsampleMask(r.q, r.w, r.h));
  },
  get mode() { return E.mode; },
  get float() { return E.float; },
  get maxTex() { return E.maxTex; },
  makeRawPhoto(raw, w, h, origW = w) {
    const img = makeImage({ name: 'RAW parity', w, h, origW });
    img.src = E.sourceFromRaw(raw.data, raw.w, raw.h, raw.curve, raw.range, w, h, raw.orient);
    if (!img.src || !img.src.hdr) throw new Error('Legacy engine did not upload a float RAW');
    setProxy(img);
    return { img, stats: { p50: img.stats.p50, air: Array.from(img.stats.air) } };
  },
  makePhoto(canvas, w, h, statsOverride) {
    const img = makeImage({ name: 'Parity', kind: 'user', w, h, bitmap: canvas });
    img.src = E.sourceFrom(canvas, w, h);
    setProxy(img);
    if (statsOverride) img.stats = Object.assign({}, img.stats, statsOverride);
    return { img, stats: { p50: img.stats.p50, air: Array.from(img.stats.air) } };
  },
  makePipe() { return E.pipe(); },
  view(pipe, options) {
    glc.width = pipe.w;
    glc.height = pipe.h;
    E.view(pipe, [0, 0, 1, 1], options);
    return glc;
  },
  freePipe(pipe) { if (pipe) E.freePipe(pipe); },
  freePhoto(photo) { if (photo && photo.img && photo.img.src) E.freeTex(photo.img.src.tex); },
  renderGL(pipe, img, p, w, h, o) {
    S.cur = img;
    uploaded = [];
    syncMasks(img, p);
    renderWith(pipe, img, p, w, h, 0, { scale: 1, ...o });
    const px = E.readFinal(pipe);
    const error = E.gl.getError();
    if (error) throw new Error('Legacy WebGL error ' + error);
    return px;
  },
};`

function legacyReferenceHtml() {
  const html = readFileSync('index.html', 'utf8')
  if (html.match(/^boot\(\);$/gm)?.length !== 1) throw new Error('Expected one top-level boot() call in index.html')
  return html.replace(/^<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/.*$/m, '')
    .replace(/^boot\(\);$/m, exposeLegacy)
}

export async function openLegacy(page: Page, force?: '2d' | '8bit', withDecoder = false) {
  const root = withDecoder ? 'http://127.0.0.1:1421/' : legacyUrl
  const blocked: string[] = []
  await page.route('**/*', route => {
    const url = route.request().url()
    if (url === root) return route.fulfill({ contentType: 'text/html', body: legacyReferenceHtml() })
    if (withDecoder && url.startsWith(root + 'lib/flashraw/')) return route.continue()
    blocked.push(url)
    return route.abort()
  })
  await page.addInitScript(value => {
    if (value) localStorage.setItem('lumens.force', JSON.stringify(value))
    else localStorage.removeItem('lumens.force')
  }, force ?? null)
  await page.goto(root)
  return { blocked }
}

export async function bundleIIFE(entry: string, name: string) {
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: {
      write: false, target: 'safari16.4', minify: false,
      lib: { entry, name, formats: ['iife'] },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!('output' in bundle)) throw new Error('Expected a parity test bundle')
  return bundle.output[0].code
}
