'use strict';
// Intervertebral disc nutrition: coupled reaction–diffusion of O2, glucose and lactate
// through nucleus pulposus (NP), annulus fibrosus (AF) and cartilage endplates (CEP).
//   ∂c/∂t = ∇·(D ∇c) − R(c)
// Sources: subchondral capillaries behind the central endplate and the vessels around the
// outer annulus (Dirichlet). The outer annulus inserts into the bony ring apophysis: no flux.
// Cell metabolism after Bibby et al. 2005 (Spine 30:487), as used by Soukane et al. 2007:
//   O2 consumption  = 7.28 (pH−4.95) pO2 / (1.46 + 4.03 (pH−4.95) + pO2)   nmol/10⁶ cells/h
//   lactate output  = exp(−2.47 + 0.93 pH + 0.16 pO2 − 0.0058 pO2²)         nmol/10⁶ cells/h
//   glucose uptake  = ½ lactate output (glycolysis);  pH = 7.25 − 0.1·[lactate mM]
// Cells are at risk where glucose < 0.5 mM or pH < 6.7 (Bibby & Urban 2004).
(function () {
  const U = window.U;
  const D0 = { o: 3.0e-3, g: 0.92e-3, l: 1.27e-3 }; // mm²/s in NP at 37 °C
  const ALPHA_O2 = 0.0103; // mM/kPa, O2 solubility in tissue water
  const BV = { 2: [5.1, 4.0, 0.8], 4: [5.8, 5.0, 0.8] }; // [pO2 kPa, glucose mM, lactate mM]
  const RATE = 2.778e-7; // (nmol/10⁶ cells/h) × (10⁶ cells/mL) -> mM/s

  SP.discMaps = {
    glucose: { lut: U.makeMap([[0, '#0a0c1f'], [0.15, '#2a1650'], [0.35, '#6a1f6e'], [0.55, '#b8325e'], [0.75, '#f07a3a'], [1, '#fde39a']]), lo: 0, hi: 5, unit: 'mM', label: 'Glucose' },
    oxygen: { lut: U.makeMap([[0, '#050d22'], [0.3, '#123d74'], [0.6, '#1f86b8'], [0.85, '#7fd6e6'], [1, '#effcff']]), lo: 0, hi: 6, unit: 'kPa', label: 'pO₂' },
    ph: { lut: U.makeMap([[0, '#c8321f'], [0.35, '#e98a2d'], [0.6, '#e8d25a'], [1, '#22a98a']]), lo: 6.4, hi: 7.3, unit: 'pH', label: 'pH (lactic acid)' },
    risk: { lut: U.makeMap([[0, '#ff2d2d'], [0.45, '#ff9f1c'], [0.55, '#3b6e5b'], [1, '#1d4d3c']]), lo: -1, hi: 1, unit: '', label: 'Cell survival margin' },
  };

  SP.Disc = class {
    constructor(d) {
      this.d = d; const dx = (this.dx = 0.3);
      this.x0 = -2.2; this.y0 = d.L.y1 - SP.C - 0.9;
      const nx = (this.nx = Math.ceil((SP.W + 4.4) / dx));
      const ny = (this.ny = Math.ceil((d.U.y0 + SP.C + 0.9 - this.y0) / dx));
      const n = (this.n = nx * ny);
      this.type = new Uint8Array(n); this.wN = new Float32Array(n); this.cep = new Uint8Array(n); this.rho = new Float32Array(n);
      const inter = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = this.x0 + (i + 0.5) * dx, y = this.y0 + (j + 0.5) * dx;
        const edge = i === 0 || j === 0 || i === nx - 1 || j === ny - 1;
        if (!edge && SP.inDisc(d, x, y)) {
          this.type[k] = 1; inter.push(k);
          const w = SP.nucleusW(d, x, y); this.wN[k] = w;
          const dv = Math.min(y - SP.discLow(d, x), SP.discHigh(d, x) - y);
          const cep = dv < SP.CEP_T && x > SP.CEP_X[0] && x < SP.CEP_X[1];
          this.cep[k] = cep ? 1 : 0;
          this.rho[k] = cep ? 15 : 9 - 5 * w; // 10⁶ cells/mL: CEP 15, AF 9, NP 4
        } else {
          const bone = (y <= SP.discLow(d, x) || y >= SP.discHigh(d, x)) && x > -0.2 && x < SP.W + 0.2;
          this.type[k] = bone ? (x > SP.CEP_X[0] && x < SP.CEP_X[1] ? 2 : 3) : 4;
        }
      }
      this.inter = Int32Array.from(inter);
      const nuc = SP.nucleus(d);
      this.center = Math.floor((nuc.yc - this.y0) / dx) * nx + Math.floor((nuc.xc - this.x0) / dx);
      this.o = new Float32Array(n); this.g = new Float32Array(n); this.l = new Float32Array(n);
      this.o2 = new Float32Array(n); this.g2 = new Float32Array(n); this.l2 = new Float32Array(n);
      this.risk = new Float32Array(n);
      this.cv = document.createElement('canvas'); this.cv.width = nx; this.cv.height = ny;
      this.cctx = this.cv.getContext('2d'); this.img = this.cctx.createImageData(nx, ny);
      this.setPerm(1);
      this.reset();
    }
    reset() {
      this.o.fill(0); this.g.fill(0); this.l.fill(0.8); this.time = 0;
      this.parts = [];
      for (let i = 0; i < 190; i++) this.parts.push(this.spawn({}));
    }
    setPerm(perm) {
      this.perm = perm;
      const { n, nx, type } = this;
      const Df = (this.Df = new Float32Array(n));
      for (const k of this.inter) Df[k] = this.cep[k] ? 0.5 * perm : 0.72 + 0.28 * this.wN[k];
      const fc = (this.fc = new Float32Array(n * 4)), bt = (this.bt = new Uint8Array(n * 4));
      const off = (this.off = [1, -1, nx, -nx]);
      const bl = [], bw = [];
      for (const k of this.inter) {
        let wsum = 0;
        for (let d = 0; d < 4; d++) {
          const nb = k + off[d], t = type[nb];
          bt[k * 4 + d] = t === 1 ? 0 : t;
          if (t === 1) fc[k * 4 + d] = (2 * Df[k] * Df[nb]) / (Df[k] + Df[nb]);
          else if (t === 2 || t === 4) { const f = 2 * Df[k]; fc[k * 4 + d] = f; wsum += f * BV[t][1]; } // half-cell to boundary
          else fc[k * 4 + d] = 0;
        }
        if (wsum > 0) { bl.push(k); bw.push(wsum); }
      }
      this.bList = Int32Array.from(bl);
      this.bCdf = new Float64Array(bw.length); let s = 0;
      bw.forEach((w, i) => { s += w; this.bCdf[i] = s; });
    }
    advance(simDt, cap = 40) {
      if (simDt <= 0) return;
      const nsteps = Math.min(cap, Math.ceil(simDt / 4));
      const dt = Math.min(4, simDt / nsteps);
      for (let s = 0; s < nsteps; s++) this.step(dt);
      this.time += nsteps * dt;
      this.moveParticles(nsteps * dt);
    }
    step(dt) {
      const { inter, fc, bt, off, o, g, l, o2, g2, l2, rho, dx } = this;
      const aO = (dt * D0.o) / (dx * dx), aG = (dt * D0.g) / (dx * dx), aL = (dt * D0.l) / (dx * dx);
      for (let m = 0; m < inter.length; m++) {
        const k = inter[m];
        const ok = o[k], gk = g[k], lk = l[k];
        let so = 0, sg = 0, sl = 0;
        for (let d = 0; d < 4; d++) {
          const f = fc[k * 4 + d]; if (f === 0) continue;
          const t = bt[k * 4 + d];
          if (t === 0) { const nb = k + off[d]; so += f * (o[nb] - ok); sg += f * (g[nb] - gk); sl += f * (l[nb] - lk); }
          else { const b = BV[t]; so += f * (b[0] - ok); sg += f * (b[1] - gk); sl += f * (b[2] - lk); }
        }
        // @code disc
        const pH = U.clamp(7.25 - 0.1 * lk, 6.0, 7.4), p = ok > 0 ? ok : 0, ph = pH - 4.95;
        const qO = (7.28 * ph * p) / (1.46 + 4.03 * ph + p);
        const gf = gk > 0 ? gk / (gk + 0.05) : 0;
        const qL = Math.exp(-2.47 + 0.93 * pH + 0.16 * p - 0.0058 * p * p) * gf;
        const kc = rho[k] * RATE * dt;
        let on = ok + aO * so - (kc * qO) / ALPHA_O2;
        let gn = gk + aG * sg - kc * 0.5 * qL;
        const ln = lk + aL * sl + kc * qL;
        // @end
        o2[k] = on > 0 ? on : 0; g2[k] = gn > 0 ? gn : 0; l2[k] = ln;
      }
      this.o = o2; this.o2 = o; this.g = g2; this.g2 = g; this.l = l2; this.l2 = l;
    }
    // Monte Carlo glucose tracers: random walk with the local diffusivity, removed with the
    // local per-molecule consumption probability, re-injected at the supply boundaries.
    spawn(p) {
      const r = Math.random() * this.bCdf[this.bCdf.length - 1];
      let lo = 0, hi = this.bCdf.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.bCdf[m] < r) lo = m + 1; else hi = m; }
      const k = this.bList[lo];
      p.x = this.x0 + ((k % this.nx) + Math.random()) * this.dx;
      p.y = this.y0 + (Math.floor(k / this.nx) + Math.random()) * this.dx;
      p.fresh = 1;
      return p;
    }
    cellAt(x, y) {
      const i = Math.floor((x - this.x0) / this.dx), j = Math.floor((y - this.y0) / this.dx);
      if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return -1;
      return j * this.nx + i;
    }
    moveParticles(simDt) {
      for (const p of this.parts) {
        const k = this.cellAt(p.x, p.y);
        if (k < 0 || this.type[k] !== 1) { this.spawn(p); continue; }
        const D = D0.g * this.Df[k];
        const sig = Math.sqrt(2 * D * simDt);
        const nx = p.x + sig * U.randn(), ny = p.y + sig * U.randn();
        const k2 = this.cellAt(nx, ny);
        const t = k2 < 0 ? 4 : this.type[k2];
        if (t === 1) { p.x = nx; p.y = ny; }
        else if (t === 2 || t === 4) { this.spawn(p); continue; }
        // consumption
        const gk = Math.max(this.g[k], 0.05), lk = this.l[k], ok = Math.max(this.o[k], 0);
        const pH = U.clamp(7.25 - 0.1 * lk, 6, 7.4);
        const qG = 0.5 * Math.exp(-2.47 + 0.93 * pH + 0.16 * ok - 0.0058 * ok * ok);
        const rate = (this.rho[k] * RATE * qG) / gk;
        if (Math.random() < 1 - Math.exp(-rate * simDt)) this.spawn(p);
        p.fresh *= 0.9;
      }
    }
    sample(k) {
      const l = this.l[k];
      return { o: this.o[k], g: this.g[k], l, pH: U.clamp(7.25 - 0.1 * l, 6, 7.4) };
    }
    probe(x, y) {
      const k = this.cellAt(x, y);
      if (k < 0 || this.type[k] !== 1) return null;
      const s = this.sample(k);
      s.tissue = this.cep[k] ? 'Cartilage endplate' : this.wN[k] > 0.5 ? 'Nucleus pulposus' : 'Annulus fibrosus';
      return s;
    }
    stats() {
      let gmin = 1e9, phmin = 9, omin = 1e9, risk = 0, tot = 0;
      for (const k of this.inter) {
        const s = this.sample(k);
        gmin = Math.min(gmin, s.g); phmin = Math.min(phmin, s.pH); omin = Math.min(omin, s.o);
        tot += this.rho[k];
        if (s.g < 0.5 || s.pH < 6.7) risk += this.rho[k];
      }
      const c = this.sample(this.center);
      return { center: c, gmin, phmin, omin, riskFrac: risk / tot };
    }
    updateImage(mode) {
      const M = SP.discMaps[mode], { nx, ny, type } = this, d = this.img.data, lut = M.lut;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, o = ((ny - 1 - j) * nx + i) * 4;
        let kk = k;
        if (type[k] !== 1) { // extend edge colour outward to avoid dark fringes when smoothed
          kk = -1;
          for (const nb of [k + nx, k - nx, k + 1, k - 1, k + 2 * nx, k - 2 * nx]) if (nb >= 0 && nb < this.n && type[nb] === 1) { kk = nb; break; }
          if (kk < 0) { d[o + 3] = 0; continue; }
        }
        let v;
        if (mode === 'glucose') v = this.g[kk];
        else if (mode === 'oxygen') v = this.o[kk];
        else if (mode === 'ph') v = U.clamp(7.25 - 0.1 * this.l[kk], 6, 7.4);
        else { const pH = U.clamp(7.25 - 0.1 * this.l[kk], 6, 7.4); v = U.clamp(Math.min((this.g[kk] - 0.5) / 1.0, (pH - 6.7) / 0.3), -1, 1); }
        const t = U.clamp((v - M.lo) / (M.hi - M.lo), 0, 1), ii = ((t * 255) | 0) * 3;
        d[o] = lut[ii]; d[o + 1] = lut[ii + 1]; d[o + 2] = lut[ii + 2]; d[o + 3] = 255;
      }
      this.cctx.putImageData(this.img, 0, 0);
    }
  };
})();
