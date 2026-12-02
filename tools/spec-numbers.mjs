// Prints the numbers MOTION_SPEC.md quotes, straight from the models (node tools/spec-numbers.mjs [plate]).
import { serve, browser, monitorPage } from './lib.mjs';

const plate = process.argv[2] || 'placeholder';
const { srv, url } = await serve();
const b = await browser();
const { page, info } = await monitorPage(b, url, plate);
const extra = await page.evaluate(() => {
  const app = V4.app, H = app.S.heart, N = H.N, u = H.csfU, csf = app.worldA.csf, c = app.cal.canal;
  // CSF: how long the caudal and the cranial phase last, and peak velocities each way
  let caud = 0, cran = 0, pkC = 0, pkR = 0;
  for (let j = 0; j < N; j++) { if (u[j] < 0) { caud++; pkC = Math.min(pkC, u[j]); } else { cran++; pkR = Math.max(pkR, u[j]); } }
  // stroke displacement of a core tracer at the reference level and at the stenosis
  const disp = (y) => { let x = 0, lo = 0, hi = 0; const tmp = new Float64Array(csf.NS), l = Math.round((csf.yTop - y) / csf.dy); for (let j = 0; j < N; j++) { csf.profileAt(l, j / N, tmp); x += tmp[(csf.NS - 1) >> 1] * (H.T / N); lo = Math.min(lo, x); hi = Math.max(hi, x); } return hi - lo; };
  // Womersley wall layer: is the flow near the wall reversed while the core still runs? (annular effect)
  const tmp = new Float64Array(csf.NS), lr = Math.round((csf.yTop - c.yRef) / csf.dy); let lead = 0;
  let prevW = null, prevC = null, tW = null, tC = null;
  for (let j = 0; j < 4 * N; j++) {
    const th = (j / (4 * N)); csf.profileAt(lr, th, tmp);
    const w = tmp[1], cc = tmp[(csf.NS - 1) >> 1];
    if (prevW !== null && prevW < 0 && w >= 0 && tW === null) tW = th;
    if (prevC !== null && prevC < 0 && cc >= 0 && tC === null && tW !== null) tC = th;
    prevW = w; prevC = cc;
  }
  lead = tW !== null && tC !== null ? (tC - tW) * H.T * 1000 : null;
  // disc front vs time: fit front = a·t^n
  const half = app.S.snaps[app.S.snaps.length - 1].front[0];
  // free-diffusion regime: from 0.5 h until a front has crossed half of the half-height (before the fronts interact)
  const pts = app.S.snaps.filter((s) => s.t >= 1800 && s.front[0] < 0.5 * half).map((s) => [Math.log(s.t / 3600), Math.log(s.front[0])]);
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const n = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  const fr = (h) => app.S.snaps[Math.round((h * 3600) / app.S.snapDt)].front[0];
  // first time the centre glucose is within 5 % of its 24 h value
  const gEnd = app.S.snaps[app.S.snaps.length - 1].c.g; let t95 = null;
  for (const s of app.S.snaps) if (t95 === null && s.c.g >= 0.95 * gEnd) t95 = s.t / 3600;
  return {
    csf: { caudalMs: (caud / N) * H.T * 1000, cranialMs: (cran / N) * H.T * 1000, peakCaudalRef: pkC, peakCranialRef: pkR,
      strokeRef: disp(c.yRef), strokeSten: disp(c.yMin), wallLeadMs: lead },
    disc: { frontExponent: n, fitUpTo_h: pts.length ? Math.exp(pts[pts.length - 1][0]) : null, frontsMeet_h: (app.S.snaps.find((q) => q.front[0] >= half - 1e-6) || {}).t / 3600, front: [0.5, 1, 2, 3, 4, 6].map((h) => [h, +fr(h).toFixed(2)]), centreGlucose95pct_h: t95, rate: app.story.discRate() },
    story: { shots: app.story.shots.map((s) => ({ id: s.id, push: s.t0, hold: [s.t0 + V4.PUSH, s.t1 - V4.PULL], pull: s.t1 })) },
  };
});
console.log(JSON.stringify({ info, extra }, null, 1));
await b.close(); srv.close();
