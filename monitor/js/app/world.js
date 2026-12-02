'use strict';
// Simulation state for renderAt(t).
//  - The heart is a pure function of t (72 bpm → exactly 36 beats in 30 s, so it loops).
//  - CSF tracers, marrow parcels, muscle red cells and disc glucose walkers are stateful.
//    Each World owns its own seeded RNG and is stepped at a fixed 1/30 s (2 substeps), always
//    from the same start time, so the state at time τ is a pure function of τ.
//  - For the loop seam a second, identical World runs 30 s behind; in the last second the
//    particle layers cross-fade from World(t) to World(t−30), which flows into frame 0.
//  - The disc runs on its own clock: its fields are precomputed once as a time-lapse
//    (0 → 24 h, snapshots every 10 min) and looked up by the story.
(function () {
  const U = window.U, V4 = window.V4;
  V4.FPS = 30; V4.LOOP = 30; V4.T_START = -3; V4.FRONT_MM = 2.0; V4.DISC_HOURS = 12;

  V4.withRng = (rng, fn) => { const keep = Math.random; Math.random = rng; try { return fn(); } finally { Math.random = keep; } };

  V4.Shared = class { // fields that never depend on RNG: heart, Darcy solutions, disc time-lapse
    constructor(cal) {
      this.cal = cal;
      this.heart = new SP.Heart();                       // 72 bpm, Windkessel
      const by = {}; for (const b of SP.bodies) by[b.name] = b;
      this.bodies = ['L3', 'L4', 'L5'].map((n) => by[n]);
      this.bones = V4.withRng(U.rng(7), () => this.bodies.map((b) => new SP.Bone(b, 20)));
      this.buildDisc();
    }
    theta(t) { return ((t / this.heart.T) % 1 + 1) % 1; }
    boneF(t) { return this.heart.at(this.heart.boneF, this.theta(t)); }
    buildDisc() {
      const d = V4.withRng(U.rng(11), () => new SP.Disc(SP.discs[1])); // L3–L4, healthy
      this.disc = d;
      const every = 600, total = 24 * 3600, snaps = [];
      const save = () => {
        const s = d.stats();
        snaps.push({ t: d.time, o: d.o.slice(), g: d.g.slice(), l: d.l.slice(), c: s.center, risk: s.riskFrac, front: this.front(d) });
      };
      save();
      while (d.time < total - 1) { for (let k = 0; k < every / 4; k++) d.step(4); d.time += every; save(); }
      this.snaps = snaps; this.snapDt = every;
    }
    // glucose front on the centre column: how deep (mm) the 2 mM level has reached from the
    // cranial and from the caudal endplate. Capped where the two fronts meet.
    front(d) {
      const nuc = SP.nucleus(d.d), i = Math.floor((nuc.xc - d.x0) / d.dx), G = V4.FRONT_MM;
      const top = SP.discHigh(d.d, nuc.xc), bot = SP.discLow(d.d, nuc.xc), half = (top - bot) / 2;
      const col = [];
      for (let j = 0; j < d.ny; j++) { const k = j * d.nx + i; if (d.type[k] === 1) col.push([d.y0 + (j + 0.5) * d.dx, d.g[k]]); }
      let ft = half, fb = half;
      for (let m = col.length - 1; m >= 0; m--) if (col[m][1] < G) { ft = Math.min(half, top - col[m][0]); break; }
      for (let m = 0; m < col.length; m++) if (col[m][1] < G) { fb = Math.min(half, col[m][0] - bot); break; }
      return [ft, fb];
    }
    discAt(hours) { // interpolated snapshot
      const f = U.clamp((hours * 3600) / this.snapDt, 0, this.snaps.length - 1.0001), i = Math.floor(f), w = f - i;
      const a = this.snaps[i], b = this.snaps[i + 1], n = a.g.length;
      const lerpArr = (x, y) => { const o = new Float32Array(n); for (let k = 0; k < n; k++) o[k] = x[k] + (y[k] - x[k]) * w; return o; };
      const L = (p, q) => p + (q - p) * w;
      return {
        hours, g: lerpArr(a.g, b.g), o: lerpArr(a.o, b.o), l: lerpArr(a.l, b.l),
        c: { o: L(a.c.o, b.c.o), g: L(a.c.g, b.c.g), l: L(a.c.l, b.c.l), pH: L(a.c.pH, b.c.pH) },
        risk: L(a.risk, b.risk), front: [L(a.front[0], b.front[0]), L(a.front[1], b.front[1])],
      };
    }
  };

  V4.World = class {
    constructor(shared, seed) {
      this.S = shared; this.rng = U.rng(seed);
      V4.withRng(this.rng, () => {
        const cal = shared.cal;
        this.csf = new SP.CSF4(shared.heart, cal.canal, { particles: 1100 });
        this.bones = shared.bones.map((b) => { const o = Object.create(b); o.initParticles(420); o.parts.forEach((p) => { p.hx = new Float32Array(10).fill(p.x); p.hy = new Float32Array(10).fill(p.y); }); return o; });
        this.muscle = cal.muscle ? new SP.Muscle(cal.muscle.poly, cal.muscle.fibre, { n: 650 }) : null;
        // disc glucose walkers live on a private Disc whose fields are swapped in from the time-lapse
        this.disc = Object.create(shared.disc); this.disc.parts = [];
        for (let i = 0; i < 260; i++) this.disc.parts.push(this.disc.spawn({}));
      });
      this.t = V4.T_START; this.n = 0;
    }
    step(dt) {
      const S = this.S, f = S.boneF(this.t + dt), th = S.theta(this.t + dt);
      V4.withRng(this.rng, () => {
        const sub = 2;
        for (let s = 0; s < sub; s++) this.csf.step(dt / sub, S.theta(this.t + (dt * (s + 1)) / sub));
        for (const b of this.bones) {
          b.step(dt, f);
          for (const p of b.parts) { p.hi = ((p.hi || 0) + 1) % 10; if (!p.hx) { p.hx = new Float32Array(10).fill(p.x); p.hy = new Float32Array(10).fill(p.y); } p.hx[p.hi] = p.x; p.hy[p.hi] = p.y; if (p.age === 0) { p.hx.fill(p.x); p.hy.fill(p.y); } }
        }
        if (this.muscle) this.muscle.step(dt, f);
      });
      this.theta = th; this.t += dt; this.n++;
    }
    // disc walkers advance only while the disc scene runs (simDt = time-lapse seconds)
    stepDisc(field, simDt) {
      const d = this.disc; d.g = field.g; d.o = field.o; d.l = field.l;
      V4.withRng(this.rng, () => d.moveParticles(simDt));
    }
    advanceTo(t) {
      const dt = 1 / V4.FPS;
      while (this.t + dt / 2 < t) this.step(dt);
    }
  };
})();
