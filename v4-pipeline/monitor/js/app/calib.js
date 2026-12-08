'use strict';
// Landmark calibration: maps our millimetre geometry (geometry.js, x anterior→posterior,
// y caudal→cranial) onto plate pixels, and back.
//
// calibration/<plate>.json holds two kinds of clicks:
//   anchors   — points whose mm position is known in the model (endplate corners of L3–L5,
//               the basivertebral foramen, spinous-process tips). A smoothed thin-plate spline
//               is fitted through them in both directions (mm→px and px→mm).
//   measures  — things the model does NOT know and must be read off the picture: the CSF space
//               walls at several heights (gives the canal profile and the herniation), the
//               erector spinae outline and its fibre direction, a few label points.
//               These are mapped px→mm through the anchor fit and become plate-specific
//               geometry in mm. So the canal width the HUD prints is measured on the plate.
(function () {
  const U = window.U;
  const V4 = (window.V4 = window.V4 || {});

  // ---------- thin-plate spline ----------
  const tpsU = (r2) => (r2 > 1e-12 ? r2 * Math.log(r2) : 0);
  function solve(A, b) { // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
    return x;
  }
  V4.TPS = class {
    constructor(src, dst, lambda = 0.02) {
      const n = src.length;
      const mx = src.reduce((s, p) => s + p[0], 0) / n, my = src.reduce((s, p) => s + p[1], 0) / n;
      const sd = Math.sqrt(src.reduce((s, p) => s + (p[0] - mx) ** 2 + (p[1] - my) ** 2, 0) / n) || 1;
      this.m = [mx, my, sd];
      const S = src.map((p) => [(p[0] - mx) / sd, (p[1] - my) / sd]);
      this.c = S;
      const N = n + 3, A = [];
      for (let i = 0; i < N; i++) A.push(new Array(N).fill(0));
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) A[i][j] = tpsU((S[i][0] - S[j][0]) ** 2 + (S[i][1] - S[j][1]) ** 2) + (i === j ? lambda : 0);
        A[i][n] = A[n][i] = 1; A[i][n + 1] = A[n + 1][i] = S[i][0]; A[i][n + 2] = A[n + 2][i] = S[i][1];
      }
      this.wx = solve(A, [...dst.map((p) => p[0]), 0, 0, 0]);
      this.wy = solve(A, [...dst.map((p) => p[1]), 0, 0, 0]);
      this.n = n;
    }
    map(x, y, out = [0, 0]) {
      const [mx, my, sd] = this.m, X = (x - mx) / sd, Y = (y - my) / sd, n = this.n, c = this.c, wx = this.wx, wy = this.wy;
      let ox = wx[n] + wx[n + 1] * X + wx[n + 2] * Y, oy = wy[n] + wy[n + 1] * X + wy[n + 2] * Y;
      for (let i = 0; i < n; i++) { const u = tpsU((X - c[i][0]) ** 2 + (Y - c[i][1]) ** 2); ox += wx[i] * u; oy += wy[i] * u; }
      out[0] = ox; out[1] = oy; return out;
    }
  };

  // ---------- model anchor positions (mm) ----------
  V4.anchorMM = () => {
    const A = {}, by = {};
    for (const b of SP.bodies) by[b.name] = b;
    for (const n of ['L3', 'L4', 'L5']) {
      const b = by[n];
      A[`${n}.as`] = [0, b.y1]; A[`${n}.ps`] = [SP.W, b.y1];
      A[`${n}.ai`] = [0, b.y0]; A[`${n}.pi`] = [SP.W, b.y0];
      A[`${n}.bvf`] = [SP.W, b.ym];
      A[`${n}.sp`] = [92.3, SP.archYc(b)];
    }
    return A;
  };
  V4.ANCHOR_HELP = {
    as: 'anterior-superior corner of the body (front top)', ps: 'posterior-superior corner (back top)',
    ai: 'anterior-inferior corner (front bottom)', pi: 'posterior-inferior corner (back bottom)',
    bvf: 'basivertebral foramen: notch in the middle of the posterior wall', sp: 'tip of the spinous process',
  };

  // "Calibrate mm from a known size": the L4 body is taken as 27 mm tall. That sets px per mm,
  // and from it the plate's own body heights, disc heights and body depth replace the v1 defaults
  // (26 / 8.5–9 / 34 mm) before any model is built. So a millimetre in the disc model is the
  // same millimetre as the scale bar.
  V4.L4_MM = 27;
  V4.levelFromPlate = (A) => {
    const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const h = (n) => (d(A[`${n}.as`], A[`${n}.ai`]) + d(A[`${n}.ps`], A[`${n}.pi`])) / 2;
    const gap = (u, l) => (d(A[`${u}.ai`], A[`${l}.as`]) + d(A[`${u}.pi`], A[`${l}.ps`])) / 2;
    const k = h('L4') / V4.L4_MM;                       // px per mm
    const depth = ['L3', 'L4', 'L5'].map((n) => (d(A[`${n}.as`], A[`${n}.ps`]) + d(A[`${n}.ai`], A[`${n}.pi`])) / 2);
    const by = {}; for (const b of SP.bodies) by[b.name] = b;
    const H = { L3: h('L3') / k, L4: V4.L4_MM, L5: h('L5') / k }, G = { 'L3–L4': gap('L3', 'L4') / k, 'L4–L5': gap('L4', 'L5') / k };
    // stack around the L4 centre (y = 56 mm stays where v1 had it)
    by.L4.y0 = 56 - H.L4 / 2; by.L4.y1 = 56 + H.L4 / 2;
    by.L3.y0 = by.L4.y1 + G['L3–L4']; by.L3.y1 = by.L3.y0 + H.L3;
    by.L5.y1 = by.L4.y0 - G['L4–L5']; by.L5.y0 = by.L5.y1 - H.L5;
    const g0 = by.L3.y0 - by.L4.y1; // keep L2 and S1 ghosts at a plausible spacing
    by.L2.y0 = by.L3.y1 + g0; by.L2.y1 = by.L2.y0 + H.L3;
    by.S1.y1 = by.L5.y0 - G['L4–L5']; by.S1.y0 = by.S1.y1 - H.L5;
    SP.W = depth.reduce((s, v) => s + v, 0) / depth.length / k;
    SP.CEP_X = [2.8, SP.W - 2.8];
    for (const b of SP.bodies) { b.h = b.y1 - b.y0; b.ym = (b.y0 + b.y1) / 2; }
    for (const q of SP.discs) { q.y0 = q.L.y1; q.y1 = q.U.y0; q.h = q.y1 - q.y0; q.ym = (q.y0 + q.y1) / 2; }
    return { pxPerMM: k, bodiesMM: H, discsMM: G, depthMM: SP.W };
  };

  V4.Calibration = class {
    constructor(json) {
      this.json = json;
      const A = json.anchors, need = ['L3', 'L4', 'L5'].every((n) => ['as', 'ps', 'ai', 'pi'].every((c) => A[`${n}.${c}`]));
      this.levels = json.level !== false && need ? V4.levelFromPlate(A) : null;
      this.plateW = json.plate.width; this.plateH = json.plate.height;
      const mm = V4.anchorMM(), src = [], dst = [];
      for (const [k, px] of Object.entries(json.anchors)) if (mm[k] && px) { src.push(mm[k]); dst.push(px); }
      if (src.length < 4) throw new Error('calibration needs at least 4 anchors');
      this.nAnchors = src.length;
      this.fwd = new V4.TPS(src, dst, json.lambda ?? 0.02);
      this.inv = new V4.TPS(dst, src, json.lambda ?? 0.02);
      // fit residual (px) at anchors, and round-trip error (mm)
      let r = 0, rt = 0;
      src.forEach((s, i) => { const p = this.fwd.map(s[0], s[1]); r += Math.hypot(p[0] - dst[i][0], p[1] - dst[i][1]) ** 2; const q = this.inv.map(p[0], p[1]); rt = Math.max(rt, Math.hypot(q[0] - s[0], q[1] - s[1])); });
      this.residPx = Math.sqrt(r / src.length); this.roundTripMM = rt;
      this.pxPerMM = this.scaleAt(17, 56);
      this.buildCanal();
      this.buildMeasures();
    }
    toPx(x, y, out) { return this.fwd.map(x, y, out); }
    toMM(px, py, out) { return this.inv.map(px, py, out); }
    scaleAt(x, y) { // local px per mm (sqrt of Jacobian determinant)
      const e = 0.5, a = this.toPx(x - e, y), b = this.toPx(x + e, y), c = this.toPx(x, y - e), d = this.toPx(x, y + e);
      const jx = [(b[0] - a[0]) / (2 * e), (b[1] - a[1]) / (2 * e)], jy = [(d[0] - c[0]) / (2 * e), (d[1] - c[1]) / (2 * e)];
      return Math.sqrt(Math.abs(jx[0] * jy[1] - jx[1] * jy[0]));
    }
    buildCanal() {
      // each pair: [anterior wall px, posterior wall px] of the CSF space, i.e. inside the dura
      const knots = this.json.measures.canal.map(([a, p]) => {
        const A = this.toMM(a[0], a[1]), P = this.toMM(p[0], p[1]);
        return { y: (A[1] + P[1]) / 2, a: A[0], p: P[0] };
      }).sort((u, v) => v.y - u.y);
      const ys = knots.map((k) => k.y);
      const interp = (key, y) => { // Catmull–Rom through the knots, flat beyond the ends
        if (y >= ys[0]) return knots[0][key];
        const n = knots.length;
        if (y <= ys[n - 1]) return knots[n - 1][key];
        let i = 0; while (i < n - 2 && y < ys[i + 1]) i++;
        const t = (ys[i] - y) / (ys[i] - ys[i + 1]);
        const P = (j) => knots[U.clamp(j, 0, n - 1)][key];
        const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
        // centripetal-free uniform CR, but clamp to the neighbouring range to avoid overshoot
        const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
        return U.clamp(v, Math.min(p1, p2) - 0.4, Math.max(p1, p2) + 0.4);
      };
      const canal = {
        knots, a: (y) => interp('a', y), p: (y) => interp('p', y),
        yTop: Math.max(...ys), yBot: Math.min(...ys),
      };
      canal.d = (y) => canal.p(y) - canal.a(y);
      canal.x = (xi, y) => { const a = canal.a(y); return a + ((xi + 1) / 2) * (canal.p(y) - a); };
      // narrowest point and the reference width (at the L3–L4 disc, where v1 calibrates 12 mm/s)
      let dMin = 1e9, yMin = 0;
      for (let y = canal.yBot; y <= canal.yTop; y += 0.1) { const d = canal.d(y); if (d < dMin) { dMin = d; yMin = y; } }
      canal.dMin = dMin; canal.yMin = yMin;
      canal.yRef = SP.discs[1].ym; canal.dRef = canal.d(canal.yRef);
      canal.narrowing = 1 - dMin / canal.dRef;
      this.canal = canal;
      // anterior internal venous plexus: the epidural gap between the posterior body wall and the
      // measured dura (on some plates almost nothing), used by the marrow parcels after the foramen
      const aL4 = canal.a(SP.bodies[2].ym);
      SP.plexus = [SP.W + 0.1, Math.max(SP.W + 0.8, aL4 - 0.1)];
    }
    buildMeasures() {
      const m = this.json.measures;
      const mmPts = (arr) => arr.map((p) => this.toMM(p[0], p[1]));
      this.muscle = m.muscle ? { poly: mmPts(m.muscle.poly), fibre: mmPts(m.muscle.fibre) } : null;
      this.points = {};
      for (const [k, p] of Object.entries(m.points || {})) this.points[k] = this.toMM(p[0], p[1]);
    }
  };
})();
