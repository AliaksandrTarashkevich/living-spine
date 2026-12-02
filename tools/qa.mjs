// Loop-seam QA on rendered frames: compares the last frame with the first, against the normal
// frame-to-frame change. A seamless loop has a seam difference no larger than a typical step.
//   node tools/qa.mjs [--dir frames] [--out renders/qa/v4.1]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const dir = path.join(ROOT, arg('dir', 'frames')), out = path.join(ROOT, arg('out', 'renders/qa/qa'));
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
const W = 1080, H = 1350;
const VP = { x: 0, y: 136, w: 1080, h: 1010 }; // plate viewport (see hud.js LAYOUT)

export function gray(file, w = W, h = H) {
  return execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 });
}
const mad = (a, b, r) => { // mean absolute difference inside rect r
  let s = 0, n = 0;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const k = y * W + x; s += Math.abs(a[k] - b[k]); n++; }
  return s / n;
};
const full = { x: 0, y: 0, w: W, h: H };
const frames = new Map(), get = (i) => { if (!frames.has(i)) frames.set(i, gray(path.join(dir, files[i]))); return frames.get(i); };

const N = files.length, steps = [];
for (let i = 0; i < N - 1; i += 3) steps.push({ i, all: mad(get(i), get(i + 1), full), vp: mad(get(i), get(i + 1), VP) });
const wide = steps.filter((s) => s.i < 45 || s.i > N - 40); // static wide shot only (camera still)
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const seam = { all: mad(get(N - 1), get(0), full), vp: mad(get(N - 1), get(0), VP) };
const res = {
  frames: N,
  seam,
  stepMedian: { all: med(steps.map((s) => s.all)), vp: med(steps.map((s) => s.vp)) },
  stepWideMedian: { all: med(wide.map((s) => s.all)), vp: med(wide.map((s) => s.vp)) },
  stepMax: { all: Math.max(...steps.map((s) => s.all)), vp: Math.max(...steps.map((s) => s.vp)) },
};
// The HUD legitimately jumps now and then (cardiac ring wraps every beat, the lit code line
// steps every ~0.25 s, the timecode wraps at the seam). So the whole frame is compared with the
// largest ordinary step inside the wide shots, every consecutive pair.
const wideAll = [];
for (let i = 0; i < N - 1; i++) if (i < 45 || i > N - 40) wideAll.push(mad(get(i), get(i + 1), full));
res.stepWideMax = { all: Math.max(...wideAll) };
res.seamRatio = res.seam.vp / res.stepWideMedian.vp;
res.hudSeamVsWideMax = res.seam.all / res.stepWideMax.all;
res.verdict = res.seamRatio <= 1.5 && res.hudSeamVsWideMax <= 1.5 ? 'PASS: viewport seam ≈ a normal frame step; whole-frame seam within the normal HUD steps' : 'CHECK: the seam is bigger than a normal frame step';
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(`${out}_seam.json`, JSON.stringify(res, null, 1));
// visual: last | first | amplified difference
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(dir, files[N - 1]), '-i', path.join(dir, files[0]),
  '-filter_complex', '[0]split[a0][a1];[1]split[b0][b1];[a0]format=rgb24[a2];[b0]format=rgb24[b2];[a2][b2]blend=all_mode=difference,lutrgb=r=val*6:g=val*6:b=val*6[d];[a1]format=rgb24[a3];[b1]format=rgb24[b3];[a3][b3][d]hstack=3,scale=1620:-1', `${out}_seam.png`]);
console.log(JSON.stringify(res, null, 1));
