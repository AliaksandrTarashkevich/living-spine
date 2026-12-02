'use strict';
// v4 CSF: the v1 Womersley solution, generalised to a canal whose width changes with height.
//
//  * Volume flow Q(t) through the sac is set by heart.js (Monro–Kellie, 12 mm/s caudal peak
//    at the reference section, stroke volume ~0.27 mL). Q is the same at every level apart from
//    the pulse-wave delay (pwv 4.5 m/s), so continuity gives the mean velocity everywhere:
//        Q = ū·A   →   ū(y,t) = ū_ref(t) · A_ref / A(y)
//    A(y) is taken proportional to the AP width d(y) of the CSF space (transverse width of the
//    sac and the root fraction held constant). Halving the canal doubles the speed.
//  * Across the canal the profile is the exact oscillatory (Womersley) solution for flow
//    between two parallel walls a distance d(y) apart, harmonic by harmonic:
//        u(ξ,t) = Re Σ cₙ · Sₙ(ξ; h) · e^{inωt},   Sₙ = [1 − cosh(kₙhξ)/cosh(kₙh)] / [1 − tanh(kₙh)/(kₙh)]
//    with h = d(y)/2 and kₙ = (1+i)√(nω/2ν). Narrower canal → smaller α → the flat core shrinks.
//  * Tracers sit on streamlines ξ = const (lubrication approximation), so they converge into
//    the stenosis and spread out after it, conserving volume.
(function () {
  const U = window.U, C = U.C;
  SP.CSF4 = class {
    constructor(heart, canal, opts = {}) {
      this.heart = heart; this.canal = canal; this.nu = 0.71; // mm²/s
      this.NH = 12; this.NS = 41;
      this.pwv = 4500;                  // mm/s, caudal pulse-wave speed
      this.yTop = canal.yTop; this.yBot = canal.yBot;
      this.dRef = canal.dRef;           // reference width (unstenosed), where v1's 12 mm/s applies
      this.dy = 0.5;                    // level spacing for the profile table
      this.NL = Math.ceil((this.yTop - this.yBot) / this.dy) + 1;
      this.levelD = new Float64Array(this.NL);
      for (let l = 0; l < this.NL; l++) this.levelD[l] = canal.d(this.levelY(l));
      this.prof = [];
      for (let l = 0; l < this.NL; l++) this.prof.push(new Float64Array(this.NS));
      this.build();
      this.initParticles(opts.particles || 900);
    }
    levelY(l) { return this.yTop - l * this.dy; }
    build() {
      const H = this.heart, N = H.N, u = H.csfU, w = (2 * Math.PI) / H.T, nu = this.nu;
      this.omega = w;
      this.cn = [];
      for (let n = 1; n <= this.NH; n++) {
        let re = 0, im = 0;
        for (let j = 0; j < N; j++) { const a = (2 * Math.PI * n * j) / N; re += u[j] * Math.cos(a); im -= u[j] * Math.sin(a); }
        this.cn.push([(2 * re) / N, (2 * im) / N]);
      }
      // shape table S[hIndex][n][s] for half-widths from 0.3 to 9.5 mm in 0.05 mm steps
      this.h0 = 0.3; this.hd = 0.05; this.NHt = Math.round((9.5 - this.h0) / this.hd) + 1;
      this.Stab = [];
      for (let q = 0; q < this.NHt; q++) this.Stab.push(this.shapes(this.h0 + q * this.hd));
      this.levelQ = new Int32Array(this.NL);
      for (let l = 0; l < this.NL; l++) this.levelQ[l] = U.clamp(Math.round((this.levelD[l] / 2 - this.h0) / this.hd), 0, this.NHt - 1);
      const hRef = this.dRef / 2;
      this.alpha = hRef * Math.sqrt(w / nu);
      this.delta = Math.sqrt((2 * nu) / w);
      this.dMin = Math.min(...this.levelD);
      this.alphaMin = (this.dMin / 2) * Math.sqrt(w / nu);
    }
    shapes(h) {
      const w = this.omega, nu = this.nu, out = [];
      for (let n = 1; n <= this.NH; n++) {
        const kr = Math.sqrt((n * w) / (2 * nu));
        const k = [kr, kr], kh = [kr * h, kr * h];
        const e2kh = C.exp(C.scale(kh, -2));
        const one = [1, 0];
        const tanh = C.div(C.sub(one, e2kh), C.add(one, e2kh));
        const denom = C.sub(one, C.div(tanh, kh));
        const row = [];
        for (let s = 0; s < this.NS; s++) {
          const xi = -1 + (2 * s) / (this.NS - 1), y = Math.abs(xi) * h;
          const R = C.div(C.mul(C.exp(C.scale(k, y - h)), C.add(one, C.exp(C.scale(k, -2 * y)))), C.add(one, e2kh));
          row.push(C.div(C.sub(one, R), denom));
        }
        out.push(row);
      }
      return out;
    }
    thetaAt(theta, y) { return theta - (this.yTop - y) / this.pwv / this.heart.T; }
    // mean velocity at reference width, as a function of local cardiac phase (mm/s, + = cranial)
    uRef(th) { return this.heart.at(this.heart.csfU, th); }
    // volume flow per beat-phase through the sac, mL/s (A_ref = 120 mm² effective, from v1)
    flow(th) { return (this.uRef(th) * this.heart.csfArea) / 1000; }
    // @code csf
    profileAt(l, theta, out) {
      const S = this.Stab[this.levelQ[l]], gain = this.dRef / this.levelD[l]; // Q = v·A → v ∝ 1/d
      out.fill(0);
      const th = this.thetaAt(theta, this.levelY(l));
      for (let n = 0; n < this.NH; n++) {
        const a = 2 * Math.PI * (n + 1) * th;
        const A = C.mul(this.cn[n], [Math.cos(a), Math.sin(a)]);      // cₙ e^{inωt}
        const row = S[n];
        for (let s = 0; s < this.NS; s++) out[s] += gain * (A[0] * row[s][0] - A[1] * row[s][1]);
      }
      return out;
    }
    // @end
    velocity(xi, y) {
      const fl = U.clamp((this.yTop - y) / this.dy, 0, this.NL - 1.0001);
      const l = Math.floor(fl), tl = fl - l;
      const fs = U.clamp(((xi + 1) / 2) * (this.NS - 1), 0, this.NS - 1.0001);
      const s = Math.floor(fs), ts = fs - s;
      const a = this.prof[l], b = this.prof[l + 1];
      const ua = a[s] * (1 - ts) + a[s + 1] * ts, ub = b[s] * (1 - ts) + b[s + 1] * ts;
      return ua * (1 - tl) + ub * tl;
    }
    // centreline (max |u|) and mean velocity at height y, for the HUD
    stats(y) {
      const l = U.clamp(Math.round((this.yTop - y) / this.dy), 0, this.NL - 1), p = this.prof[l];
      let m = 0, pk = 0;
      for (let s = 0; s < this.NS; s++) { m += p[s]; if (Math.abs(p[s]) > Math.abs(pk)) pk = p[s]; }
      return { mean: m / this.NS, peak: pk, centre: p[(this.NS - 1) >> 1], d: this.levelD[l], profile: p };
    }
    initParticles(n) {
      this.parts = [];
      for (let i = 0; i < n; i++) {
        const p = { xi: -0.97 + Math.random() * 1.94, y: this.yBot + Math.random() * (this.yTop - this.yBot), u: 0, hy: new Float32Array(10), hi: 0 };
        p.hy.fill(p.y);
        this.parts.push(p);
      }
    }
    setPhase(theta) { for (let l = 0; l < this.NL; l++) this.profileAt(l, theta, this.prof[l]); }
    step(dt, theta) {
      this.setPhase(theta);
      const span = this.yTop - this.yBot;
      for (const p of this.parts) {
        // midpoint rule along the streamline
        const u1 = this.velocity(p.xi, p.y);
        const u2 = this.velocity(p.xi, p.y + 0.5 * dt * u1);
        p.u = u2;
        p.y += u2 * dt;
        if (p.y > this.yTop) { p.y -= span; p.hy.fill(p.y); }
        else if (p.y < this.yBot) { p.y += span; p.hy.fill(p.y); }
        p.hi = (p.hi + 1) % p.hy.length; p.hy[p.hi] = p.y;
      }
    }
  };
})();
