// Rasterises the v1 midsagittal geometry (window.SP, millimetres) into signed-distance fields
// that every cut-face shader samples. One RGBA half-float texture over the whole section:
//   R  signed distance to bone (vertebral bodies + posterior arches), + inside
//   G  signed distance to intervertebral disc, + inside
//   B  nucleus pulposus weight 0..1 (SP.nucleusW, the same field the disc solver uses)
//   A  signed distance to vertebral bodies only (marrow that the Darcy solver covers)
import * as THREE from 'three';

export const MAP = { x0: -45, y0: -45, x1: 165, y1: 150, dx: 0.35 };

// Felzenszwalb & Huttenlocher exact Euclidean distance transform (squared, 1-D pass)
function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
// distance (in cells) from every cell to the nearest cell where mask == 1
function edt(mask, w, h) {
  const INF = 1e20, g = new Float64Array(w * h), n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let i = 0; i < w * h; i++) g[i] = mask[i] ? 0 : INF;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(d[x]);
  }
  return g;
}
function signed(mask, w, h, dx) {
  const inv = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) inv[i] = mask[i] ? 0 : 1;
  const dOut = edt(mask, w, h), dIn = edt(inv, w, h), s = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) s[i] = (mask[i] ? dIn[i] - 0.5 : -(dOut[i] - 0.5)) * dx;
  return s;
}
export function pointInPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// Chaikin-smoothed arch outline so the spinous processes have organic corners
export function archOutline(b) {
  let pts = SP.archPts(b);
  for (let it = 0; it < 3; it++) {
    const o = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      o.push([0.75 * a[0] + 0.25 * c[0], 0.75 * a[1] + 0.25 * c[1]], [0.25 * a[0] + 0.75 * c[0], 0.25 * a[1] + 0.75 * c[1]]);
    }
    pts = o;
  }
  return pts;
}

export function buildTissueMap() {
  const { x0, y0, x1, y1, dx } = MAP;
  const w = Math.round((x1 - x0) / dx), h = Math.round((y1 - y0) / dx), n = w * h;
  const bone = new Uint8Array(n), body = new Uint8Array(n), disc = new Uint8Array(n), nuc = new Float32Array(n);
  const arches = SP.bodies.filter((b) => !b.ghost).map((b) => ({ pts: archOutline(b), c: SP.archYc(b) }));
  for (let j = 0; j < h; j++) {
    const y = y0 + (j + 0.5) * dx;
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + 0.5) * dx, k = j * w + i;
      let inB = false;
      for (const b of SP.bodies) if (SP.inBody(b, x, y)) { inB = true; break; }
      body[k] = inB ? 1 : 0;
      let inA = false;
      if (!inB && x > 55) for (const a of arches) if (Math.abs(y - a.c) < 18 && pointInPoly(a.pts, x, y)) { inA = true; break; }
      bone[k] = inB || inA ? 1 : 0;
      for (const d of SP.discs) if (SP.inDisc(d, x, y)) { disc[k] = 1; nuc[k] = SP.nucleusW(d, x, y); break; }
    }
  }
  const sb = signed(bone, w, h, dx), sd = signed(disc, w, h, dx), sv = signed(body, w, h, dx);
  const data = new Uint16Array(n * 4), toH = THREE.DataUtils.toHalfFloat;
  for (let k = 0; k < n; k++) {
    data[k * 4] = toH(sb[k]); data[k * 4 + 1] = toH(sd[k]); data[k * 4 + 2] = toH(nuc[k]); data[k * 4 + 3] = toH(sv[k]);
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, rect: new THREE.Vector4(x0, y0, w * dx, h * dx), arches };
}

// Marrow oxygen saturation from the Darcy blood-age solution (bone.js), composited for all bodies.
// R = SO2 normalised (0.5..0.97 -> 0..1), G = blood age normalised (0..60 s), B = in-marrow flag.
export const SO2R = { x0: -3, y0: -30, x1: 37, y1: 142, dx: 0.5 };
export function buildSO2Texture(bones) {
  const { x0, y0, x1, y1, dx } = SO2R;
  const w = Math.round((x1 - x0) / dx), h = Math.round((y1 - y0) / dx);
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) * dx, y = y0 + (j + 0.5) * dx, o = (j * w + i) * 4;
    let s = 0.86, a = 12, inM = 0;
    for (const b of bones) {
      if (y < b.b.y0 - 1 || y > b.b.y1 + 1) continue;
      // nearest valid marrow cell (the solver mask stops ~0.6 mm inside the cortex)
      let best = -1, bd = 1e9;
      for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
        const k = b.cell(x + di * 0.5, y + dj * 0.5);
        if (k >= 0 && b.mask[k] && di * di + dj * dj < bd) { bd = di * di + dj * dj; best = k; }
      }
      if (best >= 0) { s = b.so2(b.age[best]); a = b.age[best]; inM = 1; }
    }
    data[o] = Math.round(255 * Math.min(1, Math.max(0, (s - 0.5) / 0.47)));
    data[o + 1] = Math.round(255 * Math.min(1, a / 60));
    data[o + 2] = inM * 255; data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return { tex, rect: new THREE.Vector4(x0, y0, w * dx, h * dx) };
}

// Disc nutrient fields (disc.js), re-composited every few frames.
// R = glucose / 5 mM, G = pO2 / 6 kPa, B = (pH - 6.4) / 0.9, A = 255 inside a disc.
export const NUTR = { x0: -3, y0: -4, x1: 38, y1: 114, dx: 0.3 };
export class NutrientTexture {
  constructor(discs) {
    const { x0, y0, x1, y1, dx } = NUTR;
    this.discs = discs; this.w = Math.round((x1 - x0) / dx); this.h = Math.round((y1 - y0) / dx);
    this.data = new Uint8Array(this.w * this.h * 4);
    this.tex = new THREE.DataTexture(this.data, this.w, this.h, THREE.RGBAFormat);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.rect = new THREE.Vector4(x0, y0, this.w * dx, this.h * dx);
    this.update();
  }
  update() {
    const { x0, y0, dx } = NUTR, { w, data } = this;
    for (const d of this.discs) {
      const oi = Math.round((d.x0 - x0) / dx), oj = Math.round((d.y0 - y0) / dx);
      for (let j = 0; j < d.ny; j++) for (let i = 0; i < d.nx; i++) {
        const k = j * d.nx + i, ti = oi + i, tj = oj + j;
        if (ti < 0 || tj < 0 || ti >= w || tj >= this.h) continue;
        const o = (tj * w + ti) * 4;
        if (d.type[k] !== 1) { if (d.type[k] !== 4) data[o + 3] = 0; continue; }
        const pH = Math.min(7.4, Math.max(6, 7.25 - 0.1 * d.l[k]));
        data[o] = Math.min(255, (d.g[k] / 5) * 255);
        data[o + 1] = Math.min(255, (d.o[k] / 6) * 255);
        data[o + 2] = Math.min(255, Math.max(0, ((pH - 6.4) / 0.9) * 255));
        data[o + 3] = 255;
      }
    }
    this.tex.needsUpdate = true;
  }
}
