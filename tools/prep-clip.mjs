// Turns Alex's clips into a living-texture loop for the monitor.
//   node tools/prep-clip.mjs --plate plate_01 [--clips assets/clips] [--force]
// 1. runs tools/flow.mjs on every clip (cached in renders/qa/<clip>_flow.json): bone motion,
//    registration to the plate, cleanest 2–4 s window; REJECTed takes are dropped
// 2. picks the best accepted take: longest clean window, then the lowest bone motion
// 3. loop length L = 30/n s (so the 30 s film stays seamless) with a 0.5 s cross-fade tail
// 4. colour-matches the clip to the plate (per-channel gain/offset on registered pixels) and
//    extracts the window [start, start + L + fade] to assets/clips/<name>_loop/%04d.jpg
// 5. writes calibration/<plate>.clip.json, which the monitor picks up automatically
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true; };
const plate = arg('plate', 'plate_01'), dir = path.join(ROOT, arg('clips', 'assets/clips')), FADE = 0.5, MAXW = 1080;
const clips = fs.readdirSync(dir).filter((f) => /\.(mp4|mov|webm|mkv)$/i.test(f)).sort();
if (!clips.length) { console.log('no clips in', path.relative(ROOT, dir)); process.exit(1); }

const reports = [];
for (const c of clips) {
  const base = path.basename(c, path.extname(c)), out = path.join(ROOT, 'renders/qa', base), json = `${out}_flow.json`;
  if (!fs.existsSync(json) || arg('force')) {
    console.log(`flow QA: ${c} …`);
    execFileSync('node', [path.join(ROOT, 'tools/flow.mjs'), '--plate', plate, '--clip', path.join(dir, c), '--out', path.relative(ROOT, out)], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  const r = JSON.parse(fs.readFileSync(json, 'utf8'));
  reports.push({ file: c, base, r });
  console.log(`  ${c}: ${r.verdict} · bone ${r.medianSpeedMMs.bone} mm/s · reg residual ${r.registration.residual}${r.window ? ` · window ${r.window.len.toFixed(2)} s` : ''}`);
}
const ok = reports.filter((x) => x.r.verdict.startsWith('ACCEPT') && x.r.registration.residual < 0.6);
if (!ok.length) { console.log('no clip passed: the film stays on the still plate'); process.exit(2); }
ok.sort((a, b) => b.r.window.len - a.r.window.len || a.r.window.mean - b.r.window.mean);
const best = ok[0], R = best.r, src = path.join(dir, best.file);

// loop length: largest 30/n that fits in the clean window minus the fade
let n = 1; while (30 / n > R.window.len - FADE) n++;
const L = 30 / n, start = R.window.start;
if (L < 1) { console.log('clean window too short for a loop'); process.exit(2); }

// colour match: clip(rgb) ≈ g·plate(rgb) + o  →  apply the inverse to the clip
const [cw, ch] = R.clipSize, { scale, shift } = R.registration, aw = 360, ah = Math.round((aw * ch) / cw / 2) * 2;
const pw = R.plateSize[0], ph = R.plateSize[1], pah = Math.round((aw * ph) / pw);
const rgb = (file, w, h, extra = []) => execFileSync('ffmpeg', ['-v', 'error', ...extra, '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
const C = rgb(src, aw, ah, ['-ss', String(start)]), P = rgb(path.join(ROOT, 'assets/plates', JSON.parse(fs.readFileSync(path.join(ROOT, 'calibration', `${plate}.json`))).plate.file), aw, pah);
const k = aw / cw, kp = aw / pw, gain = [], off = [];
for (let ch3 = 0; ch3 < 3; ch3++) {
  let n2 = 0, sp = 0, sc = 0, spp = 0, spc = 0;
  for (let y = 10; y < pah - 10; y += 2) for (let x = 10; x < aw - 10; x += 2) {
    const cx = Math.round((scale * (x / kp) + shift[0]) * k), cy = Math.round((scale * (y / kp) + shift[1]) * k);
    if (cx < 0 || cy < 0 || cx >= aw || cy >= ah) continue;
    const p = P[(y * aw + x) * 3 + ch3], c = C[(cy * aw + cx) * 3 + ch3];
    if (p < 12 && c < 12) continue; // ignore the black background
    n2++; sp += p; sc += c; spp += p * p; spc += p * c;
  }
  const g = (n2 * spc - sp * sc) / (n2 * spp - sp * sp), o = (sc - g * sp) / n2;
  gain.push(g); off.push(o);
}
// inverse map: plate ≈ (clip − o)/g, clamped to a sane range
const inv = gain.map((g, i) => ({ g: 1 / Math.min(1.4, Math.max(0.7, g)), o: -off[i] / Math.min(1.4, Math.max(0.7, g)) }));
const lut = ['r', 'g', 'b'].map((c, i) => `${c}='clip(val*${inv[i].g.toFixed(4)}+(${inv[i].o.toFixed(2)}),0,255)'`).join(':');

const ew = Math.min(MAXW, cw), eh = Math.round((ew * ch) / cw / 2) * 2, ek = ew / cw;
const outDir = path.join(ROOT, 'assets/clips', `${best.base}_loop`);
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(start), '-i', src, '-t', String(L + FADE + 0.1), '-vf', `scale=${ew}:${eh}:flags=lanczos,lutrgb=${lut}`, '-q:v', '2', path.join(outDir, '%04d.jpg')]);
const frames = fs.readdirSync(outDir).filter((f) => f.endsWith('.jpg')).length;
const meta = {
  clip: best.file, flowReport: `renders/qa/${best.base}_flow.json`, verdict: R.verdict, boneMedianMMs: R.medianSpeedMMs.bone, windowBoneDriftMM: R.windowBoneDriftMM,
  dir: `assets/clips/${best.base}_loop`, frames, fps: R.fps, start, loop: L, fade: FADE, size: [ew, eh],
  // extracted-frame px = scale · plate px + shift
  scale: scale * ek, shift: [shift[0] * ek, shift[1] * ek], colour: { gain, offset: off },
  rejected: reports.filter((x) => !ok.includes(x)).map((x) => ({ clip: x.file, verdict: x.r.verdict, boneMMs: x.r.medianSpeedMMs.bone })),
};
fs.writeFileSync(path.join(ROOT, 'calibration', `${plate}.clip.json`), JSON.stringify(meta, null, 1));
console.log(`\nusing ${best.file}: ${start.toFixed(2)}–${(start + L + FADE).toFixed(2)} s → loop ${L.toFixed(3)} s (30/${n}), ${frames} frames → calibration/${plate}.clip.json`);
