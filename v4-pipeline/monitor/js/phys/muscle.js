'use strict';
// Erector spinae at rest. NOT a solved model like the other four, a parameterised one:
//   resting perfusion  Q ≈ 3 mL/min/100 g  (lumbar paraspinal muscle at rest, 2–5 in the literature)
//   capillary density  ≈ 400 /mm², radius ≈ 2.5 µm, ~1 mm long, about a third perfused at rest:
//   v = Q·L / (f_open · N·πr²) = 5.3e-4 /s · 1 mm / (0.3 · 7.9e-3) ≈ 0.22 mm/s
//   (measured resting capillary RBC speeds in skeletal muscle: ~0.1–0.5 mm/s)
// Red cells move along the fibre axis (capillaries run parallel to fibres), modulated a little
// by the beat (capillary pulsatility ~15 %). We draw a sparse sample of capillary threads
// 0.7 mm apart; real capillaries are ~50 µm apart, far below one pixel.
(function () {
  const U = window.U;
  SP.Muscle = class {
    constructor(poly, fibre, opts = {}) {
      this.poly = poly; // mm polygon
      const [a, b] = fibre, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      this.nrm = [-this.dir[1], this.dir[0]];
      // @code muscle
      const Q = (3 / 6000) * 1.06;                 // 1/s: 3 mL/min/100 g, tissue 1.06 g/mL
      const lumen = 400 * Math.PI * 0.0025 ** 2;   // capillary lumen fraction of a cross-section
      const L = 1.0, open = 0.3;                   // capillary length (mm), perfused fraction at rest
      this.v0 = (Q * L) / (open * lumen);          // ≈ 0.22 mm/s mean red-cell speed
      this.puls = 0.15;                            // capillary pulsatility
      // @end
      // capillary threads: lines along the fibre axis, offsets along the normal
      const proj = (p, v) => p[0] * v[0] + p[1] * v[1];
      const ns = poly.map((p) => proj(p, this.nrm)), ds = poly.map((p) => proj(p, this.dir));
      this.n0 = Math.min(...ns); this.n1 = Math.max(...ns); this.d0 = Math.min(...ds); this.d1 = Math.max(...ds);
      this.gap = opts.gap || 0.7;
      this.threads = [];
      for (let n = this.n0 + this.gap / 2; n < this.n1; n += this.gap) this.threads.push({ n, k: 0.7 + 0.6 * Math.random() });
      this.parts = [];
      for (let i = 0; i < (opts.n || 600); i++) { const p = { hx: new Float32Array(8), hy: new Float32Array(8), hi: 0 }; this.spawn(p); this.parts.push(p); }
    }
    at(n, d) { return [this.nrm[0] * n + this.dir[0] * d, this.nrm[1] * n + this.dir[1] * d]; }
    inside(x, y) {
      let c = false; const P = this.poly;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
      }
      return c;
    }
    spawn(p) {
      for (let k = 0; k < 200; k++) {
        const th = this.threads[Math.floor(Math.random() * this.threads.length)];
        const d = this.d0 + Math.random() * (this.d1 - this.d0), q = this.at(th.n, d);
        if (this.inside(q[0], q[1])) { p.th = th; p.d = d; p.x = q[0]; p.y = q[1]; break; }
      }
      p.hx.fill(p.x); p.hy.fill(p.y); p.age = 0;
      return p;
    }
    speed(f) { return this.v0 * (1 + this.puls * (f - 1)); }
    step(dt, f) {
      const v = this.speed(f);
      for (const p of this.parts) {
        p.d += v * p.th.k * dt; p.age += dt;
        const q = this.at(p.th.n, p.d); p.x = q[0]; p.y = q[1];
        if (!this.inside(p.x, p.y)) this.spawn(p);
        if (Math.round(p.age * 30) % 6 === 0) { p.hi = (p.hi + 1) % 8; p.hx[p.hi] = p.x; p.hy[p.hi] = p.y; } // history every 0.2 s
      }
    }
  };
})();
