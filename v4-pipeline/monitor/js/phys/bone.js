'use strict';
// Marrow perfusion of each vertebral body as Darcy flow in a porous medium.
//   ∇·v = q (arterial inflow),  v = −K∇p,  sink p = 0 at the basivertebral foramen.
// Arteries enter through the anterior cortex (equatorial + metaphyseal branches) and the
// posterior wall near the endplates; all venous blood converges on the basivertebral vein,
// which exits posteriorly into the anterior internal vertebral venous plexus (Batson).
// The pressure Poisson problem is solved with SOR; face fluxes are then exactly conservative,
// so a steady "blood age" field (v·∇a = 1 − q·a) is solved on the same faces. Haemoglobin
// saturation falls linearly with age (uniform O2 uptake by marrow), from SaO2 97 % to a
// flux-weighted venous outlet of 72 %. Mean transit time is set to 20 s, i.e. 30 mL/min/100 mL
// at a 10 % vascular volume fraction. Velocity is modulated beat-by-beat by arterial pressure.
(function () {
  const U = window.U;
  const SO2_A = 0.97, SO2_V = 0.72;
  SP.so2Map = U.makeMap([[0, '#3d0f2e'], [0.35, '#6e1436'], [0.62, '#a81f3a'], [0.85, '#de3236'], [1, '#ff6a4f']]);
  SP.so2T = (s) => (s - 0.5) / (SO2_A - 0.5);
  SP.so2Palette = Array.from({ length: 48 }, (_, i) => U.mapCSS(SP.so2Map, i / 47));
  // brighter version for the moving parcels so they read against the field they sample
  SP.so2Bright = Array.from({ length: 48 }, (_, i) => {
    const [r, g, b] = U.mapRGB(SP.so2Map, i / 47), m = 0.18 + 0.25 * (i / 47);
    return `rgb(${Math.round(r + (255 - r) * m)},${Math.round(g + (235 - g) * m)},${Math.round(b + (235 - b) * m)})`;
  });

  SP.Bone = class {
    constructor(b, MTT = 20) {
      this.b = b; this.MTT = MTT;
      const dx = (this.dx = 0.5);
      this.x0 = -1; this.y0 = b.y0 - 1.5;
      const nx = (this.nx = Math.ceil((SP.W + 2) / dx)), ny = (this.ny = Math.ceil((b.h + 3) / dx)), n = nx * ny;
      const mask = (this.mask = new Uint8Array(n)), sink = (this.sink = new Uint8Array(n)), q = (this.q = new Float64Array(n));
      const cort = 0.6;
      let count = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const x = this.x0 + (i + 0.5) * dx, y = this.y0 + (j + 0.5) * dx, k = j * nx + i;
        const inner = SP.inBody(b, x - cort, y) && SP.inBody(b, x + cort, y) && SP.inBody(b, x, y - cort) && SP.inBody(b, x, y + cort);
        const fo = SP.inBody(b, x, y) && Math.abs(y - b.ym) < SP.foramenH && x > SP.W - 3;
        if (inner || fo) { mask[k] = 1; count++; }
        if (fo && x > SP.bodyPost(b, y) - 1.3) sink[k] = 1;
      }
      const g = (v, c, s) => Math.exp(-(((v - c) / s) ** 2));
      let qs = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i; if (!mask[k] || sink[k]) continue;
        const x = this.x0 + (i + 0.5) * dx, y = this.y0 + (j + 0.5) * dx;
        const da = x - SP.bodyAnt(b, y), dp = SP.bodyPost(b, y) - x;
        const wa = Math.exp(-da / 1.1) * (0.35 + 1.6 * g(y, b.ym, 3) + 1.0 * g(y, b.y0 + 5, 2.5) + 1.0 * g(y, b.y1 - 5, 2.5));
        const wp = Math.exp(-dp / 1.1) * (0.7 * g(y, b.y0 + 6, 2.5) + 0.7 * g(y, b.y1 - 6, 2.5));
        q[k] = wa + wp; qs += q[k];
      }
      this.area = count * dx * dx;
      const Q2 = this.area / MTT; // mm²/s per mm depth
      const sc = Q2 / (qs * dx * dx);
      for (let k = 0; k < n; k++) q[k] *= sc;
      this.Q2 = Q2;
      this.solve();
      this.initParticles(200);
    }
    solve() {
      const { nx, ny, mask, sink, q, dx } = this, n = nx * ny;
      const p = (this.p = new Float64Array(n));
      const idx = [];
      for (let k = 0; k < n; k++) if (mask[k] && !sink[k]) idx.push(k);
      const off = [1, -1, nx, -nx];
      // @code bone
      for (let it = 0; it < 3000; it++) {
        for (let m = 0; m < idx.length; m++) {
          const k = idx[m]; let s = 0, c = 0;
          for (let d = 0; d < 4; d++) { const nb = k + off[d]; if (mask[nb]) { s += p[nb]; c++; } }
          if (c) p[k] += 1.9 * ((s + q[k] * dx * dx) / c - p[k]);
      // @end
        }
      }
      // velocities at cell centres (interstitial; vascular fraction cancels, see header)
      const vx = (this.vx = new Float32Array(n)), vy = (this.vy = new Float32Array(n));
      let vmax = 0;
      for (let k = 0; k < n; k++) {
        if (!mask[k]) continue;
        const pk = p[k];
        const vE = mask[k + 1] ? (pk - p[k + 1]) / dx : 0, vW = mask[k - 1] ? (p[k - 1] - pk) / dx : 0;
        const vN = mask[k + nx] ? (pk - p[k + nx]) / dx : 0, vS = mask[k - nx] ? (p[k - nx] - pk) / dx : 0;
        vx[k] = 0.5 * (vE + vW); vy[k] = 0.5 * (vN + vS);
        vmax = Math.max(vmax, Math.hypot(vx[k], vy[k]));
      }
      this.vmax = vmax;
      // v4: speed in the basivertebral channel from continuity
      // all inflow leaves through the foramen opening (height 2·foramenH): v = Q / opening
      this.vVein = this.Q2 / (2 * SP.foramenH);
      // steady age field via upwind finite volumes, Gauss–Seidel with alternating sweeps
      const age = (this.age = new Float64Array(n));
      const all = []; for (let k = 0; k < n; k++) if (mask[k]) all.push(k);
      const V = dx * dx;
      for (let sw = 0; sw < 400; sw++) {
        const fwd = sw % 2 === 0;
        for (let m0 = 0; m0 < all.length; m0++) {
          const k = all[fwd ? m0 : all.length - 1 - m0];
          let inF = 0, inA = 0, outF = 0;
          for (let d = 0; d < 4; d++) {
            const nb = k + off[d]; if (!mask[nb]) continue;
            const F = p[k] - p[nb];
            if (F > 0) outF += F; else { inF -= F; inA -= F * age[nb]; }
          }
          if (sink[k]) outF = inF + q[k] * V;
          age[k] = outF > 1e-9 ? Math.min(240, (V + inA) / outF) : 240;
        }
      }
      let fa = 0, ff = 0, lost = 0;
      for (const k of all) if (sink[k]) {
        let inF = 0; for (let d = 0; d < 4; d++) { const nb = k + off[d]; if (mask[nb]) { const F = p[k] - p[nb]; if (F < 0) inF -= F; } }
        fa += inF * age[k]; ff += inF;
      }
      for (const k of all) if (!sink[k]) lost += q[k] * V;
      this.outletAge = fa / ff;           // should equal MTT (mass + age conservation check)
      this.outFlux = ff; this.inFlux = lost;
      this.kO2 = (SO2_A - SO2_V) / this.outletAge;
      this.buildImage();
    }
    so2(age) { return U.clamp(SO2_A - this.kO2 * age, 0.5, SO2_A); }
    buildImage() {
      const { nx, ny, mask } = this;
      const cv = (this.cv = document.createElement('canvas'));
      cv.width = nx; cv.height = ny;
      const ctx = cv.getContext('2d'), img = ctx.createImageData(nx, ny), d = img.data;
      const col = new Int16Array(nx * ny * 3).fill(-1);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i; if (!mask[k]) continue;
        const [r, g, b] = U.mapRGB(SP.so2Map, SP.so2T(this.so2(this.age[k])));
        col[k * 3] = r; col[k * 3 + 1] = g; col[k * 3 + 2] = b;
      }
      for (let pass = 0; pass < 3; pass++) { // dilate so smoothing does not pull in black at the edges
        const src = col.slice();
        for (let k = 0; k < nx * ny; k++) {
          if (src[k * 3] >= 0) continue;
          for (const nb of [k + 1, k - 1, k + nx, k - nx]) if (nb >= 0 && nb < nx * ny && src[nb * 3] >= 0) { col[k * 3] = src[nb * 3]; col[k * 3 + 1] = src[nb * 3 + 1]; col[k * 3 + 2] = src[nb * 3 + 2]; break; }
        }
      }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, o = ((ny - 1 - j) * nx + i) * 4;
        if (col[k * 3] < 0) { d[o + 3] = 0; continue; }
        d[o] = col[k * 3]; d[o + 1] = col[k * 3 + 1]; d[o + 2] = col[k * 3 + 2]; d[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
    cell(x, y) {
      const i = Math.floor((x - this.x0) / this.dx), j = Math.floor((y - this.y0) / this.dx);
      if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return -1;
      return j * this.nx + i;
    }
    sampleV(x, y, out) {
      const fx = (x - this.x0) / this.dx - 0.5, fy = (y - this.y0) / this.dx - 0.5;
      const i = Math.floor(fx), j = Math.floor(fy);
      if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.ny - 1) { out[0] = out[1] = 0; return out; }
      const tx = fx - i, ty = fy - j, k = j * this.nx + i, nx = this.nx, vx = this.vx, vy = this.vy;
      out[0] = (vx[k] * (1 - tx) + vx[k + 1] * tx) * (1 - ty) + (vx[k + nx] * (1 - tx) + vx[k + nx + 1] * tx) * ty;
      out[1] = (vy[k] * (1 - tx) + vy[k + 1] * tx) * (1 - ty) + (vy[k + nx] * (1 - tx) + vy[k + nx + 1] * tx) * ty;
      return out;
    }
    initParticles(N) {
      const n = this.nx * this.ny;
      this.cdf = new Float64Array(n); let s = 0;
      for (let k = 0; k < n; k++) { s += this.mask[k] && !this.sink[k] ? this.q[k] : 0; this.cdf[k] = s; }
      this.parts = [];
      for (let i = 0; i < N; i++) { const p = {}; this.spawn(p); p.age = Math.random() * 30; this.parts.push(p); }
      for (let i = 0; i < 500; i++) this.step(0.12, 1); // pre-fill streamlines
    }
    spawn(p) {
      const r = Math.random() * this.cdf[this.cdf.length - 1];
      let lo = 0, hi = this.cdf.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.cdf[m] < r) lo = m + 1; else hi = m; }
      const i = lo % this.nx, j = Math.floor(lo / this.nx);
      p.x = this.x0 + (i + Math.random()) * this.dx; p.y = this.y0 + (j + Math.random()) * this.dx;
      p.age = 0; p.mode = 0; p.a = 1;
      return p;
    }
    step(dt, f) {
      const v1 = [0, 0], v2 = [0, 0], b = this.b;
      for (const p of this.parts) {
        if (p.mode === 0) {
          // @code bone2
          this.sampleV(p.x, p.y, v1);
          const xm = p.x + 0.5 * dt * f * v1[0], ym = p.y + 0.5 * dt * f * v1[1];
          this.sampleV(xm, ym, v2);
          const nx = p.x + dt * f * v2[0], ny = p.y + dt * f * v2[1];
          // @end
          const k = this.cell(nx, ny);
          if (k >= 0 && this.mask[k]) { p.x = nx; p.y = ny; p.stuck = 0; }
          else p.stuck = (p.stuck || 0) + 1; // pinned against the cortex: no-flux wall
          p.age += dt * f;
          if (k >= 0 && this.sink[k]) p.mode = 1;
          else if (p.age > 150 || p.stuck > 12) this.spawn(p);
        } else if (p.mode === 1) { // through the foramen, along the basivertebral vein
          p.x += this.vVein * dt * f; // v4: was a fixed 9 mm/s in v1
          p.y = U.clamp(p.y, b.ym - 1.25, b.ym + 1.25);
          p.age += dt;
          if (p.x >= SP.plexus[0] + 0.6) { p.mode = 2; p.dir = Math.random() < 0.5 ? -1 : 1; p.tr = 0; p.len = 4 + Math.random() * 10; p.x = U.lerp(SP.plexus[0] + 0.35, SP.plexus[1] - 0.35, Math.random()); }
        } else { // into Batson's plexus, then out of the midline plane via the intervertebral veins
          const dy = 4.5 * dt; p.y += p.dir * dy; p.tr += dy; p.age += dt;
          p.a = U.clamp((p.len - p.tr) / 2.5, 0, 1);
          if (p.tr >= p.len) this.spawn(p);
        }
      }
    }
    probe(x, y) {
      const k = this.cell(x, y);
      if (k < 0 || !this.mask[k]) return null;
      const v = this.sampleV(x, y, [0, 0]);
      return { age: this.age[k], so2: this.so2(this.age[k]), speed: Math.hypot(v[0], v[1]) };
    }
  };

  // Abdominal aorta strip anterior to L3–L4 (ends at the bifurcation)
  SP.Aorta = class {
    constructor(heart) {
      this.h = heart; this.parts = []; this.v = 0;
      for (let i = 0; i < 170; i++) this.parts.push(this.spawn({}, true));
    }
    bottom(x) { return 55 + 9 * Math.pow(U.clamp((x + 17) / (SP.aortaPost + 17), 0, 1), 2); }
    spawn(p, init) {
      p.x = -16.6 + Math.random() * (SP.aortaPost + 16.0);
      p.y = init ? this.bottom(p.x) + Math.random() * (121 - this.bottom(p.x)) : 121 + Math.random() * 10;
      return p;
    }
    step(dt) {
      const v = (this.v = this.h.at(this.h.aoV, this.h.theta));
      for (const p of this.parts) {
        p.y -= v * dt;
        if (p.y < this.bottom(p.x)) this.spawn(p, false);
        if (p.y > 135) this.spawn(p, false);
      }
    }
  };
})();
