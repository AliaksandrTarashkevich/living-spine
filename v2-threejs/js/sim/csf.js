'use strict';
// CSF in the lumbar subarachnoid space: exact oscillatory (Womersley) solution for
// pulsatile flow between two parallel walls (the dura), harmonic by harmonic.
//   u(y,t) = Re Σ c_n · S_n(y) · e^{i n ω t}
//   S_n(y) = [1 − cosh(k_n y)/cosh(k_n h)] / [1 − tanh(k_n h)/(k_n h)],  k_n = (1+i)·sqrt(nω/2ν)
// c_n are the Fourier coefficients of the mean-velocity waveform from heart.js, so the
// profile's cross-sectional mean reproduces the imposed flow exactly. The pressure wave
// travels caudally at ~4.5 m/s, so lower levels lag slightly.
(function () {
  const U = window.U, C = U.C;
  SP.CSF = class {
    constructor(heart) {
      this.heart = heart; this.nu = 0.71; // mm²/s, CSF at 37 °C
      this.NH = 12; this.NS = 61;
      this.xa = SP.sas[0]; this.xb = SP.sas[1];
      this.h = (this.xb - this.xa) / 2;
      this.pwv = 4500; // mm/s
      this.levels = 5;
      this.yTop = SP.domain.y1; this.yBot = SP.domain.y0;
      this.prof = [];
      for (let l = 0; l < this.levels; l++) this.prof.push(new Float64Array(this.NS));
      this.mid = new Float64Array(this.NS);
      this.build();
      this.initParticles(760);
    }
    build() {
      const H = this.heart, N = H.N, u = H.csfU, w = (2 * Math.PI) / H.T, h = this.h, nu = this.nu;
      this.omega = w;
      this.cn = [];
      for (let n = 1; n <= this.NH; n++) {
        let re = 0, im = 0;
        for (let j = 0; j < N; j++) { const a = (2 * Math.PI * n * j) / N; re += u[j] * Math.cos(a); im -= u[j] * Math.sin(a); }
        this.cn.push([(2 * re) / N, (2 * im) / N]);
      }
      this.S = [];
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
        this.S.push(row);
      }
      this.alpha = h * Math.sqrt(w / nu);
      this.delta = Math.sqrt((2 * nu) / w);
      // ghost profiles through one beat, for the panel plot
      this.ghosts = [];
      let umax = 0;
      for (let g = 0; g < 16; g++) {
        const p = new Float64Array(this.NS); this.profile(g / 16, p); this.ghosts.push(p);
        for (const v of p) umax = Math.max(umax, Math.abs(v));
      }
      this.umax = umax;
    }
    profile(theta, out) {
      out.fill(0);
      for (let n = 0; n < this.NH; n++) {
        const a = 2 * Math.PI * (n + 1) * theta;
        const A = C.mul(this.cn[n], [Math.cos(a), Math.sin(a)]);
        const row = this.S[n];
        for (let s = 0; s < this.NS; s++) out[s] += A[0] * row[s][0] - A[1] * row[s][1];
      }
      return out;
    }
    levelY(l) { return this.yTop - (l * (this.yTop - this.yBot)) / (this.levels - 1); }
    thetaAt(y) { return this.heart.theta - (this.yTop - y) / this.pwv / this.heart.T; }
    initParticles(n) {
      this.parts = [];
      for (let i = 0; i < n; i++) {
        const p = { x: this.xa + 0.15 + Math.random() * (this.xb - this.xa - 0.3), y: this.yBot + Math.random() * (this.yTop - this.yBot), hx: new Float32Array(9), hy: new Float32Array(9), hi: 0 };
        p.hx.fill(p.x); p.hy.fill(p.y);
        this.parts.push(p);
      }
    }
    velocity(x, y) {
      const fl = U.clamp((this.yTop - y) / ((this.yTop - this.yBot) / (this.levels - 1)), 0, this.levels - 1.0001);
      const l = Math.floor(fl), tl = fl - l;
      const fs = U.clamp(((x - this.xa) / (this.xb - this.xa)) * (this.NS - 1), 0, this.NS - 1.0001);
      const s = Math.floor(fs), ts = fs - s;
      const a = this.prof[l], b = this.prof[l + 1];
      const ua = a[s] * (1 - ts) + a[s + 1] * ts, ub = b[s] * (1 - ts) + b[s + 1] * ts;
      return ua * (1 - tl) + ub * tl;
    }
    step(dt) {
      for (let l = 0; l < this.levels; l++) this.profile(this.thetaAt(this.levelY(l)), this.prof[l]);
      this.profile(this.thetaAt(70), this.mid);
      const span = this.yTop - this.yBot + 4;
      for (const p of this.parts) {
        p.y += this.velocity(p.x, p.y) * dt;
        if (p.y > this.yTop + 2) { p.y -= span; p.hy.fill(p.y); }
        else if (p.y < this.yBot - 2) { p.y += span; p.hy.fill(p.y); }
        p.hi = (p.hi + 1) % p.hx.length; p.hx[p.hi] = p.x; p.hy[p.hi] = p.y;
      }
    }
  };
})();
