'use strict';
// 30 s loop. Wide shot of the whole section = frame 1 = last frame. Five push-ins, each with a
// pull-back between them. Camera targets are given in model millimetres and a screen scale in
// px per mm, then mapped onto the plate through the calibration, so they land on the anatomy
// of whatever plate is loaded.
(function () {
  const U = window.U, V4 = window.V4;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  V4.SCENES = [
    { id: 'csf', n: '01', title: 'CSF PULSE', target: (cal) => [(cal.canal.a(cal.canal.yRef) + cal.canal.p(cal.canal.yRef)) / 2, cal.canal.yRef], pxmm: 26 },
    { id: 'sten', n: '02', title: 'STENOSIS JET', target: (cal) => [(cal.canal.a(cal.canal.yMin) + cal.canal.p(cal.canal.yMin)) / 2 - 3, cal.canal.yMin + 1], pxmm: 26 },
    { id: 'disc', n: '03', title: 'DISC DIFFUSION', target: () => [SP.W / 2 + 1, SP.discs[1].ym], pxmm: 22 },
    { id: 'marrow', n: '04', title: 'MARROW DRAINAGE', target: () => [SP.W * 0.66, SP.bodies[2].ym], pxmm: 19 },
    { id: 'muscle', n: '05', title: 'MUSCLE AT REST', target: (cal) => cal.muscleCentre, pxmm: 24 },
  ];
  V4.T_WIDE0 = 1.6; V4.SCENE_LEN = 5.4; V4.PUSH = 0.75; V4.PULL = 0.85;

  V4.Story = class {
    constructor(cal, vp) {
      this.cal = cal; this.vp = vp; // vp: {x, y, w, h} viewport for the plate on the 1080×1350 frame
      const sw = Math.min(vp.w / cal.plateW, vp.h / cal.plateH);
      this.wide = { cx: cal.plateW / 2, cy: cal.plateH / 2, s: sw };
      if (cal.muscle) {
        const P = cal.muscle.poly; cal.muscleCentre = [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length];
      } else cal.muscleCentre = [100, 60];
      this.shots = V4.SCENES.map((sc) => {
        const [x, y] = sc.target(cal), p = cal.toPx(x, y);
        return { ...sc, mm: [x, y], cx: p[0], cy: p[1], s: sc.pxmm / cal.scaleAt(x, y) };
      });
      // keyframes [t, cam]
      const K = [[0, this.wide], [V4.T_WIDE0, this.wide]];
      this.shots.forEach((sh, i) => {
        const t0 = V4.T_WIDE0 + i * V4.SCENE_LEN;
        sh.t0 = t0; sh.t1 = t0 + V4.SCENE_LEN;
        K.push([t0 + V4.PUSH, sh]);
        K.push([t0 + V4.SCENE_LEN - V4.PULL, { cx: sh.cx, cy: sh.cy, s: sh.s * 1.07 }]); // slow creep in while holding
        const next = this.shots[i + 1];
        if (next) K.push([t0 + V4.SCENE_LEN, this.between(sh, next)]);
        else K.push([t0 + V4.SCENE_LEN, this.wide]);
      });
      K.push([V4.LOOP, this.wide]);
      this.K = K;
    }
    between(a, b) { // pull back: half-way between the two targets, at ~1.35× wide
      const s = this.wide.s * 1.35;
      return { cx: U.lerp(a.cx, b.cx, 0.5) * 0.7 + this.wide.cx * 0.3, cy: U.lerp(a.cy, b.cy, 0.5) * 0.7 + this.wide.cy * 0.3, s };
    }
    camera(t) {
      const K = this.K;
      let i = 0; while (i < K.length - 2 && t >= K[i + 1][0]) i++;
      const [t0, A] = K[i], [t1, B] = K[i + 1];
      const lin = t1 > t0 ? U.clamp((t - t0) / (t1 - t0), 0, 1) : 1;
      const holding = Math.abs(A.cx - B.cx) < 1e-6 && Math.abs(A.cy - B.cy) < 1e-6; // creep: linear
      const u = holding ? lin : ease(lin);
      // zoom path: interpolate log-scale, and move the centre in 1/s so the motion feels like a dolly
      const s = Math.exp(U.lerp(Math.log(A.s), Math.log(B.s), u));
      const w = Math.abs(1 / A.s - 1 / B.s) > 1e-9 ? (1 / A.s - 1 / s) / (1 / A.s - 1 / B.s) : u;
      return this.clamp({ cx: U.lerp(A.cx, B.cx, w), cy: U.lerp(A.cy, B.cy, w), s });
    }
    clamp(c) { // never show beyond the plate edge once the view is smaller than the plate
      const hw = this.vp.w / 2 / c.s, hh = this.vp.h / 2 / c.s, W = this.cal.plateW, H = this.cal.plateH;
      c.cx = 2 * hw < W ? U.clamp(c.cx, hw, W - hw) : W / 2;
      c.cy = 2 * hh < H ? U.clamp(c.cy, hh, H - hh) : H / 2;
      return c;
    }
    // which scene is on screen and how strongly (for captions, overlays and code)
    scene(t) {
      for (const sh of this.shots) if (t >= sh.t0 && t < sh.t1) {
        const local = t - sh.t0;
        const inW = U.smooth(0, V4.PUSH, local), outW = 1 - U.smooth(V4.SCENE_LEN - V4.PULL, V4.SCENE_LEN, local);
        return { shot: sh, local, w: Math.min(inW, outW), hold: U.clamp((local - V4.PUSH) / (V4.SCENE_LEN - V4.PUSH - V4.PULL), 0, 1) };
      }
      return { shot: null, local: t, w: 0, hold: 0 };
    }
    // disc time-lapse clock: 0 h at the push-in, DISC_HOURS at the end of the hold
    discHours(t) {
      const sh = this.shots[2], local = t - sh.t0;
      if (local < 0 || local > V4.SCENE_LEN) return null;
      return V4.DISC_HOURS * U.clamp((local - 0.15) / (V4.SCENE_LEN - V4.PULL - 0.15), 0, 1);
    }
    discRate() { return (V4.DISC_HOURS * 3600) / (V4.SCENE_LEN - V4.PULL - 0.15); }
  };
})();
