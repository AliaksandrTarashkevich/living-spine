'use strict';
// Midsagittal geometry of the lumbar spine, L2 to S1, in millimetres.
// x runs anterior (left) to posterior (right); y runs caudal (bottom) to cranial (top).
// Dimensions follow adult lumbar morphometry: vertebral body ~34 mm AP x 26 mm tall,
// disc ~9 mm at the rim and ~11 mm centrally (concave endplates), thecal sac ~16 mm AP.
(function () {
  const SP = (window.SP = {});
  SP.W = 34;   // AP depth of the vertebral body
  SP.C = 1.0;  // endplate concavity at the centre
  SP.domain = { x0: -17, x1: 97, y0: 1, y1: 121 };

  SP.bodies = [
    { name: 'L2', y0: 112.0, y1: 138.0 },
    { name: 'L3', y0: 77.5, y1: 103.5 },
    { name: 'L4', y0: 43.0, y1: 69.0 },
    { name: 'L5', y0: 8.0, y1: 34.0 },
    { name: 'S1', y0: -27.0, y1: -1.0, ghost: true },
  ];
  SP.discs = [
    { name: 'L2–L3', upper: 0, lower: 1 },
    { name: 'L3–L4', upper: 1, lower: 2 },
    { name: 'L4–L5', upper: 2, lower: 3 },
    { name: 'L5–S1', upper: 3, lower: 4 },
  ];
  for (const b of SP.bodies) { b.h = b.y1 - b.y0; b.ym = (b.y0 + b.y1) / 2; }
  for (const d of SP.discs) {
    d.U = SP.bodies[d.upper]; d.L = SP.bodies[d.lower];
    d.y0 = d.L.y1; d.y1 = d.U.y0; d.h = d.y1 - d.y0; d.ym = (d.y0 + d.y1) / 2;
  }

  const bump = (x) => (x <= 0 || x >= SP.W ? 0 : Math.sin((Math.PI * x) / SP.W));
  SP.bump = bump;
  SP.bodyTop = (b, x) => b.y1 - SP.C * bump(x);
  SP.bodyBot = (b, x) => b.y0 + SP.C * bump(x);
  const sb = (b, y) => { const t = (y - b.y0) / b.h; return t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t); };
  SP.bodyAnt = (b, y) => 1.4 * sb(b, y);          // anterior waist
  SP.bodyPost = (b, y) => SP.W - 0.7 * sb(b, y);  // slight posterior concavity
  SP.inBody = (b, x, y) => y > SP.bodyBot(b, x) && y < SP.bodyTop(b, x) && x > SP.bodyAnt(b, y) && x < SP.bodyPost(b, y);

  SP.discLow = (d, x) => SP.bodyTop(d.L, x);
  SP.discHigh = (d, x) => SP.bodyBot(d.U, x);
  const sd = (d, y) => { const t = (y - d.y0) / d.h; return t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t); };
  SP.discAnt = (d, y) => -0.9 * sd(d, y);         // annulus bulges a little
  SP.discPost = (d, y) => SP.W + 0.6 * sd(d, y);
  SP.inDisc = (d, x, y) => y > SP.discLow(d, x) && y < SP.discHigh(d, x) && x > SP.discAnt(d, y) && x < SP.discPost(d, y);

  // nucleus pulposus sits slightly posterior of centre
  SP.nucleus = (d) => ({ xc: 0.56 * SP.W, yc: d.ym, ax: 8.8, ay: 0.5 * (d.h + 2 * SP.C) * 0.58 });
  SP.nucleusW = (d, x, y) => {
    const n = SP.nucleus(d);
    const r = Math.hypot((x - n.xc) / n.ax, (y - n.yc) / n.ay);
    return 1 - U.smooth(0.8, 1.2, r);
  };
  SP.CEP_T = 0.75;   // cartilage endplate thickness, mm
  SP.CEP_X = [2.8, SP.W - 2.8];

  // Spinal canal, anterior to posterior
  SP.PLL = 1.0;               // posterior longitudinal ligament thickness
  SP.plexus = [35.9, 38.0];   // anterior internal vertebral venous plexus (Batson)
  SP.duraA = 38.35; SP.duraP = 54.65;
  SP.sas = [38.55, 54.45];    // subarachnoid space, CSF
  SP.epiP = [54.9, 57.6];     // posterior epidural fat
  SP.foramenH = 2.2;          // half-height of the basivertebral foramen

  SP.aortaPost = -4.2;        // posterior wall of the abdominal aorta (lumen left of this)
  SP.aortaBif = 58;           // bifurcation at L4

  SP.antProfile = (y) => {
    for (const b of SP.bodies) if (y >= b.y0 && y <= b.y1) return SP.bodyAnt(b, y);
    for (const d of SP.discs) if (y > d.y0 && y < d.y1) return SP.discAnt(d, y);
    return 0;
  };
  SP.postProfile = (y) => {
    for (const b of SP.bodies) if (y >= b.y0 && y <= b.y1) return SP.bodyPost(b, y);
    for (const d of SP.discs) if (y > d.y0 && y < d.y1) return SP.discPost(d, y);
    return SP.W;
  };

  // Posterior arch (lamina + spinous process) outline in the midline.
  SP.archYc = (b) => b.y0 + 0.38 * b.h;
  SP.archPts = (b) => {
    const c = SP.archYc(b);
    return [[57.6, c + 11], [61.5, c + 10.6], [66, c + 8.8], [76, c + 8.2], [86, c + 7.4], [90.5, c + 6],
      [92.3, c + 2.5], [92.2, c - 3.5], [90.2, c - 7], [84, c - 8.6], [74, c - 8.8], [66, c - 9.6],
      [61.5, c - 12.5], [58.6, c - 14], [57.6, c - 13]];
  };
})();
