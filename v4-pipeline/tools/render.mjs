// Frame-by-frame render of the monitor page.
//   node tools/render.mjs --plate placeholder --stills 0,4.2,9.5 --out renders/shots/v4.1   # screenshots
//   node tools/render.mjs --plate placeholder --frames                                    # frames/00000.png … 00899.png
//   node tools/render.mjs --plate placeholder --info                                      # model numbers as JSON
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, serve, browser, monitorPage, grab } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true; };
const plate = arg('plate', 'placeholder');
const { srv, url } = await serve();
const b = await browser();
const { page, info } = await monitorPage(b, url, plate, arg('noclip') ? '&clip=0' : ''); // --noclip: still plate only
const t0 = Date.now();

if (arg('info')) console.log(JSON.stringify(info, null, 1));

const stills = arg('stills');
if (stills) {
  const out = path.join(ROOT, arg('out', 'renders/shots/shot'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  // stills are rendered in time order so the particle state matches the film exactly
  const ts = String(stills).split(',').map(Number).sort((a, c) => a - c);
  for (const t of ts) {
    const r = await page.evaluate((t) => renderAt(t), t);
    const f = `${out}_t${t.toFixed(2).padStart(5, '0')}.png`;
    fs.writeFileSync(f, await grab(page));
    console.log(path.relative(ROOT, f), r.scene, `zoom ×${r.zoom.toFixed(2)}`, `clip α ${r.clip.toFixed(2)}`);
  }
}

if (arg('frames')) {
  const dir = path.join(ROOT, arg('dir', 'frames'));
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const N = Number(arg('n', 900)), fps = 30;
  for (let i = 0; i < N; i++) {
    await page.evaluate((t) => renderAt(t), i / fps);
    fs.writeFileSync(path.join(dir, `${String(i).padStart(5, '0')}.png`), await grab(page));
    if (i % 60 === 0) console.log(`frame ${i}/${N}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  console.log(`done ${N} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s → ${path.relative(ROOT, dir)}/`);
}
await b.close(); srv.close();
