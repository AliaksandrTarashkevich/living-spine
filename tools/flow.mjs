// Optical-flow QA for generated clips (no OpenCV needed: pyramidal Lucas–Kanade in plain JS).
// Measures motion inside anatomical ROIs taken from the plate calibration and rejects takes
// where bone moves. Video models "boil" bone, slide fibres over the disc and swell hernias;
// this puts a number on it.
//   node tools/flow.mjs --plate plate_01 --clip assets/clips/clip_01.mp4 [--w 540] [--out renders/qa/clip_01]
// Thresholds (MOTION_SPEC §7): bone and disc median speed < 0.6 mm/s frame-to-frame, and
// drift from the window's first frame < 0.25 mm. CSF / muscle ROIs are reported, not judged.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, serve, browser, monitorPage } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const plate = arg('plate', 'placeholder'), clip = path.resolve(ROOT, arg('clip')), W = Number(arg('w', 720)), GAP = Number(arg('gap', 3));
const out = path.join(ROOT, arg('out', `renders/qa/${path.basename(clip, path.extname(clip))}`));
const LIM = { speed: 0.6, drift: 0.25 }; // mm/s, mm

// 1. ROIs in plate px from the calibration
const { srv, url } = await serve();
const b = await browser();
const { page, info } = await monitorPage(b, url, plate);
const rois = await page.evaluate(() => {
  const cal = V4.app.cal, c = cal.canal, P = (pts) => pts.map(([x, y]) => cal.toPx(x, y));
  const by = {}; for (const b of SP.bodies) by[b.name] = b;
  const body = (b, i = 2) => P([[i, b.y0 + i], [SP.W - i, b.y0 + i], [SP.W - i, b.y1 - i], [i, b.y1 - i]]);
  const disc = (d) => P([[1, d.ym - 2.5], [SP.W - 1, d.ym - 2.5], [SP.W - 1, d.ym + 2.5], [1, d.ym + 2.5]]);
  const sas = []; for (let y = c.yTop; y >= c.yBot; y -= 2) sas.push([c.x(-0.7, y), y]); for (let y = c.yBot; y <= c.yTop; y += 2) sas.push([c.x(0.7, y), y]);
  const hern = []; for (let y = c.yMin + 5; y >= c.yMin - 5; y -= 1) hern.push([SP.W + 0.5, y]); for (let y = c.yMin - 5; y <= c.yMin + 5; y += 1) hern.push([c.a(y) - 0.5, y]);
  return {
    bone: [body(by.L3), body(by.L4), body(by.L5)], disc: [disc(SP.discs[1]), disc(SP.discs[2])], herniation: [P(hern)],
    csf: [P(sas)], muscle: cal.muscle ? [P(cal.muscle.poly)] : [], plateW: cal.plateW, plateH: cal.plateH, pxPerMM: cal.pxPerMM,
  };
});
await b.close(); srv.close();

// 2. decode the clip to gray frames at width W
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'json', clip]).toString()).streams[0];
const [fn, fd] = probe.r_frame_rate.split('/').map(Number), fps = fn / fd;
const H = Math.round((W * probe.height) / probe.width / 2) * 2;
const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', clip, '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 30 });
const nF = Math.floor(raw.length / (W * H));
const frames = []; for (let i = 0; i < nF; i++) frames.push(Float32Array.from(raw.subarray(i * W * H, (i + 1) * W * H)));

// 3. clip ↔ plate registration. Model: clip_px = s · plate_px + (dx, dy), both at analysis width W
//    (the plate keeps its own aspect). i2v models often re-frame by a few % and shift colour, so
//    we search s and the shift on brightness-normalised images (coarse grid, then refine).
const sx = W / rois.plateW, sy = sx, Hp = Math.round(rois.plateH * sx);
const plateGray = Float32Array.from(execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(ROOT, 'assets/plates', info.plate.file), '-vf', `scale=${W}:${Hp}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 }));
const norm = (a) => { let m = 0, v = 0; for (const x of a) m += x; m /= a.length; for (const x of a) v += (x - m) ** 2; const sd = Math.sqrt(v / a.length) || 1; return Float32Array.from(a, (x) => (x - m) / sd); };
const P0 = norm(plateGray), C0 = norm(frames[0]);
const sampC = (x, y) => { const i = Math.floor(x), j = Math.floor(y); if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return null; const u = x - i, v = y - j, k = j * W + i; return (C0[k] * (1 - u) + C0[k + 1] * u) * (1 - v) + (C0[k + W] * (1 - u) + C0[k + W + 1] * u) * v; };
const cost = (s, dx, dy, step) => { let e = 0, n = 0; for (let y = 30; y < Hp - 30; y += step) for (let x = 30; x < W - 30; x += step) { const c = sampC(s * x + dx, s * y + dy); if (c === null) continue; e += Math.abs(c - P0[y * W + x]); n++; } return n > 1000 ? e / n : 1e9; };
let best = { e: 1e18, s: 1, dx: 0, dy: 0 };
for (let s = 0.92; s <= 1.0801; s += 0.01) for (let dy = -48; dy <= 48; dy += 4) for (let dx = -48; dx <= 48; dx += 4) { const e = cost(s, dx, dy, 9); if (e < best.e) best = { e, s, dx, dy }; }
for (let it = 0; it < 2; it++) { const b0 = { ...best }; for (let ds = -0.01; ds <= 0.0101; ds += 0.0025) for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) { const e = cost(b0.s + ds, b0.dx + dx, b0.dy + dy, 4); if (e < best.e) best = { e, s: b0.s + ds, dx: b0.dx + dx, dy: b0.dy + dy }; } }
const regErr = best.e; // mean |normalised grey difference| after registration (0 = identical, ~1.1 = unrelated)
const pxmm = rois.pxPerMM * sx * best.s;

// 4. pyramidal LK on a grid inside each ROI
function blur(a) { const o = new Float32Array(a.length); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += a[(y + j) * W + x + i]; o[y * W + x] = s / 9; } return o; }
const samp = (a, x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return 0; const k = j * W + i; return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + W] * (1 - u) + a[k + W + 1] * u) * v; };
function lk(A, B, x, y, r = 6) {
  let sxx = 0, sxy = 0, syy = 0; const gx = [], gy = [], a0 = [];
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const X = x + i, Y = y + j, ix = (samp(A, X + 1, Y) - samp(A, X - 1, Y)) / 2, iy = (samp(A, X, Y + 1) - samp(A, X, Y - 1)) / 2;
    gx.push(ix); gy.push(iy); a0.push(samp(A, X, Y)); sxx += ix * ix; sxy += ix * iy; syy += iy * iy;
  }
  const det = sxx * syy - sxy * sxy, tr = sxx + syy, lmin = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  if (lmin < 150) return null; // flat patch, no reliable motion
  // patch means are removed so a change of brightness (gloss shimmer, flicker) is not read as motion
  const mA = a0.reduce((s, v) => s + v, 0) / a0.length, bs = new Float32Array(a0.length);
  let u = 0, v = 0;
  for (let it = 0; it < 5; it++) {
    let bx = 0, by = 0, n = 0, mB = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { bs[n] = samp(B, x + i + u, y + j + v); mB += bs[n]; n++; }
    mB /= n; n = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const d = bs[n] - mB - (a0[n] - mA); bx += gx[n] * d; by += gy[n] * d; n++; }
    const du = -(syy * bx - sxy * by) / det, dv = -(sxx * by - sxy * bx) / det;
    u += du; v += dv; if (Math.abs(du) + Math.abs(dv) < 0.005) break;
  }
  return Math.hypot(u, v) > 8 ? null : [u, v];
}
const inside = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
const grids = {};
for (const [k, polys] of Object.entries(rois)) {
  if (!Array.isArray(polys)) continue;
  const pts = [];
  for (const poly of polys) {
    const Q = poly.map(([x, y]) => [best.s * x * sx + best.dx, best.s * y * sy + best.dy]);
    for (let y = 12; y < H - 12; y += 6) for (let x = 12; x < W - 12; x += 6) if (inside(Q, x, y)) pts.push([x, y]);
  }
  grids[k] = pts;
}
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const B = frames.map(blur);
// per frame: median speed (mm/s) per ROI, measured over GAP frames (lowers the noise floor)
const per = [];
for (let f = 0; f + GAP < nF; f++) {
  const row = { t: +(f / fps).toFixed(3) };
  for (const [k, pts] of Object.entries(grids)) {
    const m = []; for (const [x, y] of pts) { const d = lk(B[f], B[f + GAP], x, y); if (d) m.push(Math.hypot(d[0], d[1])); }
    row[k] = m.length ? +((med(m) / pxmm) * (fps / GAP)).toFixed(3) : null;
  }
  per.push(row);
}
// drift of bone vs the first frame, measured every 4 frames
const drift = [];
for (let f = 0; f < nF; f += 4) {
  const m = []; for (const [x, y] of grids.bone) { const d = lk(B[0], B[f], x, y); if (d) m.push(Math.hypot(d[0], d[1])); }
  drift.push({ t: +(f / fps).toFixed(3), boneDriftMM: m.length ? +(med(m) / pxmm).toFixed(3) : null });
}

// 5. cleanest window: longest stretch (2–4 s) where bone and disc stay under the speed limit;
//    among equal lengths, the lowest mean bone speed
const ok = per.map((r) => (r.bone ?? 0) < LIM.speed && (r.disc ?? 0) < LIM.speed && (r.herniation ?? 0) < LIM.speed);
let win = null;
for (let s = 0; s < per.length; s++) for (let e = s; e < per.length && e - s + 1 <= Math.round(4 * fps); e++) {
  if (!ok[e]) break;
  const len = (e - s + 1) / fps; if (len < 2) continue;
  const mean = per.slice(s, e + 1).reduce((a, r) => a + (r.bone ?? 0), 0) / (e - s + 1);
  if (!win || len > win.len + 1e-9 || (Math.abs(len - win.len) < 1e-9 && mean < win.mean)) win = { start: per[s].t, end: +((e + 1) / fps).toFixed(3), len, mean };
}
let winDrift = null;
if (win) { // drift inside the chosen window
  const f0 = Math.round(win.start * fps), f1 = Math.round(win.end * fps) + GAP - 1, m = [];
  for (const [x, y] of grids.bone) { const d = lk(B[f0], B[Math.min(f1, nF - 1)], x, y); if (d) m.push(Math.hypot(d[0], d[1])); }
  winDrift = m.length ? med(m) / pxmm : null;
}
const worst = [...per].sort((a, c) => (c.bone ?? 0) - (a.bone ?? 0)).slice(0, 3);
const report = {
  clip: path.relative(ROOT, clip), plate, frames: nF, fps, analysedAt: `${W}×${H}`, pxPerMM: +pxmm.toFixed(2),
  clipSize: [probe.width, probe.height], plateSize: [rois.plateW, rois.plateH],
  // clip_px = scale · plate_px + shift, in the clip's NATIVE pixels
  registration: { scale: +((best.s * W) / rois.plateW * (probe.width / W)).toFixed(5), shift: [+((best.dx * probe.width) / W).toFixed(2), +((best.dy * probe.width) / W).toFixed(2)],
    analysis: { W, s: +best.s.toFixed(4), dx: best.dx, dy: best.dy }, residual: +regErr.toFixed(3), note: regErr > 0.6 ? 'clip does not match the plate well: check framing' : 'clip matches the plate' },
  roiPoints: Object.fromEntries(Object.entries(grids).map(([k, v]) => [k, v.length])),
  medianSpeedMMs: Object.fromEntries(Object.keys(grids).map((k) => [k, med(per.map((r) => r[k]).filter((v) => v !== null))])),
  worstBoneFrames: worst.map((r) => ({ t: r.t, boneMMs: r.bone })),
  boneDriftFromFrame0: drift,
  window: win, windowBoneDriftMM: winDrift !== null ? +winDrift.toFixed(3) : null,
  limits: LIM,
};
report.verdict = win && winDrift !== null && winDrift < LIM.drift ? `ACCEPT ${win.start}–${win.end} s` : 'REJECT: bone/disc move (no clean 2 s window)';
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(`${out}_flow.json`, JSON.stringify({ ...report, perFrame: per }, null, 1));
console.log(JSON.stringify(report, null, 1));
